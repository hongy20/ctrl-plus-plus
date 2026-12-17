import {
  STEER_STALL_MAX_WAIT_MS,
  STEER_STALL_MOTION_MIN_DEG,
  STEER_STALL_SETTLE_MS,
} from '../core/constants.ts';
import type { MotorTelemetry } from '../core/contracts.ts';

const STEER_RELEASE_POLL_INTERVAL_MS = 25;

export interface SteeringReleaseContext {
  steerPort: number;
  getPortTelemetry: (portId: number) => MotorTelemetry | null;
  subscribeTelemetry: (listener: (portId: number, telemetry: MotorTelemetry) => void) => () => void;
  sendRelease: () => Promise<void>;
  isStillValid: () => boolean;
}

/**
 * Monitors steering telemetry after a positioning command and releases active
 * hub position hold to passive brake once steering settles, stalls, or times out.
 */
export class SteeringReleaseController {
  private activeToken = 0;
  private activeCleanup: (() => void) | null = null;

  arm(ctx: SteeringReleaseContext): void {
    this.cancel();

    const token = ++this.activeToken;
    const startAt = Date.now();
    const initial = ctx.getPortTelemetry(ctx.steerPort);
    let anchorAngle: number | null = initial ? initial.angleDeg : null;
    let lastMotionAt = startAt;
    let fired = false;

    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let hardTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let unsubscribeTelemetry: (() => void) | null = null;

    const cleanup = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (hardTimeoutTimer !== null) {
        clearTimeout(hardTimeoutTimer);
        hardTimeoutTimer = null;
      }
      unsubscribeTelemetry?.();
      unsubscribeTelemetry = null;
      if (this.activeCleanup === cleanup) {
        this.activeCleanup = null;
      }
    };

    this.activeCleanup = cleanup;

    const triggerRelease = () => {
      if (fired || token !== this.activeToken) {
        return;
      }
      fired = true;
      cleanup();
      if (!ctx.isStillValid()) {
        return;
      }
      void ctx.sendRelease().catch(() => undefined);
    };

    const evaluate = (tel: MotorTelemetry, now: number) => {
      if (fired || token !== this.activeToken) {
        return;
      }
      if (anchorAngle === null) {
        anchorAngle = tel.angleDeg;
        lastMotionAt = now;
      } else if (Math.abs(tel.angleDeg - anchorAngle) >= STEER_STALL_MOTION_MIN_DEG) {
        anchorAngle = tel.angleDeg;
        lastMotionAt = now;
      }

      if (now - lastMotionAt >= STEER_STALL_SETTLE_MS) {
        triggerRelease();
      }
    };

    unsubscribeTelemetry = ctx.subscribeTelemetry((portId, tel) => {
      if (fired || token !== this.activeToken || portId !== ctx.steerPort || tel.updatedAt < startAt) {
        return;
      }
      evaluate(tel, Date.now());
    });

    pollTimer = setInterval(() => {
      if (fired || token !== this.activeToken) {
        return;
      }
      const now = Date.now();
      const current = ctx.getPortTelemetry(ctx.steerPort);
      if (current && current.updatedAt >= startAt) {
        evaluate(current, now);
      } else if (now - lastMotionAt >= STEER_STALL_SETTLE_MS) {
        triggerRelease();
      }
    }, STEER_RELEASE_POLL_INTERVAL_MS);

    hardTimeoutTimer = setTimeout(() => {
      triggerRelease();
    }, STEER_STALL_MAX_WAIT_MS);
  }

  cancel(): void {
    this.activeToken += 1;
    const cleanup = this.activeCleanup;
    this.activeCleanup = null;
    cleanup?.();
  }
}
