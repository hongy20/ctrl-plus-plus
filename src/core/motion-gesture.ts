import {
  BRAKE_FULL_STOP_DURATION_MS,
  MOTION_BRAKE_MIN_HOLD_PCT,
  MOTION_BRAKE_STEP_PCT,
  MOTION_FLOOR_MAX_PX_PER_SEC,
  MOTION_FLOOR_MAX_YAW_DEG_PER_SEC,
  MOTION_FLOOR_TILE_PX,
  MOTION_MAX_DT_SEC,
  MOTION_STEER_DEADZONE_DEG,
  MOTION_STEER_MAX_DEG,
  MOTION_WHEEL_TREAD_MAX_PX_PER_SEC,
  MOTION_WHEEL_TREAD_PITCH_PX,
} from './constants.ts';

export const DRIVE_GEARS = ['5', '4', '3', '2', '1', 'R'] as const;

export type DriveGear = (typeof DRIVE_GEARS)[number];

export const DRIVE_GEAR_META = {
  '5': { label: '5th', shortLabel: '5th', speedPct: 100 },
  '4': { label: '4th', shortLabel: '4th', speedPct: 80 },
  '3': { label: '3rd', shortLabel: '3rd', speedPct: 60 },
  '2': { label: '2nd', shortLabel: '2nd', speedPct: 40 },
  '1': { label: '1st', shortLabel: '1st', speedPct: 20 },
  R: { label: 'Reverse', shortLabel: 'R', speedPct: -50 },
} as const satisfies Record<DriveGear, { label: string; shortLabel: string; speedPct: number }>;

export const BRAKE_PEDAL_VARIANTS = ['metal', 'rubber'] as const;

export type BrakePedalVariant = (typeof BRAKE_PEDAL_VARIANTS)[number];

export const GEAR_BOX_VARIANTS = ['tbar', 'hgate'] as const;

export type GearBoxVariant = (typeof GEAR_BOX_VARIANTS)[number];

export const MOTION_LOCK_STATUSES = ['inactive', 'locked', 'unlocked-fallback'] as const;

export type MotionOrientationLockStatus = (typeof MOTION_LOCK_STATUSES)[number];

export const MOTION_SENSOR_STATUSES = [
  'inactive',
  'active',
  'permission-denied',
  'unsupported',
] as const;

export type MotionSensorStatus = (typeof MOTION_SENSOR_STATUSES)[number];

export interface RollSample {
  /** Positive when tilted right (right turn); negative when tilted left. */
  rollRightDeg: number;
  /** True when the phone is flipped screen-down past vertical. */
  isInverted: boolean;
}

export interface SteeringOutput {
  steerNorm: number;
  steerPct: number;
  isCentered: boolean;
}

export interface MotionBrakeRamp {
  startSpeedPct: number;
  targetSpeedPct: number;
  elapsedMs: number;
  durationMs: number;
}

export interface MotionDriveState {
  activeGear: DriveGear | null;
  speedPct: number;
  targetSpeedPct: number;
  brakeRamp: MotionBrakeRamp | null;
  steerPct: number;
  isCentered: boolean;
  isInverted: boolean;
  /** Periodic 2D world-frame floor coordinates in [0, MOTION_FLOOR_TILE_PX). */
  floorX: number;
  floorY: number;
  /** Vehicle heading angle in degrees [0, 360); rotates floor opposite during turns. */
  floorHeadingDeg: number;
  /** Repeating tire tread phase in [0, MOTION_WHEEL_TREAD_PITCH_PX). */
  wheelTreadOffsetPx: number;
}

export const INITIAL_MOTION_DRIVE_STATE: MotionDriveState = {
  activeGear: null,
  speedPct: 0,
  targetSpeedPct: 0,
  brakeRamp: null,
  steerPct: 0,
  isCentered: true,
  isInverted: false,
  floorX: 0,
  floorY: 0,
  floorHeadingDeg: 0,
  wheelTreadOffsetPx: 0,
};

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const INVERTED_Z_THRESHOLD = -0.15;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function wrapModulo(value: number, period: number): number {
  return ((value % period) + period) % period;
}

/**
 * Extracts horizon-referenced sideways roll from W3C DeviceOrientationEvent (beta, gamma).
 * Returns null when angles are non-finite.
 */
