import {
  UTURN_LEG_TIMEOUT_MS,
  UTURN_MAX_LEG_METERS,
  UTURN_MAX_LEGS,
  UTURN_SPEED_MPS,
  UTURN_STALL_GRACE_MS,
  UTURN_STALL_MIN_PROGRESS_DEG,
  UTURN_STALL_WINDOW_MS,
  UTURN_STEER_SETTLE_MS,
  UTURN_TARGET_YAW_DEG,
  UTURN_TICK_MS,
  UTURN_TRAPPED_MIN_METERS,
  UTURN_TRAPPED_MIN_YAW_DEG,
  UTURN_TRAPPED_STALL_COUNT,
  UTURN_YAW_TOLERANCE_DEG,
} from '../core/constants.ts';
import type { UTurnDirection, UTurnExitReason, UTurnResult } from '../core/contracts.ts';

export interface UTurnContext {
  direction: UTurnDirection;
  /** Target cumulative signed turn in degrees (defaults to 172° for a 180° U-turn). */
  targetSignedYawDeg?: number;
  /** Optional straight reverse clearance distance in meters before starting turn leg 1. */
  reverseClearanceMeters?: number;
  /** Continuous unwrapped heading (clockwise-positive), or null when unavailable. */
  getHeadingDeg: () => number | null;
  /** Drive encoder degrees signed so that positive means the vehicle rolls forward. */
  getDriveTravelDeg: () => number | null;
  /** Converts drive encoder degrees into absolute floor meters. */
  driveDegToMeters: (deg: number) => number;
  /** Signed vehicle speed; positive forward. Sent without acceleration profile. */
  sendDriveSpeed: (signedMps: number) => Promise<void>;
  /** Normalized steering (-1 full left, 0 center, +1 full right). */
  sendSteer: (norm: number) => Promise<void>;
  sendBrakeHold: () => Promise<void>;
  subscribeDriveTelemetry: (listener: () => void) => () => void;
  subscribeImu: (listener: () => void) => () => void;
}

type LegExit = 'target' | 'stall' | 'distance' | 'timeout' | 'aborted';

const DEFAULT_TARGET_SIGNED_YAW_DEG = UTURN_TARGET_YAW_DEG - UTURN_YAW_TOLERANCE_DEG;

/**
 * Closed-loop multi-point maneuver controller: optionally reverses straight for clearance,
 * then alternates forward full-lock and reverse opposite-lock legs until cumulative signed yaw
 * reaches the target, with wall-stall reversal, trapped-corridor guard, per-leg travel/time
 * caps, and synchronous abort.
 */
export class UTurnController {
  private readonly ctx: UTurnContext;
  private readonly yawSign: 1 | -1;
  private readonly targetSignedYawDeg: number;
  private readonly reverseClearanceMeters: number;
  private active = false;
  private startHeadingDeg = 0;
  private lastSignedYawDeg = 0;
  private startedAt = 0;
  private legsUsed = 0;
  private resolveRun: ((result: UTurnResult) => void) | null = null;
  private cancelWait: (() => void) | null = null;

  constructor(ctx: UTurnContext) {
    this.ctx = ctx;
    this.yawSign = ctx.direction === 'left' ? -1 : 1;
    this.targetSignedYawDeg = ctx.targetSignedYawDeg ?? DEFAULT_TARGET_SIGNED_YAW_DEG;
    this.reverseClearanceMeters = Math.max(0, ctx.reverseClearanceMeters ?? 0);
  }

  isActive(): boolean {
    return this.active;
  }

  run(): Promise<UTurnResult> {
    if (this.active || this.resolveRun) {
      return Promise.reject(new Error('U-turn is already running.'));
    }
    const heading = this.ctx.getHeadingDeg();
    if (heading === null || !Number.isFinite(heading)) {
      return Promise.reject(new Error('Cannot start U-turn without live heading.'));
    }
    this.startHeadingDeg = heading;
    this.lastSignedYawDeg = 0;
    this.startedAt = Date.now();
    this.legsUsed = 0;
    this.active = true;

    return new Promise<UTurnResult>((resolve) => {
      this.resolveRun = resolve;
      void this.execute().catch(() => {
        if (!this.active) {
          return;
        }
        // Link-level send failure: best-effort brake, then report aborted.
        this.active = false;
        void this.ctx.sendBrakeHold().catch(() => undefined);
        this.settle('aborted');
      });
    });
  }

