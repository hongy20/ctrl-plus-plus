import {
  CALIBRATION_STALL_TIMEOUT_MS,
  DISTANCE_CAL_DRIVE_SPEED,
  DISTANCE_CAL_TARGET_METERS,
  DISTANCE_CAL_TIMEOUT_MS,
  DISTANCE_CAL_TRIM_APPROACH_OFFSET_DEG,
  DISTANCE_CAL_TRIM_DEADBAND_DEG,
  DISTANCE_CAL_TRIM_EARLY_YAW_DEG,
  DISTANCE_CAL_TRIM_GAIN,
  DISTANCE_CAL_TRIM_MAX_ATTEMPTS,
  DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO,
  DISTANCE_CAL_TRIM_MAX_STALL_RETRIES,
  DISTANCE_CAL_TRIM_MAX_STEP_DEG,
  DISTANCE_CAL_TRIM_METERS,
  DISTANCE_CAL_TRIM_MIN_METERS,
  DISTANCE_CAL_TRIM_SHRINK_RATIO,
  DISTANCE_CAL_TRIM_SPEED,
  DISTANCE_CAL_TRIM_TIMEOUT_MS,
  HEADING_HOLD_IMU_STALE_MS,
  MIN_STEER_SPAN_DEG,
  STALL_HOLD_MS,
  STALL_SPEED_DEG_S,
  STEER_CAL_MAX_POWER,
  STEER_CAL_MAX_ROLL_METERS,
  STEER_CAL_RETURN_TIMEOUT_MS,
  STEER_CAL_ROLL_SPEED,
  STEER_CAL_SETTLE_MS,
  STEER_CAL_SPEED,
  STEER_END_STATE,
  STEER_MAX_POWER,
  STEER_SPEED,
} from '../core/constants.ts';
import type {
  HubProfile,
  ImuOrientationTelemetry,
  MotorPolarity,
  MotorTelemetry,
  SteeringCalibrationLimits,
  SteeringCalibrationResult,
} from '../core/contracts.ts';
import {
  commitHubCalibration,
  getHubCalibrationEpoch,
  onHubCalibrationEpochChange,
  verifyHubCalibrationCommit,
} from '../core/storage.ts';
import {
  encodeGoToAbsolutePosition,
  encodeStartPower,
  encodeStartSpeed,
} from '../lwp/codec.ts';
import { computeDistanceCalTargetDeg, computeTheoreticalMeters } from './telemetry.ts';

const STALL_POLL_INTERVAL_MS = 25;
const STALL_MOTION_MIN_DEG = 2;
const STEER_CENTER_TOLERANCE_DEG = 2;
const STEER_SETTLED_SPEED_DEG_S = 30;
const STEER_CENTER_TIMEOUT_MS = 1500;
const DRIVE_STOP_TIMEOUT_MS = 1200;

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

export interface MoveSteerWaitContext {
  steerPort: number;
  send: (packet: Uint8Array) => Promise<void>;
  getPortTelemetry: (portId: number) => MotorTelemetry | null;
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  registerAbort: (cleanup: () => void) => () => void;
  isAborted?: () => Error | null;
}

/** Command GoToAbsolutePosition on steering and wait until centered/settled or fallback settle elapses. */
export async function moveSteerAndWait(
  ctx: MoveSteerWaitContext,
  targetPos: number,
  speed: number,
  maxPower: number,
): Promise<void> {
  const preAbort = ctx.isAborted?.();
  if (preAbort) {
    throw preAbort;
  }

  const moveStartAt = Date.now();
  const initial = ctx.getPortTelemetry(ctx.steerPort);

  await ctx.send(
    encodeGoToAbsolutePosition(
      ctx.steerPort,
      targetPos,
      speed,
      maxPower,
      STEER_END_STATE,
      0,
    ),
  );

  const postSendAbort = ctx.isAborted?.();
  if (postSendAbort) {
    throw postSendAbort;
  }

  if (
    initial !== null &&
    Math.abs(initial.angleDeg - targetPos) <= STEER_CENTER_TOLERANCE_DEG &&
    (moveStartAt - initial.updatedAt >= STALL_HOLD_MS ||
      Math.abs(initial.speedDegPerSec) < STEER_SETTLED_SPEED_DEG_S)
  ) {
    return;
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let sawFresh = false;
    const stallTracker = new StallTracker(moveStartAt);
    let unregisterAbort: (() => void) | null = null;
    let noTelemetryTimer: ReturnType<typeof setTimeout> | null = null;
    let hardTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let unsubscribeTelemetry: (() => void) | null = null;

    const cleanup = () => {
      if (noTelemetryTimer !== null) {
        clearTimeout(noTelemetryTimer);
        noTelemetryTimer = null;
      }
      if (hardTimeoutTimer !== null) {
        clearTimeout(hardTimeoutTimer);
        hardTimeoutTimer = null;
      }
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      unsubscribeTelemetry?.();
      unsubscribeTelemetry = null;
      unregisterAbort?.();
      unregisterAbort = null;
    };

    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };

    const abortWait = (err: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    const evaluateSample = (tel: MotorTelemetry, now: number) => {
      if (settled) {
        return;
      }
      if (
        Math.abs(tel.angleDeg - targetPos) <= STEER_CENTER_TOLERANCE_DEG &&
        Math.abs(tel.speedDegPerSec) < STEER_SETTLED_SPEED_DEG_S
      ) {
        finish();
        return;
      }
      if (stallTracker.evaluate(tel, now)) {
        finish();
      }
    };

    unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
      if (settled || portId !== ctx.steerPort || tel.updatedAt < moveStartAt) {
        return;
      }
      if (!sawFresh) {
        sawFresh = true;
        if (noTelemetryTimer !== null) {
          clearTimeout(noTelemetryTimer);
          noTelemetryTimer = null;
        }
      }
      evaluateSample(tel, Date.now());
    });

    pollTimer = setInterval(() => {
      if (!sawFresh) {
        return;
      }
      const current = ctx.getPortTelemetry(ctx.steerPort);
      if (current && current.updatedAt >= moveStartAt) {
        evaluateSample(current, Date.now());
      }
    }, STALL_POLL_INTERVAL_MS);

    noTelemetryTimer = setTimeout(() => {
      if (!sawFresh) {
        finish();
      }
    }, STEER_CAL_SETTLE_MS);

    hardTimeoutTimer = setTimeout(() => {
      finish();
    }, STEER_CENTER_TIMEOUT_MS);

    unregisterAbort = ctx.registerAbort(() => {
      abortWait(ctx.isAborted?.() ?? new Error('Steering centering aborted.'));
    });
  });
}

