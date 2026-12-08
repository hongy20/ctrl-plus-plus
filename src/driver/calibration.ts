import {
  CALIBRATION_STALL_TIMEOUT_MS,
  MIN_STEER_SPAN_DEG,
  SPEED_CAL_DRIVE_SPEED,
  SPEED_CAL_TARGET_METERS,
  SPEED_CAL_TIMEOUT_MS,
  STALL_HOLD_MS,
  STALL_SPEED_DEG_S,
  STEER_CAL_MAX_POWER,
  STEER_CAL_SPEED,
  STEER_END_STATE,
  STEER_ROLL_TRIM_DEADBAND_DEG,
  STEER_ROLL_TRIM_EARLY_YAW_DEG,
  STEER_ROLL_TRIM_GAIN,
  STEER_ROLL_TRIM_MAX_ATTEMPTS,
  STEER_ROLL_TRIM_MAX_OFFSET_RATIO,
  STEER_ROLL_TRIM_MAX_STALL_RETRIES,
  STEER_ROLL_TRIM_MAX_STEP_DEG,
  STEER_ROLL_TRIM_METERS,
  STEER_ROLL_TRIM_MIN_METERS,
  STEER_ROLL_TRIM_SETTLE_MS,
  STEER_ROLL_TRIM_SHRINK_RATIO,
  STEER_ROLL_TRIM_SPEED,
  STEER_ROLL_TRIM_TIMEOUT_MS,
} from '../core/constants.ts';
import type {
  HubProfile,
  MotorPolarity,
  MotorTelemetry,
  SteeringCalibrationResult,
} from '../core/contracts.ts';
import {
  commitHubCalibration,
  getHubCalibrationEpoch,
  onHubCalibrationEpochChange,
} from '../core/storage.ts';
import {
  encodeGoToAbsolutePosition,
  encodeStartPower,
  encodeStartSpeed,
} from '../lwp/codec.ts';
import { computeSpeedCalTargetDeg, computeTheoreticalMeters } from './telemetry.ts';

const STALL_POLL_INTERVAL_MS = 25;
const STALL_MOTION_MIN_DEG = 2;

class StallTracker {
  private anchorAngle: number | null = null;
  private lastMotionAt: number;
  private stallSinceMs: number | null = null;

  constructor(startAt: number) {
    this.lastMotionAt = startAt;
  }

  evaluate(tel: MotorTelemetry, now: number): boolean {
    if (this.anchorAngle === null) {
      this.anchorAngle = tel.angleDeg;
      this.lastMotionAt = now;
    } else if (Math.abs(tel.angleDeg - this.anchorAngle) >= STALL_MOTION_MIN_DEG) {
      this.anchorAngle = tel.angleDeg;
      this.lastMotionAt = now;
      this.stallSinceMs = null;
    }

    if (now - this.lastMotionAt >= STALL_HOLD_MS) {
      return true;
    }

    if (Math.abs(tel.speedDegPerSec) < STALL_SPEED_DEG_S) {
      this.stallSinceMs ??= now;
      return now - this.stallSinceMs >= STALL_HOLD_MS;
    }

    this.stallSinceMs = null;
    return false;
  }
}

export interface SteeringCalibrationContext {
  hubId: string;
  drivePort: number;
  drivePolarity: MotorPolarity;
  steerPort: number;
  steerPolarity: MotorPolarity;
  tireDiameterMm: number;
  driveGearRatio: number;
  send: (packet: Uint8Array) => Promise<void>;
  getPortTelemetry: (portId: number) => MotorTelemetry | null;
  getHeadingDeg: () => number | null;
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  registerAbort: (cleanup: () => void) => () => void;
  onPhaseChange?: (phase: 'homing' | 'roll-trim') => void;
  beforeCommit?: () => void;
  onCommitted: (profile: HubProfile) => void;
}