  /** Synchronously cancel all pending steps/timers/listeners and resolve as aborted. */
  abort(): void {
    if (!this.active) {
      return;
    }
    this.active = false;
    const cancel = this.cancelWait;
    this.cancelWait = null;
    cancel?.();
    this.settle('aborted');
  }

  private settle(reason: UTurnExitReason): void {
    const resolve = this.resolveRun;
    this.resolveRun = null;
    resolve?.({
      completed: reason === 'target_reached',
      reason,
      direction: this.ctx.direction,
      legsUsed: this.legsUsed,
      turnedDeg: this.lastSignedYawDeg,
      durationMs: Date.now() - this.startedAt,
    });
  }

  private signedYawDeg(): number {
    const heading = this.ctx.getHeadingDeg();
    if (heading !== null && Number.isFinite(heading)) {
      this.lastSignedYawDeg = (heading - this.startHeadingDeg) * this.yawSign;
    }
    return this.lastSignedYawDeg;
  }

  private async execute(): Promise<void> {
    let trappedCount = 0;

    if (this.reverseClearanceMeters > 0) {
      await this.ctx.sendSteer(0);
      if (!this.active) return;
      if (!(await this.sleep(UTURN_STEER_SETTLE_MS))) return;

      if (this.signedYawDeg() >= this.targetSignedYawDeg) {
        await this.finish('target_reached', true);
        return;
      }

      const clearanceStartYaw = this.signedYawDeg();
      const clearanceStartTravel = this.ctx.getDriveTravelDeg();
      await this.ctx.sendDriveSpeed(-UTURN_SPEED_MPS);
      if (!this.active) return;

      const { exit: cExit, travelDeg: cTravelDeg } = await this.monitorLeg(
        -1,
        clearanceStartTravel,
        this.reverseClearanceMeters,
      );
      if (cExit === 'aborted' || !this.active) return;

      await this.ctx.sendBrakeHold();
      if (!this.active) return;

      if (cExit === 'target') {
        await this.finish('target_reached', false);
        return;
      }

      const cYawGain = Math.abs(this.signedYawDeg() - clearanceStartYaw);
      const cMeters = this.ctx.driveDegToMeters(Math.abs(cTravelDeg));
      // A rear obstacle during initial clearance counts as stall 1, never aborting before turn leg 1.
      if (
        cExit === 'stall' &&
        cYawGain < UTURN_TRAPPED_MIN_YAW_DEG &&
        cMeters < UTURN_TRAPPED_MIN_METERS
      ) {
        trappedCount = 1;
      }
    }

    for (let leg = 1; leg <= UTURN_MAX_LEGS; leg += 1) {
      const forward = leg % 2 === 1;
      const driveSign = forward ? 1 : -1;
      this.legsUsed = leg;

      await this.ctx.sendSteer(forward ? this.yawSign : -this.yawSign);
      if (!this.active) return;
      if (!(await this.sleep(UTURN_STEER_SETTLE_MS))) return;

      if (this.signedYawDeg() >= this.targetSignedYawDeg) {
        await this.finish('target_reached', true);
        return;
      }

      const legStartYaw = this.signedYawDeg();
      const legStartTravel = this.ctx.getDriveTravelDeg();
      await this.ctx.sendDriveSpeed(driveSign * UTURN_SPEED_MPS);
      if (!this.active) return;

      const { exit, travelDeg } = await this.monitorLeg(driveSign, legStartTravel);
      if (exit === 'aborted' || !this.active) return;

      await this.ctx.sendBrakeHold();
      if (!this.active) return;

      if (exit === 'target') {
        await this.finish('target_reached', false);
        return;
      }

      const legYawGain = this.signedYawDeg() - legStartYaw;
      const legMeters = this.ctx.driveDegToMeters(Math.abs(travelDeg));
      if (
        exit === 'stall' &&
        legYawGain < UTURN_TRAPPED_MIN_YAW_DEG &&
        legMeters < UTURN_TRAPPED_MIN_METERS
      ) {
        trappedCount += 1;
      } else {
        trappedCount = 0;
      }
      if (trappedCount >= UTURN_TRAPPED_STALL_COUNT) {
        await this.finish('trapped', false);
        return;
      }
    }

    if (this.signedYawDeg() >= this.targetSignedYawDeg) {
      await this.finish('target_reached', false);
      return;
    }
    await this.finish('max_legs', false);
  }

