import {
  DRIVE_IMPACT_CONFIRM_MS,
  DRIVE_IMPACT_LOSS_RATIO,
  DRIVE_IMPACT_MIN_LOSS_MPS,
  DRIVE_IMPACT_RECOVERY_RATIO,
  DRIVE_IMPACT_UNRECOVERED_MIN_MPS,
  DRIVE_IMPACT_WINDOW_MS,
  DRIVE_LAUNCH_DV_RATIO,
  DRIVE_LAUNCH_MIN_DV_MPS,
  DRIVE_LAUNCH_SLIP_MAX_MS,
  DRIVE_LAUNCH_SLIP_SPEED_MPS,
  DRIVE_LAUNCH_SLIP_WINDOW_MS,
  DRIVE_SLIP_MIN_SPEED_MPS,
  DRIVE_STALL_ACTIVE_SPEED_MPS,
  DRIVE_STALL_GRACE_MS,
  DRIVE_STALL_SPEED_MPS,
  DRIVE_STALL_WINDOW_MS,
  DRIVE_TURN_MIN_EXPECTED_YAW_DEG,
  DRIVE_TURN_PROGRESS_RATIO,
  DRIVE_TURN_RESET_EXPECTED_YAW_DEG,
  DRIVE_TURN_SLIP_MIN_STEER_NORM,
  DRIVE_TURN_SLIP_WINDOW_MS,
  DRIVE_TURN_YAW_GAIN_DEG_PER_M,
  STANDARD_GRAVITY_MPS2,
} from '../core/constants.ts';
import type { DriverState, ImuAxis, MotorPolarity } from '../core/contracts.ts';
import { IDLE_ZERO_TIMEOUT_MS } from './telemetry.ts';

const LAUNCH_PIVOT_EXEMPT_DEG = 5;
const STANDSTILL_LAUNCH_SPEED_MPS = 0.05;
const BIAS_MAX_RAW_MPS2 = 0.65;
const BIAS_MAX_RAW_STEP_MPS2 = 0.25;
const BIAS_MAX_ENC_ACCEL_MPS2 = 0.15;
const BIAS_EMA_ALPHA = 0.15;
const IMPACT_CMD_SPEED_MARGIN_MPS = 0.05;

export const DRIVE_STALL_REASONS = [
  'encoder_lock',
  'turn_slip',
  'launch_slip',
  'impact_slip',
] as const;

export type DriveStallReason = (typeof DRIVE_STALL_REASONS)[number];

export interface DriveStallSample {
  state: DriverState;
  commandedSpeedMps: number;
  measuredSpeedMps: number;
  frameAtMs: number;
  actualSteerNorm?: number | null;
  headingDeg?: number | null;
  headingUpdatedAtMs?: number | null;
  orientationRawAxes?: readonly [number, number, number] | null;
  accelMps2Tuple?: readonly [number, number, number] | null;
  accelUpdatedAtMs?: number | null;
  imuForwardAxis?: ImuAxis;
  imuForwardPolarity?: MotorPolarity;
  imuPitchAxis?: ImuAxis;
  imuPitchPolarity?: MotorPolarity;
}

export interface DriveStallMonitorOptions {
  stallSpeedMps?: number;
  stallWindowMs?: number;
  graceMs?: number;
  activeSpeedMps?: number;
  maxFrameGapMs?: number;
}

/** Tracks consecutive fresh drive telemetry and optional IMU frames to detect a blocked drive motor. */
export class DriveStallMonitor {
  private readonly stallSpeedMps: number;
  private readonly stallWindowMs: number;
  private readonly graceMs: number;
  private readonly activeSpeedMps: number;
  private readonly maxFrameGapMs: number;

  private graceUntilMs = 0;
  private stallWindowStartMs: number | null = null;
  private lastFrameAtMs: number | null = null;
  private lastCommandedSign: -1 | 0 | 1 = 0;
  private lastCommandedSpeedMps = 0;
  private lastMeasuredSpeedMps = 0;

  private turnWindowStartMs: number | null = null;
  private turnWindowStartHeadingDeg: number | null = null;
  private turnExpectedYawSign: -1 | 1 | null = null;
  private turnExpectedYawDeg = 0;

  private biasMps2 = 0;
  private biasInitialized = false;
  private prevRawUnbiasedMps2: number | null = null;

  private launchPending = false;
  private launchCommandStartMs = 0;
  private launchWindowStartMs: number | null = null;
  private launchDvImuMps = 0;
  private launchStartHeadingDeg: number | null = null;

