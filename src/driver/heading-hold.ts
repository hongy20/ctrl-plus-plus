import {
  HEADING_HOLD_DEADBAND_DEG,
  HEADING_HOLD_DERIVATIVE_TAU_SEC,
  HEADING_HOLD_IMU_STALE_MS,
  HEADING_HOLD_KD,
  HEADING_HOLD_KI,
  HEADING_HOLD_KP,
  HEADING_HOLD_MAX_CORRECTION_NORM,
  HEADING_HOLD_MIN_SPEED_MPS,
  HEADING_HOLD_SETTLE_MS,
  HEADING_HOLD_SETTLED_RATE_DEG_S,
} from '../core/constants.ts';
import type { HeadingHoldStatus } from '../core/contracts.ts';

export type HeadingHoldUpdateResult =
  | { correctionNorm: number; lockedNow?: boolean }
  | { stale: true }
  | { diverging: true };

const DIVERGE_ERROR_THRESHOLD_DEG =
  (3 * HEADING_HOLD_MAX_CORRECTION_NORM) / HEADING_HOLD_KP;
const MAX_SINGLE_STEP_WINDOW_SEC = 0.5;

function clampCorrection(norm: number): number {
  const clamped = Math.max(
    -HEADING_HOLD_MAX_CORRECTION_NORM,
    Math.min(HEADING_HOLD_MAX_CORRECTION_NORM, norm),
  );
  return Object.is(clamped, -0) ? 0 : clamped;
}

/** Pure side-effect-free PID heading-hold controller closed on continuous Hub IMU yaw. */
export class HeadingHoldController {
  private engaged = false;
  private directionSign: 1 | -1 = 1;
  private engagedAtMs = 0;
  private referenceHeadingDeg: number | null = null;
  private integralDegSec = 0;
  private lastUpdateMs: number | null = null;
  private lastErrorDeg = 0;
  private lastChangedErrorDeg = 0;
  private lastHeadingChangeMs = 0;
  private outsideDeadband = false;
  private filteredErrorRateDegSec = 0;
  private lastCorrectionNorm = 0;

  engage(now: number, directionSign: 1 | -1, immediateHeadingDeg?: number): void {
    this.engaged = true;
    this.directionSign = directionSign;
    this.engagedAtMs = now;
    this.integralDegSec = 0;
    this.lastErrorDeg = 0;
    this.lastChangedErrorDeg = 0;
    this.lastHeadingChangeMs = now;
    this.outsideDeadband = false;
    this.filteredErrorRateDegSec = 0;
    this.lastCorrectionNorm = 0;

    if (immediateHeadingDeg !== undefined && Number.isFinite(immediateHeadingDeg)) {
      this.referenceHeadingDeg = Object.is(immediateHeadingDeg, -0) ? 0 : immediateHeadingDeg;
      this.lastUpdateMs = now;
    } else {
      this.referenceHeadingDeg = null;
      this.lastUpdateMs = null;
    }
  }