export function extractRollFromOrientation(
  betaDeg: number,
  gammaDeg: number,
): RollSample | null {
  if (!Number.isFinite(betaDeg) || !Number.isFinite(gammaDeg)) {
    return null;
  }
  const beta = betaDeg * DEG_TO_RAD;
  const gamma = gammaDeg * DEG_TO_RAD;
  const cosB = Math.cos(beta);
  const ux = -cosB * Math.sin(gamma);
  const uz = cosB * Math.cos(gamma);

  return {
    rollRightDeg: -Math.asin(clamp(ux, -1, 1)) * RAD_TO_DEG || 0,
    isInverted: uz < INVERTED_Z_THRESHOLD,
  };
}

/**
 * Maps sideways roll into eased steering output.
 * Inside ±deadzoneDeg holds centered 0%; beyond deadzone applies quadratic ease-out
 * (1 - (1 - t)^2) so reaching high/max steering feels faster and more effortless.
 */
export function computeEasedSteering(
  rollRightDeg: number,
  deadzoneDeg = MOTION_STEER_DEADZONE_DEG,
  maxDeg = MOTION_STEER_MAX_DEG,
): SteeringOutput {
  const dz = Math.max(0, deadzoneDeg);
  const absRoll = Math.abs(rollRightDeg);
  if (absRoll <= dz) {
    return { steerNorm: 0, steerPct: 0, isCentered: true };
  }
  const span = Math.max(1, maxDeg - dz);
  const t = clamp((absRoll - dz) / span, 0, 1);
  const eased = 1 - (1 - t) * (1 - t);
  const steerNorm = Math.sign(rollRightDeg) * eased;
  const steerPct = Math.round(steerNorm * 100) || 0;
  return {
    steerNorm,
    steerPct,
    isCentered: steerPct === 0,
  };
}

/**
 * Engages a speed-holding gear, canceling any active brake ramp.
 * Re-selecting an active gear attenuated by braking restores its full target speed.
 */
export function selectDriveGear(state: MotionDriveState, gear: DriveGear): MotionDriveState {
  const speedPct = DRIVE_GEAR_META[gear].speedPct;
  return {
    ...state,
    activeGear: gear,
    speedPct,
    targetSpeedPct: speedPct,
    brakeRamp: null,
  };
}

/**
 * Resolves the gear matching a stepped target speed percentage.
 * Forward gears downshift across 20% bands; reverse stays 'R' above the stop threshold.
 */
export function resolveGearForSpeedPct(targetSpeedPct: number): DriveGear | null {
  if (Math.abs(targetSpeedPct) < MOTION_BRAKE_MIN_HOLD_PCT) {
    return null;
  }
  if (targetSpeedPct < 0) {
    return 'R';
  }
  if (targetSpeedPct > 80) return '5';
  if (targetSpeedPct > 60) return '4';
  if (targetSpeedPct > 40) return '3';
  if (targetSpeedPct > 20) return '2';
  return '1';
}

/**
 * Applies a short-tap progressive brake step (20% of full speed toward 0%).
 * Downshifts forward gears to match the stepped target speed and clears active gear below the stop threshold.
 */
export function triggerBrakeStep(state: MotionDriveState): MotionDriveState {
  const currentTarget = state.targetSpeedPct;
  if (currentTarget === 0 && state.speedPct === 0) {
    return {
      ...state,
      activeGear: null,
      brakeRamp: null,
    };
  }

  const refSpeed = currentTarget !== 0 ? currentTarget : state.speedPct;
  const direction = Math.sign(refSpeed);
  const nextMag = Math.max(0, Math.abs(refSpeed) - MOTION_BRAKE_STEP_PCT);
  const stopsFully = nextMag < MOTION_BRAKE_MIN_HOLD_PCT;
  const nextTarget = stopsFully ? 0 : direction * nextMag;

  return {
    ...state,
    activeGear: resolveGearForSpeedPct(nextTarget),
    targetSpeedPct: nextTarget,
    brakeRamp: {
      startSpeedPct: state.speedPct,
      targetSpeedPct: nextTarget,
      elapsedMs: 0,
      durationMs: BRAKE_FULL_STOP_DURATION_MS,
    },
  };
}

