import {
  CALIBRATION_STALL_TIMEOUT_MS,
  MIN_STEER_SPAN_DEG,
  SPEED_CAL_DRIVE_SPEED,
  SPEED_CAL_TARGET_METERS,
  SPEED_CAL_TIMEOUT_MS,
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
} from '../core/constants.ts';
import type {
  HubProfile,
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
import { computeSpeedCalTargetDeg, computeTheoreticalMeters } from './telemetry.ts';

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

  const maxRollDeg = computeSpeedCalTargetDeg(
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
    let activeDriveAbort: ((err: Error) => void) | null = null;
    let activeStopAbort: (() => void) | null = null;
    this.activeAbort = (err: Error) => {
      activeDriveAbort?.(err);
      activeStopAbort?.();
    };

    const unregisterAbort = ctx.registerAbort(() => {
      aborted = true;
      this.activeAbort?.(new Error('Speed calibration aborted.'));
    });

    try {
      await ctx.send(encodeStartSpeed(ctx.drivePort, SPEED_CAL_DRIVE_SPEED * ctx.drivePolarity));
      if (aborted || this.pending !== runState) {
        throw new Error('Speed calibration aborted.');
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
        }, SPEED_CAL_TIMEOUT_MS);
      });

      if (outcome !== 'reached') {
        await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
        await ctx.send(encodeStartPower(ctx.drivePort, 0)).catch(() => undefined);
        throw new Error(
          outcome === 'stalled'
            ? 'Speed calibration aborted due to drive motor stall.'
            : `Speed calibration timed out after ${SPEED_CAL_TIMEOUT_MS} ms.`,
        );
      }

      await ctx.send(encodeStartPower(ctx.drivePort, 127)).catch(() => undefined);
      if (aborted || this.pending !== runState) {
        throw new Error('Speed calibration aborted before stop completed.');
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
            ? new Error('Speed calibration aborted before stop completed.')
            : null,
      });

      if (aborted || this.pending !== runState) {
        throw new Error('Speed calibration aborted before stop completed.');
      }

      await ctx.send(encodeStartPower(ctx.drivePort, 0));
      if (this.pending === runState && !aborted) {
        runState.completed = true;
      } else {
        throw new Error('Speed calibration aborted before stop completed.');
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