export interface SpeedCalibrationContext {
  hubId: string;
  drivePort: number;
  drivePolarity: MotorPolarity;
  tireDiameterMm: number;
  driveGearRatio: number;
  send: (packet: Uint8Array) => Promise<void>;
  getPortTelemetry: (portId: number) => MotorTelemetry | null;
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  registerAbort: (cleanup: () => void) => () => void;
}

/** Run 2-pass steering homing plus optional closed-loop IMU straight-roll trim and atomic commit. */
export async function runSteeringCalibrationFlow(
  ctx: SteeringCalibrationContext,
): Promise<SteeringCalibrationResult> {
  const expectedEpoch = getHubCalibrationEpoch(ctx.hubId);
  let abortReason: Error | null = null;
  let activePassAbort: ((reason: Error) => void) | null = null;

  const triggerAbort = (reason: Error) => {
    if (abortReason) {
      return;
    }
    abortReason = reason;
    activePassAbort?.(reason);
  };

  const unsubscribeEpoch = onHubCalibrationEpochChange((changedHubId) => {
    if (changedHubId === ctx.hubId) {
      triggerAbort(new Error('Steering calibration invalidated by profile reset or change.'));
    }
  });
  const unregisterAbort = ctx.registerAbort(() => {
    triggerAbort(new Error('Steering calibration aborted.'));
  });

  const seekMechanicalStop = async (signedSpeed: number): Promise<number> => {
    if (abortReason) {
      throw abortReason;
    }

    const passStartAt = Date.now();
    await ctx.send(encodeStartSpeed(ctx.steerPort, signedSpeed, STEER_CAL_MAX_POWER));
    if (abortReason) {
      throw abortReason;
    }

    return new Promise<number>((resolve, reject) => {
      let settled = false;
      const stallTracker = new StallTracker(passStartAt);

      const cleanup = () => {
        clearInterval(pollTimer);
        clearTimeout(timeoutTimer);
        unsubscribeTelemetry();
        if (activePassAbort === abortPass) {
          activePassAbort = null;
        }
      };

      const abortPass = (err: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(err);
      };
      activePassAbort = abortPass;

      const finishStop = (angleDeg: number) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(angleDeg);
      };

      const evaluateSample = (tel: MotorTelemetry, now: number) => {
        if (settled || tel.updatedAt < passStartAt) {
          return;
        }
        if (stallTracker.evaluate(tel, now)) {
          finishStop(tel.angleDeg);
        }
      };

      const unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
        if (portId === ctx.steerPort) {
          evaluateSample(tel, Date.now());
        }
      });

      const pollTimer = setInterval(() => {
        const current = ctx.getPortTelemetry(ctx.steerPort);
        if (current) {
          evaluateSample(current, Date.now());
        }
      }, STALL_POLL_INTERVAL_MS);

      const timeoutTimer = setTimeout(() => {
        void ctx.send(encodeStartPower(ctx.steerPort, 0)).catch(() => undefined);
        abortPass(
          new Error(`Steering calibration timed out after ${CALIBRATION_STALL_TIMEOUT_MS} ms.`),
        );
      }, CALIBRATION_STALL_TIMEOUT_MS);

      const initial = ctx.getPortTelemetry(ctx.steerPort);
      if (initial && initial.updatedAt >= passStartAt) {
        evaluateSample(initial, Date.now());
      }
    });
  };

  const waitSettle = (ms: number): Promise<void> => {
    if (abortReason) {
      return Promise.reject(abortReason);
    }
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const abortWait = (err: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (activePassAbort === abortWait) {
          activePassAbort = null;
        }
        reject(err);
      };
      activePassAbort = abortWait;

      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        if (activePassAbort === abortWait) {
          activePassAbort = null;
        }
        resolve();
      }, ms);
    });
  };

  const executeRoll = async (
    signedSpeed: number,
    targetDeg: number,
    options?: { headingStart?: number; allowStall?: boolean },
  ): Promise<{ outcome: 'completed' | 'early-yaw' | 'stalled'; actualDeg: number }> => {
    if (abortReason) {
      throw abortReason;
    }

    const startAngleDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
    const rollStartAt = Date.now();
    await ctx.send(encodeStartSpeed(ctx.drivePort, signedSpeed, 100, 0));
    if (abortReason) {
      throw abortReason;
    }

    return new Promise<{ outcome: 'completed' | 'early-yaw' | 'stalled'; actualDeg: number }>(
      (resolve, reject) => {
        let settled = false;
        const stallTracker = new StallTracker(rollStartAt);

        const cleanup = () => {
          clearInterval(pollTimer);
          clearTimeout(timeoutTimer);
          unsubscribeTelemetry();
          if (activePassAbort === abortRoll) {
            activePassAbort = null;
          }
        };

        const abortRoll = (err: Error) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(err);
        };
        activePassAbort = abortRoll;

        const finishRoll = (
          outcome: 'completed' | 'early-yaw' | 'stalled',
          actualDeg: number,
        ) => {
          settled = true;
          cleanup();
          void ctx
            .send(encodeStartPower(ctx.drivePort, 127))
            .catch(() => undefined)
            .finally(() => {
              if (abortReason) {
                reject(abortReason);
              } else {
                resolve({ outcome, actualDeg });
              }
            });
        };

        const evaluateSample = (tel: MotorTelemetry, now: number) => {
          if (settled || tel.updatedAt < rollStartAt) {
            return;
          }

          const actualDeg = Math.abs(tel.angleDeg - startAngleDeg);

          if (actualDeg >= targetDeg) {
            finishRoll('completed', actualDeg);
            return;
          }

          if (options?.headingStart !== undefined) {
            const liveHeading = ctx.getHeadingDeg();
            if (
              liveHeading !== null &&
              Math.abs(liveHeading - options.headingStart) >= STEER_ROLL_TRIM_EARLY_YAW_DEG
            ) {
              finishRoll('early-yaw', actualDeg);
              return;
            }
          }

          if (stallTracker.evaluate(tel, now)) {
            if (options?.allowStall) {
              finishRoll('stalled', actualDeg);
            } else {
              void ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
              abortRoll(new Error('Steering roll-trim aborted due to drive motor stall.'));
            }
          }
        };

        const unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
          if (portId === ctx.drivePort) {
            evaluateSample(tel, Date.now());
          }
        });

        const pollTimer = setInterval(() => {
          const current = ctx.getPortTelemetry(ctx.drivePort);
          if (current) {
            evaluateSample(current, Date.now());
          }
        }, STALL_POLL_INTERVAL_MS);

        const timeoutTimer = setTimeout(() => {
          void ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
          abortRoll(
            new Error(`Steering roll-trim timed out after ${STEER_ROLL_TRIM_TIMEOUT_MS} ms.`),
          );
        }, STEER_ROLL_TRIM_TIMEOUT_MS);
      },
    );
  };

  try {
    ctx.onPhaseChange?.('homing');
    const firstStop = await seekMechanicalStop(-STEER_CAL_SPEED * ctx.steerPolarity);
    const secondStop = await seekMechanicalStop(STEER_CAL_SPEED * ctx.steerPolarity);

    if (abortReason) {
      throw abortReason;
    }

    const leftLimit = Math.min(firstStop, secondStop);
    const rightLimit = Math.max(firstStop, secondStop);
    if (Math.abs(rightLimit - leftLimit) < MIN_STEER_SPAN_DEG) {
      await ctx.send(encodeStartPower(ctx.steerPort, 0)).catch(() => undefined);
      throw new Error(
        `Steering calibration span too small (${rightLimit - leftLimit}° < ${MIN_STEER_SPAN_DEG}°).`,
      );
    }

    const midpoint = Math.round((leftLimit + rightLimit) / 2);
    const rawCenterPos = Object.is(midpoint, -0) ? 0 : midpoint;

    if (ctx.getHeadingDeg() === null) {
      await ctx.send(
        encodeGoToAbsolutePosition(
          ctx.steerPort,
          rawCenterPos,
          STEER_CAL_SPEED,
          STEER_CAL_MAX_POWER,
          STEER_END_STATE,
          0,
        ),
      );
      if (abortReason) {
        throw abortReason;
      }

      const profile = await commitHubCalibration(
        ctx.hubId,
        expectedEpoch,
        { leftLimit, rightLimit, centerPos: rawCenterPos },
        ctx.onCommitted,
        ctx.beforeCommit,
      );
      return {
        profile,
        mode: 'homing-fallback',
        rawCenterPos,
        finalCenterPos: rawCenterPos,
        measuredYawDeltaDeg: null,
        attempts: 0,
      };
    }

    ctx.onPhaseChange?.('roll-trim');
    const rollTargetDeg = computeSpeedCalTargetDeg(
      ctx.tireDiameterMm,
      ctx.driveGearRatio,
      STEER_ROLL_TRIM_METERS,
    );
    const minRollTargetDeg = computeSpeedCalTargetDeg(
      ctx.tireDiameterMm,
      ctx.driveGearRatio,
      STEER_ROLL_TRIM_MIN_METERS,
    );
    if (
      !Number.isFinite(rollTargetDeg) ||
      rollTargetDeg < 1 ||
      !Number.isFinite(minRollTargetDeg) ||
      minRollTargetDeg < 1
    ) {
      throw new Error(`Invalid steering roll-trim displacement: ${rollTargetDeg}°.`);
    }

    const halfLeft = rawCenterPos - leftLimit;
    const halfRight = rightLimit - rawCenterPos;
    const minCenter = Math.max(
      leftLimit + 1,
      rawCenterPos - Math.floor(halfLeft * STEER_ROLL_TRIM_MAX_OFFSET_RATIO),
    );
    const maxCenter = Math.min(
      rightLimit - 1,
      rawCenterPos + Math.floor(halfRight * STEER_ROLL_TRIM_MAX_OFFSET_RATIO),
    );

    let currentRollTargetDeg = rollTargetDeg;
    let lastForwardDeg = 0;
    let stallRetries = 0;
    let currentCenter = rawCenterPos;
    let best: { centerPos: number; deltaYaw: number } | null = null;
    let attempts = 0;

    for (let attempt = 1; attempt <= STEER_ROLL_TRIM_MAX_ATTEMPTS; ) {
      if (abortReason) {
        throw abortReason;
      }

      await ctx.send(
        encodeGoToAbsolutePosition(
          ctx.steerPort,
          currentCenter,
          STEER_CAL_SPEED,
          STEER_CAL_MAX_POWER,
          STEER_END_STATE,
          0,
        ),
      );

      if (lastForwardDeg >= 1) {
        await executeRoll(-STEER_ROLL_TRIM_SPEED * ctx.drivePolarity, lastForwardDeg);
        lastForwardDeg = 0;
        await waitSettle(STEER_ROLL_TRIM_SETTLE_MS);
      } else {
        await waitSettle(STEER_ROLL_TRIM_SETTLE_MS);
      }

      if (abortReason) {
        throw abortReason;
      }

      const headingStart = ctx.getHeadingDeg();
      if (headingStart === null) {
        throw new Error('IMU heading became unavailable during steering roll-trim.');
      }

      const rollResult = await executeRoll(
        STEER_ROLL_TRIM_SPEED * ctx.drivePolarity,
        currentRollTargetDeg,
        { headingStart, allowStall: true },
      );

      if (abortReason) {
        throw abortReason;
      }

      if (rollResult.outcome === 'stalled') {
        const nextTargetDeg = Math.floor(rollResult.actualDeg * STEER_ROLL_TRIM_SHRINK_RATIO);
        if (stallRetries >= STEER_ROLL_TRIM_MAX_STALL_RETRIES || nextTargetDeg < minRollTargetDeg) {
          throw new Error(
            'Steering roll-trim aborted due to drive motor stall: not enough clear space.',
          );
        }
        stallRetries += 1;
        currentRollTargetDeg = nextTargetDeg;
        lastForwardDeg = rollResult.actualDeg;
        await waitSettle(STEER_ROLL_TRIM_SETTLE_MS);
        continue;
      }

      lastForwardDeg = rollResult.actualDeg;
      await waitSettle(STEER_ROLL_TRIM_SETTLE_MS);

      if (abortReason) {
        throw abortReason;
      }

      const headingEnd = ctx.getHeadingDeg() ?? headingStart;
      const rawDeltaYaw = headingEnd - headingStart;
      const deltaYaw = Object.is(rawDeltaYaw, -0) ? 0 : rawDeltaYaw;
      attempts = attempt;

      if (!best || Math.abs(deltaYaw) < Math.abs(best.deltaYaw)) {
        best = { centerPos: currentCenter, deltaYaw };
      }

      if (Math.abs(deltaYaw) <= STEER_ROLL_TRIM_DEADBAND_DEG) {
        break;
      }

      const step = Math.max(
        -STEER_ROLL_TRIM_MAX_STEP_DEG,
        Math.min(STEER_ROLL_TRIM_MAX_STEP_DEG, Math.round(-deltaYaw * STEER_ROLL_TRIM_GAIN)),
      );
      const nextCenter = Math.max(
        minCenter,
        Math.min(maxCenter, currentCenter + step * ctx.steerPolarity),
      );
      if (nextCenter === currentCenter) {
        break;
      }
      currentCenter = nextCenter;
      attempt += 1;
    }

    const finalCenterPos = best?.centerPos ?? rawCenterPos;
    const measuredYawDeltaDeg = best?.deltaYaw ?? null;

    await ctx.send(
      encodeGoToAbsolutePosition(
        ctx.steerPort,
        finalCenterPos,
        STEER_CAL_SPEED,
        STEER_CAL_MAX_POWER,
        STEER_END_STATE,
        0,
      ),
    );
    if (abortReason) {
      throw abortReason;
    }

    const profile = await commitHubCalibration(
      ctx.hubId,
      expectedEpoch,
      { leftLimit, rightLimit, centerPos: finalCenterPos },
      ctx.onCommitted,
      ctx.beforeCommit,
    );
    return {
      profile,
      mode: 'imu-roll',
      rawCenterPos,
      finalCenterPos,
      measuredYawDeltaDeg,
      attempts,
    };
  } finally {
    unsubscribeEpoch();
    unregisterAbort();
  }
}