  private impactBuffer: Array<{ atMs: number; dvMps: number }> = [];
  private impactLatchedAtMs: number | null = null;
  private impactLossMps = 0;
  private cumDvSinceLatch = 0;
  private minCumDvSinceLatch = 0;

  constructor(options?: DriveStallMonitorOptions) {
    this.stallSpeedMps = options?.stallSpeedMps ?? DRIVE_STALL_SPEED_MPS;
    this.stallWindowMs = options?.stallWindowMs ?? DRIVE_STALL_WINDOW_MS;
    this.graceMs = options?.graceMs ?? DRIVE_STALL_GRACE_MS;
    this.activeSpeedMps = options?.activeSpeedMps ?? DRIVE_STALL_ACTIVE_SPEED_MPS;
    this.maxFrameGapMs = options?.maxFrameGapMs ?? IDLE_ZERO_TIMEOUT_MS;
  }

  onCommandedSpeed(commandedSpeedMps: number, now = Date.now()): void {
    const nextSign: -1 | 0 | 1 =
      commandedSpeedMps > 0 ? 1 : commandedSpeedMps < 0 ? -1 : 0;

    if (nextSign === 0) {
      if (this.lastFrameAtMs === null || now - this.lastFrameAtMs >= this.maxFrameGapMs) {
        this.lastMeasuredSpeedMps = 0;
      }
      this.lastCommandedSign = 0;
      this.lastCommandedSpeedMps = 0;
      this.graceUntilMs = 0;
      this.stallWindowStartMs = null;
      this.lastFrameAtMs = null;
      this.resetTurnState();
      this.resetLaunchState();
      this.resetImpactState();
      return;
    }

    const prevSign = this.lastCommandedSign;
    const prevSpeedAbs = Math.abs(this.lastCommandedSpeedMps);
    const nextSpeedAbs = Math.abs(commandedSpeedMps);
    const directionReversed = prevSign !== 0 && nextSign !== prevSign;
    const measuredSign =
      this.lastMeasuredSpeedMps > 0 ? 1 : this.lastMeasuredSpeedMps < 0 ? -1 : 0;

    if (prevSign === 0 || directionReversed) {
      this.graceUntilMs = now + this.graceMs;
      this.stallWindowStartMs = null;
      this.lastFrameAtMs = null;
      this.resetTurnState();
      this.resetImpactState();

      const fromStandstill =
        prevSign === 0 &&
        (measuredSign !== nextSign ||
          Math.abs(this.lastMeasuredSpeedMps) < STANDSTILL_LAUNCH_SPEED_MPS);
      if (fromStandstill || directionReversed) {
        this.launchPending = true;
        this.launchCommandStartMs = now;
        this.launchWindowStartMs = null;
        this.launchDvImuMps = 0;
        this.launchStartHeadingDeg = null;
      } else {
        this.resetLaunchState();
      }
    } else if (nextSpeedAbs < prevSpeedAbs - 1e-6) {
      this.resetImpactState();
    }

    this.lastCommandedSign = nextSign;
    this.lastCommandedSpeedMps = commandedSpeedMps;
  }

  expireStale(now: number): void {
    if (this.lastFrameAtMs !== null && now - this.lastFrameAtMs >= this.maxFrameGapMs) {
      this.stallWindowStartMs = null;
      this.prevRawUnbiasedMps2 = null;
      this.resetTurnState();
      this.resetImpactState();
    }
  }