interface DriveStopWaitContext {
  drivePort: number;
  getPortTelemetry: (portId: number) => MotorTelemetry | null;
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  registerAbort: (cleanup: () => void) => () => void;
  isAborted?: () => Error | null;
}

/** Wait at least STEER_CAL_SETTLE_MS and until fresh drive coast telemetry settles or times out. */
function waitDriveStopped(ctx: DriveStopWaitContext): Promise<void> {
  const preAbort = ctx.isAborted?.();
  if (preAbort) {
    return Promise.reject(preAbort);
  }

  const stopStartAt = Date.now();
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let minElapsed = false;
    let sawFresh = false;
    let driveSettled = false;
    const stallTracker = new StallTracker(stopStartAt);
    let unregisterAbort: (() => void) | null = null;
    let minTimer: ReturnType<typeof setTimeout> | null = null;
    let hardTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let unsubscribeTelemetry: (() => void) | null = null;

    const cleanup = () => {
      if (minTimer !== null) {
        clearTimeout(minTimer);
        minTimer = null;
      }
      if (hardTimeoutTimer !== null) {
        clearTimeout(hardTimeoutTimer);
        hardTimeoutTimer = null;
      }
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      unsubscribeTelemetry?.();
      unsubscribeTelemetry = null;
      unregisterAbort?.();
      unregisterAbort = null;
    };

    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };

    const abortWait = (err: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    const evaluateSample = (tel: MotorTelemetry, now: number) => {
      if (settled || driveSettled) {
        return;
      }
      if (stallTracker.evaluate(tel, now)) {
        driveSettled = true;
        if (minElapsed) {
          finish();
        }
      }
    };

    unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
      if (settled || portId !== ctx.drivePort || tel.updatedAt < stopStartAt) {
        return;
      }
      sawFresh = true;
      evaluateSample(tel, Date.now());
    });

    pollTimer = setInterval(() => {
      if (!sawFresh || driveSettled) {
        return;
      }
      const current = ctx.getPortTelemetry(ctx.drivePort);
      if (current && current.updatedAt >= stopStartAt) {
        evaluateSample(current, Date.now());
      }
    }, STALL_POLL_INTERVAL_MS);

    minTimer = setTimeout(() => {
      minElapsed = true;
      if (!sawFresh || driveSettled) {
        finish();
      }
    }, STEER_CAL_SETTLE_MS);

    hardTimeoutTimer = setTimeout(() => {
      finish();
    }, DRIVE_STOP_TIMEOUT_MS);

    unregisterAbort = ctx.registerAbort(() => {
      abortWait(ctx.isAborted?.() ?? new Error('Drive stop wait aborted.'));
    });
  });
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
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  registerAbort: (cleanup: () => void) => () => void;
  onPhaseChange?: (phase: 'homing-forward' | 'homing-return') => void;
  beforeCommit?: () => void;
  onCommitted: (limits: SteeringCalibrationLimits) => void;
}

export interface DistanceCalibrationContext {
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

export interface StraightTrackingTrimContext {
  hubId: string;
  drivePort: number;
  drivePolarity: MotorPolarity;
  steerPort: number;
  steerPolarity: MotorPolarity;
  tireDiameterMm: number;
  driveGearRatio: number;
  limits: SteeringCalibrationLimits;
  send: (packet: Uint8Array) => Promise<void>;
  getPortTelemetry: (portId: number) => MotorTelemetry | null;
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  getImuTelemetry: () => ImuOrientationTelemetry | null;
  subscribeImu: (listener: (imu: ImuOrientationTelemetry) => void) => () => void;
  registerAbort: (cleanup: () => void) => () => void;
  isAborted?: () => Error | null;
}

export interface StraightTrackingTrimResult {
  centerPos: number;
  attempts: number;
  measuredYawDeltaDeg: number;
}

/** Run 2-pass forward-rolling steering homing with exact reverse-to-start passes and atomic commit. */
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