/**
 * Engages a smooth progressive full stop and clears active gear immediately.
 */
export function triggerBrakeFullStop(state: MotionDriveState): MotionDriveState {
  if (state.speedPct === 0) {
    return {
      ...state,
      activeGear: null,
      targetSpeedPct: 0,
      brakeRamp: null,
    };
  }

  return {
    ...state,
    activeGear: null,
    targetSpeedPct: 0,
    brakeRamp: {
      startSpeedPct: state.speedPct,
      targetSpeedPct: 0,
      elapsedMs: 0,
      durationMs: BRAKE_FULL_STOP_DURATION_MS,
    },
  };
}

/**
 * Advances eased tilt steering, active cubic ease-out brake ramps,
 * 2D world-frame rotating floor coordinates, and 4-wheel tire tread offset.
 */
export function stepMotionDrive(
  state: MotionDriveState,
  rollSample: RollSample | null,
  dtSec: number,
): MotionDriveState {
  const dt = clamp(dtSec, 0, MOTION_MAX_DT_SEC);

  let steerPct = state.steerPct;
  let isCentered = state.isCentered;
  let isInverted = state.isInverted;

  if (rollSample !== null) {
    if (rollSample.isInverted) {
      steerPct = 0;
      isCentered = true;
      isInverted = true;
    } else {
      const steer = computeEasedSteering(rollSample.rollRightDeg);
      steerPct = steer.steerPct;
      isCentered = steer.isCentered;
      isInverted = false;
    }
  }

  let speedPct = state.speedPct;
  let activeGear = state.activeGear;
  let brakeRamp = state.brakeRamp;

  if (brakeRamp !== null) {
    const elapsedMs = brakeRamp.elapsedMs + dt * 1000;
    const u = Math.min(1, elapsedMs / Math.max(1, brakeRamp.durationMs));
    if (u >= 1) {
      speedPct = brakeRamp.targetSpeedPct;
      brakeRamp = null;
      if (speedPct === 0) {
        activeGear = null;
      }
    } else {
      const remaining = 1 - u;
      speedPct =
        brakeRamp.targetSpeedPct +
        (brakeRamp.startSpeedPct - brakeRamp.targetSpeedPct) * remaining ** 3;
      brakeRamp = { ...brakeRamp, elapsedMs };
    }
  }

  const speedRatio = speedPct / 100;
  const steerRatio = steerPct / 100;
  const yawDeltaDeg = speedRatio * steerRatio * MOTION_FLOOR_MAX_YAW_DEG_PER_SEC * dt;
  const midHeadingRad = (state.floorHeadingDeg + 0.5 * yawDeltaDeg) * DEG_TO_RAD;
  const travelPx = speedRatio * MOTION_FLOOR_MAX_PX_PER_SEC * dt;

  const floorX = wrapModulo(state.floorX + travelPx * Math.sin(midHeadingRad), MOTION_FLOOR_TILE_PX);
  const floorY = wrapModulo(state.floorY - travelPx * Math.cos(midHeadingRad), MOTION_FLOOR_TILE_PX);
  const floorHeadingDeg = wrapModulo(state.floorHeadingDeg + yawDeltaDeg, 360);
  const wheelTreadOffsetPx = wrapModulo(
    state.wheelTreadOffsetPx + speedRatio * MOTION_WHEEL_TREAD_MAX_PX_PER_SEC * dt,
    MOTION_WHEEL_TREAD_PITCH_PX,
  );

  return {
    activeGear,
    speedPct,
    targetSpeedPct: state.targetSpeedPct,
    brakeRamp,
    steerPct,
    isCentered,
    isInverted,
    floorX,
    floorY,
    floorHeadingDeg,
    wheelTreadOffsetPx,
  };
}

/**
 * Resets simulated speed, active gear, brake ramp, and steering while preserving floor and tread pose.
 */
export function resetMotionDrive(state: MotionDriveState): MotionDriveState {
  return {
    ...INITIAL_MOTION_DRIVE_STATE,
    floorX: state.floorX,
    floorY: state.floorY,
    floorHeadingDeg: state.floorHeadingDeg,
    wheelTreadOffsetPx: state.wheelTreadOffsetPx,
  };
}