interface PendingSpeedCal {
  hubId: string;
  boundTireDiameterMm: number;
  boundDriveGearRatio: number;
  boundEpoch: string;
  targetDeg: number;
  completed: boolean;
}

/** Manages the Cancel-free 2-step 1m speed calibration run and atomic save lifecycle. */
export class SpeedCalibrationSession {
  private pending: PendingSpeedCal | null = null;
  private activeAbort: ((err: Error) => void) | null = null;

  hasPending(): boolean {
    return this.pending !== null;
  }

  isCompleted(): boolean {
    return this.pending?.completed === true;
  }

  getBoundTheoreticalMeters(): number | null {
    if (!this.pending) {
      return null;
    }
    return computeTheoreticalMeters(
      this.pending.targetDeg,
      this.pending.boundTireDiameterMm,
      this.pending.boundDriveGearRatio,
    );
  }

  async start(ctx: SpeedCalibrationContext): Promise<void> {
    const targetDeg = computeSpeedCalTargetDeg(
      ctx.tireDiameterMm,
      ctx.driveGearRatio,
      SPEED_CAL_TARGET_METERS,
    );
    if (!Number.isFinite(targetDeg) || targetDeg < 1) {
      throw new Error(`Invalid speed calibration target displacement: ${targetDeg}°.`);
    }

    const boundEpoch = getHubCalibrationEpoch(ctx.hubId);
    const startAngleDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
    const runStartAt = Date.now();

    const runState: PendingSpeedCal = {
      hubId: ctx.hubId,
      boundTireDiameterMm: ctx.tireDiameterMm,
      boundDriveGearRatio: ctx.driveGearRatio,
      boundEpoch,
      targetDeg,
      completed: false,
    };
    this.pending = runState;

    let aborted = false;
    const unregisterAbort = ctx.registerAbort(() => {
      aborted = true;
      this.activeAbort?.(new Error('Speed calibration aborted.'));
    });

    try {
      await ctx.send(encodeStartSpeed(ctx.drivePort, SPEED_CAL_DRIVE_SPEED * ctx.drivePolarity));
      if (aborted || this.pending !== runState) {
        throw new Error('Speed calibration aborted.');
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const stallTracker = new StallTracker(runStartAt);

        const cleanup = () => {
          clearInterval(pollTimer);
          clearTimeout(timeoutTimer);
          unsubscribeTelemetry();
          if (this.activeAbort === abortRun) {
            this.activeAbort = null;
          }
        };

        const abortRun = (err: Error) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          if (this.pending === runState) {
            this.pending = null;
          }
          reject(err);
        };
        this.activeAbort = abortRun;

        const evaluateSample = (tel: MotorTelemetry, now: number) => {
          if (settled || tel.updatedAt < runStartAt) {
            return;
          }

          if (Math.abs(tel.angleDeg - startAngleDeg) >= targetDeg) {
            settled = true;
            cleanup();
            void ctx
              .send(encodeStartPower(ctx.drivePort, 127))
              .catch(() => undefined)
              .finally(() => {
                if (this.pending === runState && !aborted) {
                  runState.completed = true;
                  resolve();
                } else {
                  reject(new Error('Speed calibration aborted before stop completed.'));
                }
              });
            return;
          }

          if (stallTracker.evaluate(tel, now)) {
            void ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
            abortRun(new Error('Speed calibration aborted due to drive motor stall.'));
          }
        };

        const unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
          if (portId === ctx.drivePort) {
            evaluateSample(tel, Date.now());
          }
        });