  const registerPassAbort = (cleanupFn: () => void) => {
    const handler = () => cleanupFn();
    activePassAbort = handler;
    return () => {
      if (activePassAbort === handler) {
        activePassAbort = null;
      }
    };
  };

  const driveStopCtx: DriveStopWaitContext = {
    drivePort: ctx.drivePort,
    getPortTelemetry: ctx.getPortTelemetry,
    subscribeTelemetry: ctx.subscribeTelemetry,
    registerAbort: registerPassAbort,
    isAborted: () => abortReason,
  };

  const stopMotorsOnFailure = async () => {
    await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
    await ctx.send(encodeStartPower(ctx.drivePort, 0)).catch(() => undefined);
    await ctx.send(encodeStartPower(ctx.steerPort, 0)).catch(() => undefined);
  };

  const maxRollDeg = computeDistanceCalTargetDeg(
    ctx.tireDiameterMm,
    ctx.driveGearRatio,
    STEER_CAL_MAX_ROLL_METERS,
  );

  const rollingSeekStop = async (
    signedSteerSpeed: number,
  ): Promise<{ stopAngleDeg: number; startDriveDeg: number }> => {
    ctx.onPhaseChange?.('homing-forward');
    if (abortReason) {
      throw abortReason;
    }

    const startDriveDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
    const passStartAt = Date.now();
    await ctx.send(
      encodeStartSpeed(ctx.drivePort, STEER_CAL_ROLL_SPEED * ctx.drivePolarity, 100, 0),
    );
    if (abortReason) {
      throw abortReason;
    }
    await ctx.send(encodeStartSpeed(ctx.steerPort, signedSteerSpeed, STEER_CAL_MAX_POWER));
    if (abortReason) {
      throw abortReason;
    }

    return new Promise<{ stopAngleDeg: number; startDriveDeg: number }>((resolve, reject) => {
      let settled = false;
      const steerStall = new StallTracker(passStartAt);
      const driveStall = new StallTracker(passStartAt);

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

      const failPass = (err: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        void stopMotorsOnFailure().finally(() => {
          reject(err);
        });
      };

      const finishStop = (stopAngleDeg: number) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve({ stopAngleDeg, startDriveDeg });
      };

      const evaluateSteer = (tel: MotorTelemetry, now: number) => {
        if (settled || tel.updatedAt < passStartAt) {
          return;
        }
        if (steerStall.evaluate(tel, now)) {
          finishStop(tel.angleDeg);
        }
      };

      const evaluateDrive = (tel: MotorTelemetry, now: number) => {
        if (settled || tel.updatedAt < passStartAt) {
          return;
        }
        if (Math.abs(tel.angleDeg - startDriveDeg) >= maxRollDeg) {
          failPass(
            new Error(
              `Steering calibration exceeded ${STEER_CAL_MAX_ROLL_METERS} m forward roll limit.`,
            ),
          );
          return;
        }
        if (driveStall.evaluate(tel, now)) {
          failPass(new Error('Steering calibration aborted due to drive motor stall.'));
        }
      };

      const unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
        const now = Date.now();
        if (portId === ctx.steerPort) {
          evaluateSteer(tel, now);
        } else if (portId === ctx.drivePort) {
          evaluateDrive(tel, now);
        }
      });

      const pollTimer = setInterval(() => {
        const now = Date.now();
        const steerTel = ctx.getPortTelemetry(ctx.steerPort);
        if (steerTel) {
          evaluateSteer(steerTel, now);
        }
        const driveTel = ctx.getPortTelemetry(ctx.drivePort);
        if (driveTel) {
          evaluateDrive(driveTel, now);
        }
      }, STALL_POLL_INTERVAL_MS);

      const timeoutTimer = setTimeout(() => {
        failPass(
          new Error(`Steering calibration timed out after ${CALIBRATION_STALL_TIMEOUT_MS} ms.`),
        );
      }, CALIBRATION_STALL_TIMEOUT_MS);