  evaluate(sample: DriveStallSample): DriveStallReason | null {
    if (sample.state !== 'DRIVING' || sample.commandedSpeedMps === 0) {
      this.stallWindowStartMs = null;
      this.prevRawUnbiasedMps2 = null;
      this.resetTurnState();
      this.resetImpactState();
      return null;
    }

    if (this.lastFrameAtMs !== null && sample.frameAtMs <= this.lastFrameAtMs) {
      return null;
    }

    const prevFrameAtMs = this.lastFrameAtMs;
    const prevMeasuredSpeedMps = this.lastMeasuredSpeedMps;
    this.lastFrameAtMs = sample.frameAtMs;
    this.lastMeasuredSpeedMps = sample.measuredSpeedMps;

    const commandedSign: -1 | 1 = sample.commandedSpeedMps > 0 ? 1 : -1;
    const measuredSign: -1 | 0 | 1 =
      sample.measuredSpeedMps > 0 ? 1 : sample.measuredSpeedMps < 0 ? -1 : 0;

    const gapReset =
      prevFrameAtMs === null || sample.frameAtMs - prevFrameAtMs >= this.maxFrameGapMs;
    const dtSec = prevFrameAtMs !== null && !gapReset ? (sample.frameAtMs - prevFrameAtMs) / 1000 : 0;

    if (gapReset) {
      this.prevRawUnbiasedMps2 = null;
      this.resetImpactState();
    }

    if (sample.frameAtMs < this.graceUntilMs) {
      if (
        measuredSign === commandedSign &&
        Math.abs(sample.measuredSpeedMps) >= this.activeSpeedMps
      ) {
        this.graceUntilMs = sample.frameAtMs;
      } else {
        this.stallWindowStartMs = null;
        this.resetTurnState();
      }
    }

    const accelReason = this.evaluateLongitudinalSlip(
      sample,
      commandedSign,
      measuredSign,
      prevMeasuredSpeedMps,
      dtSec,
    );

    if (sample.frameAtMs < this.graceUntilMs) {
      return accelReason;
    }

    // Pillar 1: near-zero wheel speed lockup
    if (Math.abs(sample.measuredSpeedMps) < this.stallSpeedMps) {
      this.resetTurnState();
      if (this.stallWindowStartMs === null || gapReset) {
        this.stallWindowStartMs = sample.frameAtMs;
        return null;
      }
      return sample.frameAtMs - this.stallWindowStartMs >= this.stallWindowMs
        ? 'encoder_lock'
        : null;
    }
    this.stallWindowStartMs = null;

    // Pillar 2: turning / angled-wall rotational slip
    const turnReason = this.evaluateTurnSlip(sample, commandedSign, measuredSign, dtSec, gapReset);
    if (turnReason !== null) {
      return turnReason;
    }

    // Pillar 3: longitudinal accelerometer slip (pinned launch or head-on impact burnout)
    return accelReason;
  }

  private evaluateTurnSlip(
    sample: DriveStallSample,
    commandedSign: -1 | 1,
    measuredSign: -1 | 0 | 1,
    dtSec: number,
    gapReset: boolean,
  ): DriveStallReason | null {
    const steerNorm = sample.actualSteerNorm;
    const headingDeg = sample.headingDeg;
    const headingUpdatedAtMs = sample.headingUpdatedAtMs;
    const headingFresh =
      headingDeg !== undefined &&
      headingDeg !== null &&
      headingUpdatedAtMs !== undefined &&
      headingUpdatedAtMs !== null &&
      sample.frameAtMs - headingUpdatedAtMs < this.maxFrameGapMs;

    if (
      measuredSign !== commandedSign ||
      Math.abs(sample.measuredSpeedMps) < DRIVE_SLIP_MIN_SPEED_MPS ||
      steerNorm === undefined ||
      steerNorm === null ||
      Math.abs(steerNorm) < DRIVE_TURN_SLIP_MIN_STEER_NORM ||
      !headingFresh
    ) {
      this.resetTurnState();
      return null;
    }

    const expectedYawSign: -1 | 1 = measuredSign * (steerNorm >= 0 ? 1 : -1) >= 0 ? 1 : -1;
    if (
      this.turnWindowStartMs === null ||
      this.turnWindowStartHeadingDeg === null ||
      this.turnExpectedYawSign !== expectedYawSign ||
      gapReset
    ) {
      this.turnWindowStartMs = sample.frameAtMs;
      this.turnWindowStartHeadingDeg = headingDeg;
      this.turnExpectedYawSign = expectedYawSign;
      this.turnExpectedYawDeg = 0;
      return null;
    }

    this.turnExpectedYawDeg +=
      DRIVE_TURN_YAW_GAIN_DEG_PER_M *
      Math.abs(sample.measuredSpeedMps) *
      Math.abs(steerNorm) *
      dtSec;
    const actualYawDeg = (headingDeg - this.turnWindowStartHeadingDeg) * expectedYawSign;

    if (
      this.turnExpectedYawDeg >= DRIVE_TURN_RESET_EXPECTED_YAW_DEG &&
      actualYawDeg >= DRIVE_TURN_PROGRESS_RATIO * this.turnExpectedYawDeg
    ) {
      this.turnWindowStartMs = sample.frameAtMs;
      this.turnWindowStartHeadingDeg = headingDeg;
      this.turnExpectedYawDeg = 0;
      return null;
    }

    if (
      sample.frameAtMs - this.turnWindowStartMs >= DRIVE_TURN_SLIP_WINDOW_MS &&
      this.turnExpectedYawDeg >= DRIVE_TURN_MIN_EXPECTED_YAW_DEG &&
      actualYawDeg < DRIVE_TURN_PROGRESS_RATIO * this.turnExpectedYawDeg
    ) {
      return 'turn_slip';
    }
    return null;
  }