        const pollTimer = setInterval(() => {
          const current = ctx.getPortTelemetry(ctx.drivePort);
          if (current) {
            evaluateSample(current, Date.now());
          }
        }, STALL_POLL_INTERVAL_MS);

        const timeoutTimer = setTimeout(() => {
          void ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
          abortRun(new Error(`Speed calibration timed out after ${SPEED_CAL_TIMEOUT_MS} ms.`));
        }, SPEED_CAL_TIMEOUT_MS);
      });
    } finally {
      unregisterAbort();
    }
  }

  async save(
    measuredMeters: number,
    currentTireDiameterMm: number,
    onCommitted: (profile: HubProfile) => void,
    beforeCommit?: () => void,
  ): Promise<HubProfile> {
    const runState = this.pending;
    if (!runState || !runState.completed) {
      throw new Error('No completed speed calibration run is ready to save.');
    }
    if (typeof measuredMeters !== 'number' || !Number.isFinite(measuredMeters) || measuredMeters <= 0) {
      throw new Error('Measured distance must be a finite number greater than 0.');
    }
    if (currentTireDiameterMm !== runState.boundTireDiameterMm) {
      this.pending = null;
      throw new Error('Tire diameter changed since speed calibration run started.');
    }

    const theoreticalMeters = computeTheoreticalMeters(
      runState.targetDeg,
      runState.boundTireDiameterMm,
      runState.boundDriveGearRatio,
    );
    const kCal = measuredMeters / theoreticalMeters;

    try {
      return await commitHubCalibration(
        runState.hubId,
        runState.boundEpoch,
        { kCal },
        onCommitted,
        () => {
          if (this.pending !== runState || !runState.completed) {
            throw new Error('Pending speed calibration run was aborted before save completed.');
          }
          beforeCommit?.();
        },
      );
    } finally {
      if (this.pending === runState) {
        this.pending = null;
      }
    }
  }

  abort(reason = 'Speed calibration aborted.'): void {
    this.pending = null;
    this.activeAbort?.(new Error(reason));
  }
}