      const initialNow = Date.now();
      const initialSteer = ctx.getPortTelemetry(ctx.steerPort);
      if (initialSteer && initialSteer.updatedAt >= passStartAt) {
        evaluateSteer(initialSteer, initialNow);
      }
      const initialDrive = ctx.getPortTelemetry(ctx.drivePort);
      if (initialDrive && initialDrive.updatedAt >= passStartAt) {
        evaluateDrive(initialDrive, initialNow);
      }
    });
  };

  const reverseReturn = async (targetDeg: number): Promise<void> => {
    if (targetDeg < 1) {
      return;
    }
    ctx.onPhaseChange?.('homing-return');
    if (abortReason) {
      throw abortReason;
    }

    const startDriveDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
    const returnStartAt = Date.now();
    await ctx.send(
      encodeStartSpeed(ctx.drivePort, -STEER_CAL_ROLL_SPEED * ctx.drivePolarity, 100, 0),
    );
    if (abortReason) {
      throw abortReason;
    }

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const driveStall = new StallTracker(returnStartAt);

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

      const failReturn = (err: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        void stopMotorsOnFailure().finally(() => {
          reject(err);
        });
      };

      const finishReturn = () => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        void ctx
          .send(encodeStartPower(ctx.drivePort, 127))
          .catch(() => undefined)
          .finally(() => {
            if (abortReason) {
              reject(abortReason);
            } else {
              resolve();
            }
          });
      };

      const evaluateDrive = (tel: MotorTelemetry, now: number) => {
        if (settled || tel.updatedAt < returnStartAt) {
          return;
        }
        if (Math.abs(tel.angleDeg - startDriveDeg) >= targetDeg) {
          finishReturn();
          return;
        }
        if (driveStall.evaluate(tel, now)) {
          failReturn(new Error('Steering homing return pass aborted due to drive motor stall.'));
        }
      };

      const unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
        if (portId === ctx.drivePort) {
          evaluateDrive(tel, Date.now());
        }
      });

      const pollTimer = setInterval(() => {
        const current = ctx.getPortTelemetry(ctx.drivePort);
        if (current) {
          evaluateDrive(current, Date.now());
        }
      }, STALL_POLL_INTERVAL_MS);

      const timeoutTimer = setTimeout(() => {
        failReturn(
          new Error(
            `Steering homing return pass timed out after ${STEER_CAL_RETURN_TIMEOUT_MS} ms.`,
          ),
        );
      }, STEER_CAL_RETURN_TIMEOUT_MS);
    });
  };

  try {
    if (!Number.isFinite(maxRollDeg) || maxRollDeg < 1) {
      throw new Error(`Invalid steering rolling-homing displacement: ${maxRollDeg}°.`);
    }

    const pass1 = await rollingSeekStop(-STEER_CAL_SPEED * ctx.steerPolarity);
    if (abortReason) {
      throw abortReason;
    }

    await ctx.send(encodeStartPower(ctx.drivePort, 127));
    if (abortReason) {
      throw abortReason;
    }
    await ctx.send(
      encodeGoToAbsolutePosition(
        ctx.steerPort,
        pass1.stopAngleDeg,
        STEER_CAL_SPEED,
        STEER_MAX_POWER,
        STEER_END_STATE,
        0,
      ),
    );
    if (abortReason) {
      throw abortReason;
    }

    await waitDriveStopped(driveStopCtx);
    if (abortReason) {
      throw abortReason;
    }

    const stop1DriveAngle = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg;
    const forwardDeg1 =
      stop1DriveAngle !== undefined ? Math.abs(stop1DriveAngle - pass1.startDriveDeg) : 0;
    if (forwardDeg1 >= 1) {
      await reverseReturn(forwardDeg1);
      await waitDriveStopped(driveStopCtx);
      if (abortReason) {
        throw abortReason;
      }
    }

    const pass2 = await rollingSeekStop(STEER_CAL_SPEED * ctx.steerPolarity);
    if (abortReason) {
      throw abortReason;
    }

    await ctx.send(encodeStartPower(ctx.drivePort, 127));
    if (abortReason) {
      throw abortReason;
    }

    const leftLimit = Math.min(pass1.stopAngleDeg, pass2.stopAngleDeg);
    const rightLimit = Math.max(pass1.stopAngleDeg, pass2.stopAngleDeg);
    if (Math.abs(rightLimit - leftLimit) < MIN_STEER_SPAN_DEG) {
      await ctx.send(encodeStartPower(ctx.drivePort, 0)).catch(() => undefined);
      await ctx.send(encodeStartPower(ctx.steerPort, 0)).catch(() => undefined);
      throw new Error(
        `Steering calibration span too small (${rightLimit - leftLimit}° < ${MIN_STEER_SPAN_DEG}°).`,
      );
    }

    const midpoint = Math.round((leftLimit + rightLimit) / 2);
    const centerPos = Object.is(midpoint, -0) ? 0 : midpoint;

    await waitDriveStopped(driveStopCtx);
    if (abortReason) {
      throw abortReason;
    }

    const stop2DriveAngle = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg;
    const forwardDeg2 =
      stop2DriveAngle !== undefined ? Math.abs(stop2DriveAngle - pass2.startDriveDeg) : 0;

    await ctx.send(
      encodeGoToAbsolutePosition(
        ctx.steerPort,
        centerPos,
        STEER_CAL_SPEED,
        STEER_MAX_POWER,
        STEER_END_STATE,
        0,
      ),
    );
    if (abortReason) {
      throw abortReason;
    }

    if (forwardDeg2 >= 1) {
      await reverseReturn(forwardDeg2);
      await waitDriveStopped(driveStopCtx);
      if (abortReason) {
        throw abortReason;
      }
    }

    await moveSteerAndWait(
      {
        steerPort: ctx.steerPort,
        send: ctx.send,
        getPortTelemetry: ctx.getPortTelemetry,
        subscribeTelemetry: ctx.subscribeTelemetry,
        registerAbort: registerPassAbort,
        isAborted: () => abortReason,
      },
      centerPos,
      STEER_CAL_SPEED,
      STEER_MAX_POWER,
    );
    if (abortReason) {
      throw abortReason;
    }

    await ctx.send(encodeStartPower(ctx.drivePort, 0));
    if (abortReason) {
      throw abortReason;
    }

    const limits: SteeringCalibrationLimits = {
      leftLimit,
      rightLimit,
      centerPos,
    };
    await verifyHubCalibrationCommit(ctx.hubId, expectedEpoch, () => {
      ctx.beforeCommit?.();
      ctx.onCommitted(limits);
    });
    return {
      leftLimit,
      rightLimit,
      centerPos,
    };
  } finally {
    unsubscribeEpoch();
    unregisterAbort();
  }
}

