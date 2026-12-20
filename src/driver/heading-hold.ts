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
} from '../core/constants.ts';
import type { HeadingHoldStatus } from '../core/contracts.ts';

export type HeadingHoldUpdateResult =
  | { correctionNorm: number; lockedNow?: boolean }
  | { stale: true }
  | { diverging: true };

const DIVERGE_ERROR_THRESHOLD_DEG =
  (3 * HEADING_HOLD_MAX_CORRECTION_NORM) / HEADING_HOLD_KP;

function clampCorrection(norm: number): number {
  const clamped = Math.max(
    -HEADING_HOLD_MAX_CORRECTION_NORM,
    Math.min(HEADING_HOLD_MAX_CORRECTION_NORM, norm),
  );
  return Object.is(clamped, -0) ? 0 : clamped;
}

/** Pure side-effect-free PI heading-hold controller closed on continuous Hub IMU yaw. */
export class HeadingHoldController {
  private engaged = false;
  private directionSign: 1 | -1 = 1;
  private engagedAtMs = 0;
  private referenceHeadingDeg: number | null = null;
  private integralDegSec = 0;
  private lastUpdateMs: number | null = null;
  private lastErrorDeg = 0;
  private filteredErrorRateDegSec = 0;
  private lastCorrectionNorm = 0;

  engage(now: number, directionSign: 1 | -1, immediateHeadingDeg?: number): void {
    this.engaged = true;
    this.directionSign = directionSign;
    this.engagedAtMs = now;
    this.integralDegSec = 0;
    this.lastErrorDeg = 0;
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
      this.filteredErrorRateDegSec = 0;
      this.lastCorrectionNorm = 0;
      return { correctionNorm: 0, lockedNow: true };
    }

    const dtSec = this.lastUpdateMs !== null ? Math.max(0, (now - this.lastUpdateMs) / 1000) : 0;
    this.lastUpdateMs = now;

    const prevErrorDeg = this.lastErrorDeg;
    const rawError = this.referenceHeadingDeg - headingDeg;
    const errorDeg = Object.is(rawError, -0) ? 0 : rawError;
    const absError = Math.abs(errorDeg);

    if (dtSec > 0) {
      const rawRate = (errorDeg - prevErrorDeg) / dtSec;
      const alpha = dtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + dtSec);
      this.filteredErrorRateDegSec += alpha * (rawRate - this.filteredErrorRateDegSec);
    }

    const pTerm = absError > HEADING_HOLD_DEADBAND_DEG ? HEADING_HOLD_KP * errorDeg : 0;
    const insideDeadbandSteady =
      absError <= HEADING_HOLD_DEADBAND_DEG && Math.abs(prevErrorDeg) <= HEADING_HOLD_DEADBAND_DEG;
    const dTerm =
      Math.abs(liveSpeedMps) >= HEADING_HOLD_MIN_SPEED_MPS && !insideDeadbandSteady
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
    this.filteredErrorRateDegSec = 0;
    this.lastCorrectionNorm = 0;
  }
}