  private evaluateLongitudinalSlip(
    sample: DriveStallSample,
    commandedSign: -1 | 1,
    measuredSign: -1 | 0 | 1,
    prevMeasuredSpeedMps: number,
    dtSec: number,
  ): DriveStallReason | null {
    const accelTuple = sample.accelMps2Tuple;
    const accelUpdatedAtMs = sample.accelUpdatedAtMs;
    const orientAxes = sample.orientationRawAxes;
    const headingUpdatedAtMs = sample.headingUpdatedAtMs;
    const accelFresh =
      accelTuple !== undefined &&
      accelTuple !== null &&
      accelUpdatedAtMs !== undefined &&
      accelUpdatedAtMs !== null &&
      sample.frameAtMs - accelUpdatedAtMs < this.maxFrameGapMs;
    const orientFresh =
      orientAxes !== undefined &&
      orientAxes !== null &&
      headingUpdatedAtMs !== undefined &&
      headingUpdatedAtMs !== null &&
      sample.frameAtMs - headingUpdatedAtMs < this.maxFrameGapMs;

    if (!accelFresh || !orientFresh) {
      this.prevRawUnbiasedMps2 = null;
      this.launchWindowStartMs = null;
      this.resetImpactState();
      if (
        this.launchPending &&
        sample.frameAtMs - this.launchCommandStartMs >= DRIVE_LAUNCH_SLIP_MAX_MS
      ) {
        this.resetLaunchState();
      }
      return null;
    }

    const fwdAxis = sample.imuForwardAxis ?? 0;
    const fwdPolarity = sample.imuForwardPolarity ?? 1;
    const pitchAxis = sample.imuPitchAxis ?? 1;
    const pitchPolarity = sample.imuPitchPolarity ?? 1;

    const aFwdMps2 = accelTuple[fwdAxis] * fwdPolarity;
    const pitchRad = (orientAxes[pitchAxis] * pitchPolarity * Math.PI) / 180;
    const gFwdMps2 = -Math.sin(pitchRad) * STANDARD_GRAVITY_MPS2;
    const rawUnbiasedMps2 = aFwdMps2 - gFwdMps2;

    if (
      !this.biasInitialized &&
      Math.abs(sample.measuredSpeedMps) < this.stallSpeedMps &&
      Math.abs(rawUnbiasedMps2) < BIAS_MAX_RAW_MPS2
    ) {
      this.biasMps2 = rawUnbiasedMps2;
      this.biasInitialized = true;
    } else if (
      !this.launchPending &&
      this.impactLatchedAtMs === null &&
      dtSec > 0 &&
      Math.abs((sample.measuredSpeedMps - prevMeasuredSpeedMps) / dtSec) < BIAS_MAX_ENC_ACCEL_MPS2 &&
      this.prevRawUnbiasedMps2 !== null &&
      Math.abs(rawUnbiasedMps2 - this.prevRawUnbiasedMps2) < BIAS_MAX_RAW_STEP_MPS2 &&
      Math.abs(rawUnbiasedMps2) < BIAS_MAX_RAW_MPS2
    ) {
      this.biasMps2 = this.biasInitialized
        ? this.biasMps2 + BIAS_EMA_ALPHA * (rawUnbiasedMps2 - this.biasMps2)
        : rawUnbiasedMps2;
      this.biasInitialized = true;
    }
    this.prevRawUnbiasedMps2 = rawUnbiasedMps2;

    const aLinearMps2 = rawUnbiasedMps2 - this.biasMps2;
    const travelAccelMps2 = commandedSign * aLinearMps2;

    // 3a. Pinned launch slip
    if (this.launchPending) {
      if (sample.headingDeg !== undefined && sample.headingDeg !== null) {
        if (this.launchStartHeadingDeg === null) {
          this.launchStartHeadingDeg = sample.headingDeg;
        } else if (Math.abs(sample.headingDeg - this.launchStartHeadingDeg) >= LAUNCH_PIVOT_EXEMPT_DEG) {
          this.resetLaunchState();
        }
      }
    }

    if (this.launchPending) {
      if (
        dtSec > 0 &&
        (measuredSign === commandedSign || (measuredSign === 0 && travelAccelMps2 > 0))
      ) {
        this.launchDvImuMps += travelAccelMps2 * dtSec;
      }

      if (
        measuredSign === commandedSign &&
        Math.abs(sample.measuredSpeedMps) >= DRIVE_LAUNCH_SLIP_SPEED_MPS
      ) {
        const reqDv = Math.max(
          DRIVE_LAUNCH_MIN_DV_MPS,
          DRIVE_LAUNCH_DV_RATIO * Math.abs(sample.measuredSpeedMps),
        );
        if (this.launchDvImuMps >= reqDv) {
          this.resetLaunchState();
        } else {
          if (this.launchWindowStartMs === null) {
            this.launchWindowStartMs = sample.frameAtMs;
          } else if (sample.frameAtMs - this.launchWindowStartMs >= DRIVE_LAUNCH_SLIP_WINDOW_MS) {
            return 'launch_slip';
          }
        }
      } else {
        this.launchWindowStartMs = null;
      }

      if (
        this.launchPending &&
        sample.frameAtMs - this.launchCommandStartMs >= DRIVE_LAUNCH_SLIP_MAX_MS
      ) {
        this.resetLaunchState();
      }
    }

    // 3b. Head-on impact burnout
    if (measuredSign !== commandedSign) {
      this.resetImpactState();
      return null;
    }

    if (this.impactLatchedAtMs !== null) {
      if (Math.abs(sample.measuredSpeedMps) < DRIVE_SLIP_MIN_SPEED_MPS) {
        this.resetImpactState();
        return null;
      }
      if (dtSec > 0) {
        this.cumDvSinceLatch += travelAccelMps2 * dtSec;
        if (this.cumDvSinceLatch < this.minCumDvSinceLatch) {
          this.minCumDvSinceLatch = this.cumDvSinceLatch;
        }
      }
      const peakLossMps = this.impactLossMps - this.minCumDvSinceLatch;
      const recoveredMps = this.cumDvSinceLatch - this.minCumDvSinceLatch;
      if (recoveredMps >= DRIVE_IMPACT_RECOVERY_RATIO * peakLossMps) {
        this.resetImpactState();
        return null;
      }
      if (sample.frameAtMs - this.impactLatchedAtMs >= DRIVE_IMPACT_CONFIRM_MS) {
        if (peakLossMps - recoveredMps >= DRIVE_IMPACT_UNRECOVERED_MIN_MPS) {
          return 'impact_slip';
        }
        this.resetImpactState();
      }
      return null;
    }

    if (Math.abs(sample.measuredSpeedMps) >= DRIVE_LAUNCH_SLIP_SPEED_MPS && dtSec > 0) {
      this.impactBuffer.push({ atMs: sample.frameAtMs, dvMps: travelAccelMps2 * dtSec });
      while (
        this.impactBuffer.length > 0 &&
        sample.frameAtMs - this.impactBuffer[0].atMs > DRIVE_IMPACT_WINDOW_MS
      ) {
        this.impactBuffer.shift();
      }
      let dvImu350 = 0;
      for (const entry of this.impactBuffer) {
        dvImu350 += entry.dvMps;
      }
      const lossMps = -dvImu350;
      const lossThreshold = Math.max(
        DRIVE_IMPACT_MIN_LOSS_MPS,
        DRIVE_IMPACT_LOSS_RATIO * Math.abs(sample.measuredSpeedMps),
      );
      if (
        lossMps >= lossThreshold &&
        Math.abs(sample.commandedSpeedMps) >=
          Math.abs(sample.measuredSpeedMps) - IMPACT_CMD_SPEED_MARGIN_MPS
      ) {
        this.impactLatchedAtMs = sample.frameAtMs;
        this.impactLossMps = lossMps;
        this.cumDvSinceLatch = 0;
        this.minCumDvSinceLatch = 0;
        this.impactBuffer = [];
      }
    }

    return null;
  }

  private resetTurnState(): void {
    this.turnWindowStartMs = null;
    this.turnWindowStartHeadingDeg = null;
    this.turnExpectedYawSign = null;
    this.turnExpectedYawDeg = 0;
  }

  private resetLaunchState(): void {
    this.launchPending = false;
    this.launchCommandStartMs = 0;
    this.launchWindowStartMs = null;
    this.launchDvImuMps = 0;
    this.launchStartHeadingDeg = null;
  }

  private resetImpactState(): void {
    this.impactBuffer = [];
    this.impactLatchedAtMs = null;
    this.impactLossMps = 0;
    this.cumDvSinceLatch = 0;
    this.minCumDvSinceLatch = 0;
  }

  reset(): void {
    this.graceUntilMs = 0;
    this.stallWindowStartMs = null;
    this.lastFrameAtMs = null;
    this.lastCommandedSign = 0;
    this.lastCommandedSpeedMps = 0;
    this.lastMeasuredSpeedMps = 0;
    this.biasMps2 = 0;
    this.biasInitialized = false;
    this.prevRawUnbiasedMps2 = null;
    this.resetTurnState();
    this.resetLaunchState();
    this.resetImpactState();
  }
}