/**
 * Run orientation-guided forward-and-reverse straight-tracking trim before 1m distance calibration.
 * Reverses exact post-coast travel back to the start mark on every non-stalled pass (including confirmation).
 */
export async function runStraightTrackingTrimFlow(
  ctx: StraightTrackingTrimContext,
): Promise<StraightTrackingTrimResult> {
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

  const effectiveAbort = (): Error | null => abortReason ?? ctx.isAborted?.() ?? null;

  const unsubscribeEpoch = onHubCalibrationEpochChange((changedHubId) => {
    if (changedHubId === ctx.hubId) {
      triggerAbort(new Error('Distance calibration invalidated by profile reset or change.'));
    }
  });
  const unregisterAbort = ctx.registerAbort(() => {
    triggerAbort(new Error('Distance calibration aborted.'));
  });

  const registerPassAbort = (cleanupFn: () => void) => {
    const handler = () => cleanupFn();
    activePassAbort = handler;
    return () => {
      if (activePassAbort === handler) {
        activePassAbort = null;
      }
    };
  };

  const driveStopCtx: DriveStopWaitContext = {
    drivePort: ctx.drivePort,
    getPortTelemetry: ctx.getPortTelemetry,
    subscribeTelemetry: ctx.subscribeTelemetry,
    registerAbort: registerPassAbort,
    isAborted: effectiveAbort,
  };

  const steerWaitCtx: MoveSteerWaitContext = {
    steerPort: ctx.steerPort,
    send: ctx.send,
    getPortTelemetry: ctx.getPortTelemetry,
    subscribeTelemetry: ctx.subscribeTelemetry,
    registerAbort: registerPassAbort,
    isAborted: effectiveAbort,
  };

  const stopDriveOnFailure = async () => {
    await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
    await ctx.send(encodeStartPower(ctx.drivePort, 0)).catch(() => undefined);
  };

  const isImuFresh = (now: number): ImuOrientationTelemetry | null => {
    const imu = ctx.getImuTelemetry();
    if (!imu || now - imu.updatedAt > HEADING_HOLD_IMU_STALE_MS) {
      return null;
    }
    return imu;
  };

  let rollTargetDeg = computeDistanceCalTargetDeg(
    ctx.tireDiameterMm,
    ctx.driveGearRatio,
    DISTANCE_CAL_TRIM_METERS,
  );
  const minRollTargetDeg = computeDistanceCalTargetDeg(
    ctx.tireDiameterMm,
    ctx.driveGearRatio,
    DISTANCE_CAL_TRIM_MIN_METERS,
  );

  const rawCenter = ctx.limits.centerPos;
  const halfLeft = rawCenter - ctx.limits.leftLimit;
  const halfRight = ctx.limits.rightLimit - rawCenter;
  const minCenter = Math.min(
    rawCenter,
    Math.max(
      ctx.limits.leftLimit + 1,
      rawCenter - Math.floor(halfLeft * DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO),
    ),
  );
  const maxCenter = Math.max(
    rawCenter,
    Math.min(
      ctx.limits.rightLimit - 1,
      rawCenter + Math.floor(halfRight * DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO),
    ),
  );

  const forwardTrimPass = async (
    targetDeg: number,
    headingStart: number,
  ): Promise<'reached' | 'early-yaw' | 'stalled' | 'timeout' | 'stale-imu'> => {
    const abortErr = effectiveAbort();
    if (abortErr) {
      throw abortErr;
    }
    const startDriveDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
    const passStartAt = Date.now();
    await ctx.send(
      encodeStartSpeed(ctx.drivePort, DISTANCE_CAL_TRIM_SPEED * ctx.drivePolarity, 100, 0),
    );
    const postSendAbort = effectiveAbort();
    if (postSendAbort) {
      throw postSendAbort;
    }

    return new Promise<'reached' | 'early-yaw' | 'stalled' | 'timeout' | 'stale-imu'>(
      (resolve, reject) => {
        let settled = false;
        const driveStall = new StallTracker(passStartAt);

        const cleanup = () => {
          clearInterval(pollTimer);
          clearTimeout(timeoutTimer);
          unsubscribeTelemetry();
          unsubscribeImu();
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

        const finishPass = (
          outcome: 'reached' | 'early-yaw' | 'stalled' | 'timeout' | 'stale-imu',
        ) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(outcome);
        };

        const evaluateDrive = (tel: MotorTelemetry, now: number) => {
          if (settled || tel.updatedAt < passStartAt) {
            return;
          }
          if (Math.abs(tel.angleDeg - startDriveDeg) >= targetDeg) {
            finishPass('reached');
            return;
          }
          if (driveStall.evaluate(tel, now)) {
            finishPass('stalled');
          }
        };

        const evaluateImu = (now: number) => {
          if (settled) {
            return;
          }
          const imu = isImuFresh(now);
          if (!imu) {
            finishPass('stale-imu');
            return;
          }
          if (Math.abs(imu.headingDeg - headingStart) >= DISTANCE_CAL_TRIM_EARLY_YAW_DEG) {
            finishPass('early-yaw');
          }
        };

        const unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
          if (portId === ctx.drivePort) {
            evaluateDrive(tel, Date.now());
          }
        });

        const unsubscribeImu = ctx.subscribeImu(() => {
          evaluateImu(Date.now());
        });

        const pollTimer = setInterval(() => {
          const now = Date.now();
          evaluateImu(now);
          const current = ctx.getPortTelemetry(ctx.drivePort);
          if (current) {
            evaluateDrive(current, now);
          }
        }, STALL_POLL_INTERVAL_MS);

        const timeoutTimer = setTimeout(() => {
          finishPass('timeout');
        }, DISTANCE_CAL_TRIM_TIMEOUT_MS);
      },
    );
  };

  const reverseTrimPass = async (targetDeg: number): Promise<void> => {
    const abortErr = effectiveAbort();
    if (abortErr) {
      throw abortErr;
    }
    if (targetDeg < 1) {
      return;
    }

    const startDriveDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
    const returnStartAt = Date.now();
    await ctx.send(
      encodeStartSpeed(ctx.drivePort, -DISTANCE_CAL_TRIM_SPEED * ctx.drivePolarity, 100, 0),
    );
    const postSendAbort = effectiveAbort();
    if (postSendAbort) {
      throw postSendAbort;
    }

    const outcome = await new Promise<'reached' | 'stalled' | 'timeout' | 'stale-imu'>(
      (resolve, reject) => {
        let settled = false;
        const driveStall = new StallTracker(returnStartAt);

        const cleanup = () => {
          clearInterval(pollTimer);
          clearTimeout(timeoutTimer);
          unsubscribeTelemetry();
          unsubscribeImu();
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

        const finishReturn = (result: 'reached' | 'stalled' | 'timeout' | 'stale-imu') => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(result);
        };

        const evaluateDrive = (tel: MotorTelemetry, now: number) => {
          if (settled || tel.updatedAt < returnStartAt) {
            return;
          }
          if (Math.abs(tel.angleDeg - startDriveDeg) >= targetDeg) {
            finishReturn('reached');
            return;
          }
          if (driveStall.evaluate(tel, now)) {
            finishReturn('stalled');
          }
        };

        const evaluateImu = (now: number) => {
          if (settled) {
            return;
          }
          if (!isImuFresh(now)) {
            finishReturn('stale-imu');
          }
        };

        const unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
          if (portId === ctx.drivePort) {
            evaluateDrive(tel, Date.now());
          }
        });

        const unsubscribeImu = ctx.subscribeImu(() => {
          evaluateImu(Date.now());
        });

        const pollTimer = setInterval(() => {
          const now = Date.now();
          evaluateImu(now);
          const current = ctx.getPortTelemetry(ctx.drivePort);
          if (current) {
            evaluateDrive(current, now);
          }
        }, STALL_POLL_INTERVAL_MS);

        const timeoutTimer = setTimeout(() => {
          finishReturn('timeout');
        }, DISTANCE_CAL_TRIM_TIMEOUT_MS);
      },
    );

    if (outcome !== 'reached') {
      await stopDriveOnFailure();
      if (outcome === 'stalled') {
        throw new Error('Straight-tracking trim aborted due to drive motor stall on return.');
      }
      if (outcome === 'stale-imu') {
        throw new Error('Straight-tracking trim aborted: orientation updates stalled during return.');
      }
      throw new Error(
        `Straight-tracking trim return pass timed out after ${DISTANCE_CAL_TRIM_TIMEOUT_MS} ms.`,
      );
    }

    await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
    const postBrakeAbort = effectiveAbort();
    if (postBrakeAbort) {
      throw postBrakeAbort;
    }
    await waitDriveStopped(driveStopCtx);
  };

  try {
    if (
      !Number.isFinite(rollTargetDeg) ||
      rollTargetDeg < 1 ||
      !Number.isFinite(minRollTargetDeg) ||
      minRollTargetDeg < 1
    ) {
      throw new Error(`Invalid straight-tracking trim displacement: ${rollTargetDeg}°.`);
    }

    let candidateCenter = rawCenter;
    let attempts = 0;
    let stallRetries = 0;

    while (attempts < DISTANCE_CAL_TRIM_MAX_ATTEMPTS) {
      const preMoveAbort = effectiveAbort();
      if (preMoveAbort) {
        throw preMoveAbort;
      }

      // Gear backlash: the wheel angle for a setting depends on the approach side, and a 1–4°
      // nudge may not move the wheels at all. Pre-load below the candidate, then move onto it,
      // so every pass reaches its center from the same (lower-position) side.
      const approachPos = Math.max(
        ctx.limits.leftLimit + 1,
        candidateCenter - DISTANCE_CAL_TRIM_APPROACH_OFFSET_DEG,
      );
      for (let approach = 0; approach < 2; approach += 1) {
        for (const targetPos of [approachPos, candidateCenter]) {
          await moveSteerAndWait(steerWaitCtx, targetPos, STEER_SPEED, STEER_MAX_POWER);
          const postSteerAbort = effectiveAbort();
          if (postSteerAbort) {
            throw postSteerAbort;
          }
        }
        const steerTel = ctx.getPortTelemetry(ctx.steerPort);
        if (
          steerTel === null ||
          Math.abs(steerTel.angleDeg - candidateCenter) <= STEER_CENTER_TOLERANCE_DEG
        ) {
          break;
        }
      }

      const startImu = isImuFresh(Date.now());
      if (!startImu) {
        await stopDriveOnFailure();
        throw new Error('Straight-tracking trim aborted: orientation updates stalled.');
      }

      const headingStart = startImu.headingDeg;
      const startDriveDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
      const outcome = await forwardTrimPass(rollTargetDeg, headingStart);

      if (outcome === 'timeout' || outcome === 'stale-imu') {
        await stopDriveOnFailure();
        if (outcome === 'stale-imu') {
          throw new Error('Straight-tracking trim aborted: orientation updates stalled.');
        }
        throw new Error(
          `Straight-tracking trim forward pass timed out after ${DISTANCE_CAL_TRIM_TIMEOUT_MS} ms.`,
        );
      }

      await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
      const postBrakeAbort = effectiveAbort();
      if (postBrakeAbort) {
        throw postBrakeAbort;
      }

      await waitDriveStopped(driveStopCtx);
      const postStopAbort = effectiveAbort();
      if (postStopAbort) {
        throw postStopAbort;
      }

      const endDriveDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? startDriveDeg;
      const traveledDeg = Math.abs(endDriveDeg - startDriveDeg);

      if (outcome === 'stalled') {
        const nextTargetDeg = Math.floor(traveledDeg * DISTANCE_CAL_TRIM_SHRINK_RATIO);
        stallRetries += 1;
        if (
          nextTargetDeg < minRollTargetDeg ||
          stallRetries > DISTANCE_CAL_TRIM_MAX_STALL_RETRIES
        ) {
          await stopDriveOnFailure();
          throw new Error('Not enough clear space for straight-tracking trim.');
        }
        rollTargetDeg = nextTargetDeg;
        await reverseTrimPass(traveledDeg);
        continue;
      }

      const endImu = isImuFresh(Date.now());
      if (!endImu) {
        await stopDriveOnFailure();
        throw new Error('Straight-tracking trim aborted: orientation updates stalled.');
      }

      const rawDeltaYaw = endImu.headingDeg - headingStart;
      const deltaYaw = Object.is(rawDeltaYaw, -0) ? 0 : rawDeltaYaw;
      attempts += 1;

      await reverseTrimPass(traveledDeg);
      const postReturnAbort = effectiveAbort();
      if (postReturnAbort) {
        throw postReturnAbort;
      }
      if (getHubCalibrationEpoch(ctx.hubId) !== expectedEpoch) {
        throw new Error('Distance calibration invalidated by profile reset or change.');
      }

      if (outcome === 'reached' && Math.abs(deltaYaw) <= DISTANCE_CAL_TRIM_DEADBAND_DEG) {
        return {
          centerPos: candidateCenter,
          attempts,
          measuredYawDeltaDeg: deltaYaw,
        };
      }

      if (attempts >= DISTANCE_CAL_TRIM_MAX_ATTEMPTS) {
        await stopDriveOnFailure();
        throw new Error(
          `Straight-tracking trim did not converge within ${DISTANCE_CAL_TRIM_MAX_ATTEMPTS} passes.`,
        );
      }

      let rawStep = Math.round(-deltaYaw * DISTANCE_CAL_TRIM_GAIN);
      if (rawStep === 0 && Math.abs(deltaYaw) > DISTANCE_CAL_TRIM_DEADBAND_DEG) {
        rawStep = deltaYaw > 0 ? -1 : 1;
      }
      const step = Math.max(
        -DISTANCE_CAL_TRIM_MAX_STEP_DEG,
        Math.min(DISTANCE_CAL_TRIM_MAX_STEP_DEG, rawStep),
      );
      const bounded = Math.max(
        minCenter,
        Math.min(maxCenter, candidateCenter + step * ctx.steerPolarity),
      );
      const nextCenter = Object.is(bounded, -0) ? 0 : bounded;
      if (nextCenter === candidateCenter) {
        await stopDriveOnFailure();
        throw new Error('Straight-tracking trim reached steering adjustment limit without converging.');
      }
      candidateCenter = nextCenter;
    }

    await stopDriveOnFailure();
    throw new Error(
      `Straight-tracking trim did not converge within ${DISTANCE_CAL_TRIM_MAX_ATTEMPTS} passes.`,
    );
  } finally {
    unsubscribeEpoch();
    unregisterAbort();
  }
}

