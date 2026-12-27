import {
  BRAKE_FULL_STOP_DURATION_MS,
  BRAKE_TAP_STEP_RATIO,
  BRAKE_TICK_HZ,
  HOLD_BRAKE_SPEED_MPS,
} from '../core/constants.ts';
import type { BrakeMode, BrakeResult } from '../core/contracts.ts';

export interface BrakeContext {
  getLiveSpeedMps: () => number;
  getCommandedSpeedMps: () => number;
  getMaxSpeedMps: () => number;
  sendDriveSpeed: (targetMps: number) => Promise<void>;
  sendBrakeHold: () => Promise<void>;
  onAccepted?: () => void;
  onStopped: () => void;
}

/** Smooth progressive braking ramp: a full stop or a `BRAKE_TAP_STEP_RATIO` of max speed step. */
export class BrakeController {
  private activeToken = 0;
  private activeTimer: ReturnType<typeof setInterval> | null = null;
  private activeResolve: ((result: BrakeResult) => void) | null = null;

  async brake(mode: BrakeMode, ctx: BrakeContext): Promise<BrakeResult> {
    if (mode !== 'full' && mode !== 'step') {
      throw new Error(`Unknown brake mode: ${String(mode)}.`);
    }

    const liveSpeedMps = ctx.getLiveSpeedMps();
    const commandedSpeedMps = ctx.getCommandedSpeedMps();
    // Step from the target speed (the latest intent), not live speed, which lags behind it.
    const stepTargetMag =
      mode === 'step'
        ? Math.max(0, Math.abs(commandedSpeedMps) - BRAKE_TAP_STEP_RATIO * ctx.getMaxSpeedMps())
        : 0;

    ctx.onAccepted?.();

    // Supersede any existing active brake ramp cleanly as incomplete.
    this.cancel();

    const token = ++this.activeToken;
    const isFullStopTarget = stepTargetMag < HOLD_BRAKE_SPEED_MPS;
    const effectiveTargetMag = isFullStopTarget ? 0 : stepTargetMag;

    if (
      (isFullStopTarget && Math.abs(liveSpeedMps) < HOLD_BRAKE_SPEED_MPS) ||
      Math.abs(liveSpeedMps) <= effectiveTargetMag + 1e-9
    ) {
      if (isFullStopTarget || Math.abs(liveSpeedMps) < HOLD_BRAKE_SPEED_MPS) {
        await ctx.sendBrakeHold();
        if (token !== this.activeToken) {
          return { completed: false };
        }
        ctx.onStopped();
        return { completed: true };
      }

      // Clamp to current live speed without accelerating toward a higher target.
      await ctx.sendDriveSpeed(liveSpeedMps);
      return { completed: token === this.activeToken };
    }

    return new Promise<BrakeResult>((resolve) => {
      const tickMs = 1000 / BRAKE_TICK_HZ;
      const directionSign = Math.sign(liveSpeedMps);
      const startMag = Math.abs(liveSpeedMps);
      const targetMag = effectiveTargetMag;
      const durationMs = BRAKE_FULL_STOP_DURATION_MS;
      const startAt = Date.now();
      let stepCount = 0;
      let stepping = false;

      const finish = (completed: boolean) => {
        if (this.activeTimer !== null) {
          clearInterval(this.activeTimer);
          this.activeTimer = null;
        }
        if (this.activeResolve === finishResolve) {
          this.activeResolve = null;
        }
        resolve({ completed });
      };

      const finishResolve = (result: BrakeResult) => {
        finish(result.completed);
      };

      this.activeResolve = finishResolve;

      this.activeTimer = setInterval(() => {
        if (stepping || token !== this.activeToken) {
          return;
        }
        stepping = true;

        stepCount += 1;
        const elapsedMs = Math.max(stepCount * tickMs, Date.now() - startAt);
        const u = Math.min(1, elapsedMs / durationMs);
        const remaining = Math.max(0, 1 - u);
        const currentMag = targetMag + (startMag - targetMag) * remaining ** 3;
        const reachedStop = targetMag === 0 && (u >= 1 || currentMag < HOLD_BRAKE_SPEED_MPS);
        const reachedPartialTarget = targetMag > 0 && (u >= 1 || currentMag <= targetMag + 1e-9);

        if (reachedStop) {
          if (this.activeTimer !== null) {
            clearInterval(this.activeTimer);
            this.activeTimer = null;
          }
          void ctx
            .sendBrakeHold()
            .then(() => {
              if (token !== this.activeToken) {
                finish(false);
                return;
              }
              ctx.onStopped();
              finish(true);
            })
            .catch(() => {
              finish(false);
            });
          return;
        }

        if (reachedPartialTarget) {
          if (this.activeTimer !== null) {
            clearInterval(this.activeTimer);
            this.activeTimer = null;
          }
          void ctx
            .sendDriveSpeed(directionSign * targetMag)
            .then(() => {
              finish(token === this.activeToken);
            })
            .catch(() => {
              finish(false);
            });
          return;
        }

        void ctx
          .sendDriveSpeed(directionSign * currentMag)
          .then(() => {
            stepping = false;
          })
          .catch(() => {
            if (targetMag === 0 && token === this.activeToken) {
              void ctx
                .sendBrakeHold()
                .then(() => {
                  if (token === this.activeToken) {
                    ctx.onStopped();
                  }
                  finish(false);
                })
                .catch(() => {
                  finish(false);
                });
              return;
            }
            finish(false);
          });
      }, tickMs);
    });
  }

  cancel(): void {
    this.activeToken += 1;
    if (this.activeTimer !== null) {
      clearInterval(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.activeResolve) {
      const resolve = this.activeResolve;
      this.activeResolve = null;
      resolve({ completed: false });
    }
  }
}