  update(
    now: number,
    headingDeg: number | null,
    imuUpdatedAt: number | null,
    liveSpeedMps: number,
  ): HeadingHoldUpdateResult | null {
    if (!this.engaged) {
      return null;
    }

    if (
      headingDeg === null ||
      !Number.isFinite(headingDeg) ||
      imuUpdatedAt === null ||
      !Number.isFinite(imuUpdatedAt) ||
      now - imuUpdatedAt > HEADING_HOLD_IMU_STALE_MS
    ) {
      return { stale: true };
    }

    if (this.referenceHeadingDeg === null) {
      if (now - this.engagedAtMs < HEADING_HOLD_SETTLE_MS) {
        return null;
      }
      this.referenceHeadingDeg = Object.is(headingDeg, -0) ? 0 : headingDeg;
      this.lastUpdateMs = now;
      this.lastErrorDeg = 0;
      this.lastChangedErrorDeg = 0;
      this.lastHeadingChangeMs = now;
      this.outsideDeadband = false;
      this.filteredErrorRateDegSec = 0;
      this.lastCorrectionNorm = 0;
      return { correctionNorm: 0, lockedNow: true };
    }

    const dtSec = this.lastUpdateMs !== null ? Math.max(0, (now - this.lastUpdateMs) / 1000) : 0;
    this.lastUpdateMs = now;

    const rawError = this.referenceHeadingDeg - headingDeg;
    const errorDeg = Object.is(rawError, -0) ? 0 : rawError;
    const absError = Math.abs(errorDeg);

    if (absError > HEADING_HOLD_DEADBAND_DEG) {
      this.outsideDeadband = true;
    }

    if (errorDeg !== this.lastChangedErrorDeg) {
      const deltaErr = errorDeg - this.lastChangedErrorDeg;
      const sinceChangeSec = Math.max(0, (now - this.lastHeadingChangeMs) / 1000);
      const effectiveDtSec =
        Math.abs(deltaErr) > 1 && dtSec > 0
          ? dtSec
          : Math.min(sinceChangeSec, Math.max(dtSec, MAX_SINGLE_STEP_WINDOW_SEC));
      if (effectiveDtSec > 0 && (absError > HEADING_HOLD_DEADBAND_DEG || this.outsideDeadband)) {
        const instRate = deltaErr / effectiveDtSec;
        const alpha = effectiveDtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + effectiveDtSec);
        this.filteredErrorRateDegSec += alpha * (instRate - this.filteredErrorRateDegSec);
      }
      this.lastChangedErrorDeg = errorDeg;
      this.lastHeadingChangeMs = now;
    } else if (dtSec > 0) {
      const quietSec = Math.max(0, (now - this.lastHeadingChangeMs) / 1000);
      if (!this.outsideDeadband && absError <= HEADING_HOLD_DEADBAND_DEG) {
        const alpha = dtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + dtSec);
        this.filteredErrorRateDegSec += alpha * (0 - this.filteredErrorRateDegSec);
      } else if (quietSec > 0) {
        const bound = 1 / quietSec;
        if (Math.abs(this.filteredErrorRateDegSec) > bound) {
          const clampedTarget = Math.sign(this.filteredErrorRateDegSec) * bound;
          const alpha = dtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + dtSec);
          this.filteredErrorRateDegSec += alpha * (clampedTarget - this.filteredErrorRateDegSec);
        }
      }
    }

    if (
      absError <= HEADING_HOLD_DEADBAND_DEG &&
      Math.abs(this.filteredErrorRateDegSec) < HEADING_HOLD_SETTLED_RATE_DEG_S
    ) {
      this.outsideDeadband = false;
    }

    const pTerm = absError > HEADING_HOLD_DEADBAND_DEG ? HEADING_HOLD_KP * errorDeg : 0;
    const dTerm =
      Math.abs(liveSpeedMps) >= HEADING_HOLD_MIN_SPEED_MPS &&
      (absError > HEADING_HOLD_DEADBAND_DEG || this.outsideDeadband)
        ? HEADING_HOLD_KD * this.filteredErrorRateDegSec
        : 0;

    if (
      absError > HEADING_HOLD_DEADBAND_DEG &&
      Math.abs(liveSpeedMps) >= HEADING_HOLD_MIN_SPEED_MPS &&
      dtSec > 0
    ) {
      const preOut = pTerm + HEADING_HOLD_KI * this.integralDegSec + dTerm;
      const saturatingPos = preOut >= HEADING_HOLD_MAX_CORRECTION_NORM && errorDeg > 0;
      const saturatingNeg = preOut <= -HEADING_HOLD_MAX_CORRECTION_NORM && errorDeg < 0;
      if (!saturatingPos && !saturatingNeg) {
        const maxIntegral = HEADING_HOLD_MAX_CORRECTION_NORM / HEADING_HOLD_KI;
        this.integralDegSec = Math.max(
          -maxIntegral,
          Math.min(maxIntegral, this.integralDegSec + errorDeg * dtSec),
        );
      }
    }

    const correctionNorm = clampCorrection(
      this.directionSign * (pTerm + HEADING_HOLD_KI * this.integralDegSec + dTerm),
    );

    const saturated = Math.abs(correctionNorm) >= HEADING_HOLD_MAX_CORRECTION_NORM - 1e-9;
    if (
      saturated &&
      absError > DIVERGE_ERROR_THRESHOLD_DEG &&
      absError > Math.abs(this.lastErrorDeg)
    ) {
      return { diverging: true };
    }

    this.lastErrorDeg = errorDeg;
    this.lastCorrectionNorm = correctionNorm;
    return { correctionNorm };
  }

  isEngaged(): boolean {
    return this.engaged;
  }

  hasReference(): boolean {
    return this.engaged && this.referenceHeadingDeg !== null;
  }

  getDirectionSign(): 1 | -1 {
    return this.directionSign;
  }

  getStatus(): HeadingHoldStatus | null {
    if (!this.engaged || this.referenceHeadingDeg === null) {
      return null;
    }
    return {
      active: true,
      referenceHeadingDeg: this.referenceHeadingDeg,
      errorDeg: this.lastErrorDeg,
      correctionNorm: this.lastCorrectionNorm,
    };
  }

  reset(): void {
    this.engaged = false;
    this.directionSign = 1;
    this.engagedAtMs = 0;
    this.referenceHeadingDeg = null;
    this.integralDegSec = 0;
    this.lastUpdateMs = null;
    this.lastErrorDeg = 0;
    this.lastChangedErrorDeg = 0;
    this.lastHeadingChangeMs = 0;
    this.outsideDeadband = false;
    this.filteredErrorRateDegSec = 0;
    this.lastCorrectionNorm = 0;
  }
}