interface PendingDistanceCal {
  hubId: string;
  boundTireDiameterMm: number;
  boundDriveGearRatio: number;
  boundEpoch: string;
  targetDeg: number;
  completed: boolean;
}

/** Manages the Cancel-free 2-step 1m distance calibration run and atomic save lifecycle. */
export class DistanceCalibrationSession {
  private pending: PendingDistanceCal | null = null;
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

  async start(ctx: DistanceCalibrationContext): Promise<void> {
    const targetDeg = computeDistanceCalTargetDeg(
      ctx.tireDiameterMm,
      ctx.driveGearRatio,
      DISTANCE_CAL_TARGET_METERS,
    );
    if (!Number.isFinite(targetDeg) || targetDeg < 1) {
      throw new Error(`Invalid distance calibration target displacement: ${targetDeg}°.`);
    }

    const boundEpoch = getHubCalibrationEpoch(ctx.hubId);
    const startAngleDeg = ctx.getPortTelemetry(ctx.drivePort)?.angleDeg ?? 0;
    const runStartAt = Date.now();

    const runState: PendingDistanceCal = {
      hubId: ctx.hubId,
      boundTireDiameterMm: ctx.tireDiameterMm,
      boundDriveGearRatio: ctx.driveGearRatio,
      boundEpoch,
      targetDeg,
      completed: false,
    };
    this.pending = runState;

    let aborted = false;
    let activeDriveAbort: ((err: Error) => void) | null = null;
    let activeStopAbort: (() => void) | null = null;
    this.activeAbort = (err: Error) => {
      activeDriveAbort?.(err);
      activeStopAbort?.();
    };

    const unregisterAbort = ctx.registerAbort(() => {
      aborted = true;
      this.activeAbort?.(new Error('Distance calibration aborted.'));
    });

    try {
      await ctx.send(encodeStartSpeed(ctx.drivePort, DISTANCE_CAL_DRIVE_SPEED * ctx.drivePolarity));
      if (aborted || this.pending !== runState) {
        throw new Error('Distance calibration aborted.');
      }

      const outcome = await new Promise<'reached' | 'stalled' | 'timeout'>((resolve, reject) => {
        let settled = false;
        const stallTracker = new StallTracker(runStartAt);

        const cleanup = () => {
          clearInterval(pollTimer);
          clearTimeout(timeoutTimer);
          unsubscribeTelemetry();
          if (activeDriveAbort === abortRun) {
            activeDriveAbort = null;
          }
        };

        const abortRun = (err: Error) => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(err);
        };
        activeDriveAbort = abortRun;

        const finishDrive = (result: 'reached' | 'stalled' | 'timeout') => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(result);
        };

        const evaluateSample = (tel: MotorTelemetry, now: number) => {
          if (settled || tel.updatedAt < runStartAt) {
            return;
          }

          if (Math.abs(tel.angleDeg - startAngleDeg) >= targetDeg) {
            finishDrive('reached');
            return;
          }

          if (stallTracker.evaluate(tel, now)) {
            finishDrive('stalled');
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
          finishDrive('timeout');
        }, DISTANCE_CAL_TIMEOUT_MS);
      });

