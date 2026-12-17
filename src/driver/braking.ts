import {
  BRAKE_FULL_STOP_DURATION_MS,
  BRAKE_MIN_DURATION_MS,
  BRAKE_TICK_HZ,
  DEFAULT_BRAKE_INTENSITY,
  HOLD_BRAKE_SPEED_MPS,
} from '../core/constants.ts';
import type { BrakeResult } from '../core/contracts.ts';

export interface BrakeContext {
  getLiveSpeedMps: () => number;
  getCommandedSpeedMps: () => number;
  sendDriveSpeed: (targetMps: number) => Promise<void>;
  sendBrakeHold: () => Promise<void>;
  onAccepted?: () => void;
  onStopped: () => void;
}

/** Smooth progressive braking ramp supporting both full stops and partial slowdowns. */
export class BrakeController {
  private activeToken = 0;
  private activeTimer: ReturnType<typeof setInterval> | null = null;
  private activeResolve: ((result: BrakeResult) => void) | null = null;

  async brake(
    intensity: number | undefined,
    targetSpeedMps = 0,
    ctx: BrakeContext,
  ): Promise<BrakeResult> {
    if (typeof targetSpeedMps !== 'number' || !Number.isFinite(targetSpeedMps)) {
      throw new Error('Brake targetSpeedMps must be a finite number.');
    }
    if (intensity !== undefined && (typeof intensity !== 'number' || !Number.isFinite(intensity))) {
      throw new Error('Brake intensity must be a finite number.');
    }

    const effectiveIntensity = Math.min(1.0, Math.max(0.01, intensity ?? DEFAULT_BRAKE_INTENSITY));
    const liveSpeedMps = ctx.getLiveSpeedMps();
    const commandedSpeedMps = ctx.getCommandedSpeedMps();
    const maxActiveMag = Math.max(Math.abs(liveSpeedMps), Math.abs(commandedSpeedMps));
    const refSpeed =
      Math.abs(liveSpeedMps) >= Math.abs(commandedSpeedMps) ? liveSpeedMps : commandedSpeedMps;

    if (targetSpeedMps !== 0) {
      if (maxActiveMag < HOLD_BRAKE_SPEED_MPS) {
        throw new Error('Cannot apply non-zero partial brake target while stationary.');
      }
      if (Math.sign(targetSpeedMps) !== Math.sign(refSpeed)) {
        throw new Error('Brake targetSpeedMps cannot oppose the current direction of travel.');
      }
      if (Math.abs(targetSpeedMps) > maxActiveMag + 1e-9) {
        throw new Error('Brake targetSpeedMps cannot exceed active vehicle speed.');
      }
    }

    ctx.onAccepted?.();

    // Supersede any existing active brake ramp cleanly as incomplete.
    this.cancel();

    const token = ++this.activeToken;
    const isFullStopTarget = Math.abs(targetSpeedMps) < HOLD_BRAKE_SPEED_MPS;
    const effectiveTargetMag = isFullStopTarget ? 0 : Math.abs(targetSpeedMps);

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
      const dropRatio = (startMag - targetMag) / startMag;
      const intensityScale = DEFAULT_BRAKE_INTENSITY / effectiveIntensity;
      const durationMs = Math.max(
        BRAKE_MIN_DURATION_MS,
        BRAKE_FULL_STOP_DURATION_MS * dropRatio * intensityScale,
      );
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
