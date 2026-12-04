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
} from '../core/constants.ts';
import type { HubProfile, MotorPolarity, MotorTelemetry } from '../core/contracts.ts';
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

export interface SteeringCalibrationContext {
  hubId: string;
  steerPort: number;
  steerPolarity: MotorPolarity;
  send: (packet: Uint8Array) => Promise<void>;
  getPortTelemetry: (portId: number) => MotorTelemetry | null;
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  registerAbort: (cleanup: () => void) => () => void;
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

/** Run 2-pass steering stall auto-homing, center steering, and atomically persist limits. */
export async function runSteeringCalibrationFlow(
  ctx: SteeringCalibrationContext,
): Promise<HubProfile> {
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
      let stallSinceMs: number | null = null;
      let lastAngle: number | null = null;
      let lastMotionAt = passStartAt;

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
        if (lastAngle === null) {
          lastAngle = tel.angleDeg;
          lastMotionAt = now;
        } else if (tel.angleDeg !== lastAngle) {
          lastAngle = tel.angleDeg;
          lastMotionAt = now;
          stallSinceMs = null;
        }

        if (Math.abs(tel.speedDegPerSec) < STALL_SPEED_DEG_S || now - lastMotionAt >= STALL_HOLD_MS) {
          stallSinceMs ??= now - lastMotionAt >= STALL_HOLD_MS ? lastMotionAt : now;
          if (now - stallSinceMs >= STALL_HOLD_MS) {
            finishStop(tel.angleDeg);
          }
        } else {
          stallSinceMs = null;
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

  try {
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

    const centerPos = Math.round((leftLimit + rightLimit) / 2);
    await ctx.send(
      encodeGoToAbsolutePosition(
        ctx.steerPort,
        centerPos,
        STEER_CAL_SPEED,
        STEER_CAL_MAX_POWER,
        127,
      ),
    );
    if (abortReason) {
      throw abortReason;
    }

    return await commitHubCalibration(
      ctx.hubId,
      expectedEpoch,
      { leftLimit, rightLimit, centerPos },
      ctx.onCommitted,
    );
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

/** Manages the 2-step 1m speed calibration run, save, and cancel lifecycle. */
export class SpeedCalibrationSession {
  private pending: PendingSpeedCal | null = null;
  private activeAbort: ((err: Error) => void) | null = null;

  hasPending(): boolean {
    return this.pending !== null;
  }

  isCompleted(): boolean {
    return this.pending?.completed === true;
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
        let stallSinceMs: number | null = null;
        let lastAngle: number | null = null;
        let lastMotionAt = runStartAt;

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
                  reject(new Error('Speed calibration canceled before stop completed.'));
                }
              });
            return;
          }

          if (lastAngle === null) {
            lastAngle = tel.angleDeg;
            lastMotionAt = now;
          } else if (tel.angleDeg !== lastAngle) {
            lastAngle = tel.angleDeg;
            lastMotionAt = now;
            stallSinceMs = null;
          }

          if (
            Math.abs(tel.speedDegPerSec) < STALL_SPEED_DEG_S ||
            now - lastMotionAt >= STALL_HOLD_MS
          ) {
            stallSinceMs ??= now - lastMotionAt >= STALL_HOLD_MS ? lastMotionAt : now;
            if (now - stallSinceMs >= STALL_HOLD_MS) {
              void ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
              abortRun(new Error('Speed calibration aborted due to drive motor stall.'));
            }
          } else {
            stallSinceMs = null;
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
      return await commitHubCalibration(runState.hubId, runState.boundEpoch, { kCal }, onCommitted);
    } finally {
      this.pending = null;
    }
  }

  cancel(): void {
    this.pending = null;
    this.activeAbort?.(new Error('Speed calibration canceled.'));
  }
}