      if (outcome !== 'reached') {
        await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
        await ctx.send(encodeStartPower(ctx.drivePort, 0)).catch(() => undefined);
        throw new Error(
          outcome === 'stalled'
            ? 'Distance calibration aborted due to drive motor stall.'
            : `Distance calibration timed out after ${DISTANCE_CAL_TIMEOUT_MS} ms.`,
        );
      }

      await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
      if (aborted || this.pending !== runState) {
        throw new Error('Distance calibration aborted before stop completed.');
      }

      await waitDriveStopped({
        drivePort: ctx.drivePort,
        getPortTelemetry: ctx.getPortTelemetry,
        subscribeTelemetry: ctx.subscribeTelemetry,
        registerAbort: (cb) => {
          const handler = () => cb();
          activeStopAbort = handler;
          return () => {
            if (activeStopAbort === handler) {
              activeStopAbort = null;
            }
          };
        },
        isAborted: () =>
          aborted || this.pending !== runState
            ? new Error('Distance calibration aborted before stop completed.')
            : null,
      });

      if (aborted || this.pending !== runState) {
        throw new Error('Distance calibration aborted before stop completed.');
      }

      await ctx.send(encodeStartPower(ctx.drivePort, 0));
      if (this.pending === runState && !aborted) {
        runState.completed = true;
      } else {
        throw new Error('Distance calibration aborted before stop completed.');
      }
    } catch (error) {
      if (this.pending === runState) {
        this.pending = null;
      }
      throw error;
    } finally {
      this.activeAbort = null;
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
      throw new Error('No completed distance calibration run is ready to save.');
    }
    if (typeof measuredMeters !== 'number' || !Number.isFinite(measuredMeters) || measuredMeters <= 0) {
      throw new Error('Measured distance must be a finite number greater than 0.');
    }
    if (currentTireDiameterMm !== runState.boundTireDiameterMm) {
      this.pending = null;
      throw new Error('Tire diameter changed since distance calibration run started.');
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
            throw new Error('Pending distance calibration run was aborted before save completed.');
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

  abort(reason = 'Distance calibration aborted.'): void {
    this.pending = null;
    this.activeAbort?.(new Error(reason));
  }
}