  private async finish(reason: UTurnExitReason, needsBrake: boolean): Promise<void> {
    if (needsBrake) {
      await this.ctx.sendBrakeHold();
      if (!this.active) return;
    }
    await this.ctx.sendSteer(0);
    if (!this.active) return;
    this.signedYawDeg();
    this.active = false;
    this.settle(reason);
  }

  private sleep(ms: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.cancelWait = null;
        resolve(this.active);
      }, ms);
      this.cancelWait = () => {
        clearTimeout(timer);
        resolve(false);
      };
    });
  }

  private monitorLeg(
    driveSign: 1 | -1,
    initialTravel: number | null,
    maxLegMeters = UTURN_MAX_LEG_METERS,
  ): Promise<{ exit: LegExit; travelDeg: number }> {
    return new Promise((resolve) => {
      const driveStartAt = Date.now();
      const graceEndAt = driveStartAt + UTURN_STALL_GRACE_MS;
      let legStartTravel = initialTravel;
      let anchorTravel = initialTravel;
      let lastTravel = initialTravel;
      let lastProgressAt = driveStartAt;
      let done = false;

      const travelled = () =>
        legStartTravel !== null && lastTravel !== null ? lastTravel - legStartTravel : 0;

      const cleanup = () => {
        clearInterval(ticker);
        unsubDrive();
        unsubImu();
        this.cancelWait = null;
      };

      const end = (exit: LegExit) => {
        if (done) return;
        done = true;
        cleanup();
        resolve({ exit, travelDeg: travelled() });
      };

      const evaluate = () => {
        if (done) return;
        if (!this.active) {
          end('aborted');
          return;
        }
        const now = Date.now();
        if (this.signedYawDeg() >= this.targetSignedYawDeg) {
          end('target');
          return;
        }

        const travel = this.ctx.getDriveTravelDeg();
        if (travel !== null && Number.isFinite(travel)) {
          if (legStartTravel === null || anchorTravel === null) {
            legStartTravel = travel;
            anchorTravel = travel;
          }
          lastTravel = travel;
          // Signed progress along the leg's drive direction; rollback and chatter never count.
          if ((travel - anchorTravel) * driveSign >= UTURN_STALL_MIN_PROGRESS_DEG) {
            anchorTravel = travel;
            lastProgressAt = now;
          }
          const legSignedDeg = Math.max(0, (travel - legStartTravel) * driveSign);
          if (this.ctx.driveDegToMeters(legSignedDeg) >= maxLegMeters) {
            end('distance');
            return;
          }
        }

        if (now >= graceEndAt && now - Math.max(lastProgressAt, graceEndAt) >= UTURN_STALL_WINDOW_MS) {
          end('stall');
          return;
        }
        if (now - driveStartAt >= UTURN_LEG_TIMEOUT_MS) {
          end('timeout');
        }
      };

      const ticker = setInterval(evaluate, UTURN_TICK_MS);
      const unsubDrive = this.ctx.subscribeDriveTelemetry(evaluate);
      const unsubImu = this.ctx.subscribeImu(evaluate);
      this.cancelWait = () => end('aborted');
    });
  }
}
