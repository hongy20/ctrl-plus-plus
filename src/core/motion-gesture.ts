import {
  MOTION_ACCEL_RATE_PCT_PER_SEC,
  MOTION_BRAKE_RATE_PCT_PER_SEC,
  MOTION_MAX_DT_SEC,
  MOTION_PITCH_DEADZONE_DEG,
  MOTION_PITCH_MAX_DEG,
  MOTION_STEER_DEADZONE_DEG,
  MOTION_STEER_MAX_DEG,
} from './constants.ts';

export const MOTION_PITCH_ACTIONS = [
  'flat-idle',
  'flat-cruise',
  'accel-forward',
  'accel-reverse',
  'braking',
  'stop-latched',
  'inverted',
] as const;

export type MotionPitchAction = (typeof MOTION_PITCH_ACTIONS)[number];

export const MOTION_LOCK_STATUSES = ['inactive', 'locked', 'unlocked-fallback'] as const;

export type MotionOrientationLockStatus = (typeof MOTION_LOCK_STATUSES)[number];

export const MOTION_SENSOR_STATUSES = [
  'inactive',
  'active',
  'permission-denied',
  'unsupported',
] as const;

export type MotionSensorStatus = (typeof MOTION_SENSOR_STATUSES)[number];

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MotionBaseline {
  u0: Vec3;
  betaDeg: number;
  gammaDeg: number;
}

export interface MotionRelativeAngles {
  /** Positive when top edge points downward (forward intention); negative when pointing upward (reverse). */
  relPitchDownDeg: number;
  /** Positive when tilted right (right steering); negative when tilted left. */
  relRollRightDeg: number;
  /** True when device or baseline-relative surface normal points downward (face-down). */
  isInverted: boolean;
}

export interface MotionGestureConfig {
  steerDeadzoneDeg: number;
  steerMaxDeg: number;
  pitchDeadzoneDeg: number;
  pitchMaxDeg: number;
  accelRatePctPerSec: number;
  brakeRatePctPerSec: number;
}

export interface MotionGestureState {
  /** Simulated speed in [-100, +100]. Positive = forward, negative = reverse. */
  speedPct: number;
  /** Simulated steering in [-100, +100]. Positive = right, negative = left. */
  steerPct: number;
  /** True after opposing deceleration reaches 0%; blocks further ramping until pitch returns flat. */
  stopLatched: boolean;
  pitchAction: MotionPitchAction;
}

export interface BullseyeOffsets {
  /** Horizontal offset normalized by steerMaxDeg, clamped to [-1.15, 1.15]. Positive = right. */
  x: number;
  /** Vertical offset normalized by pitchMaxDeg, clamped to [-1.15, 1.15]. Negative = up (FWD). */
  y: number;
}

export const DEFAULT_MOTION_GESTURE_CONFIG: MotionGestureConfig = {
  steerDeadzoneDeg: MOTION_STEER_DEADZONE_DEG,
  steerMaxDeg: MOTION_STEER_MAX_DEG,
  pitchDeadzoneDeg: MOTION_PITCH_DEADZONE_DEG,
  pitchMaxDeg: MOTION_PITCH_MAX_DEG,
  accelRatePctPerSec: MOTION_ACCEL_RATE_PCT_PER_SEC,
  brakeRatePctPerSec: MOTION_BRAKE_RATE_PCT_PER_SEC,
};

export const INITIAL_MOTION_GESTURE_STATE: MotionGestureState = {
  speedPct: 0,
  steerPct: 0,
  stopLatched: false,
  pitchAction: 'flat-idle',
};

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const BULLSEYE_MAX_OFFSET = 1.15;
const SCREEN_UP_EPSILON = 1e-6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts W3C DeviceOrientationEvent (beta, gamma) into the device-frame
 * unit "up" vector (earth +Z expressed in device coordinates), independent of alpha.
 */
export function orientationToUpVector(betaDeg: number, gammaDeg: number): Vec3 {
  const beta = betaDeg * DEG_TO_RAD;
  const gamma = gammaDeg * DEG_TO_RAD;
  const cosB = Math.cos(beta);
  return {
    x: -cosB * Math.sin(gamma),
    y: Math.sin(beta),
    z: cosB * Math.cos(gamma),
  };
}

/**
 * Captures the current resting phone posture as a flat baseline when valid and screen-up.
 */
export function captureMotionBaseline(betaDeg: number, gammaDeg: number): MotionBaseline | null {
  if (!Number.isFinite(betaDeg) || !Number.isFinite(gammaDeg)) {
    return null;
  }
  const u0 = orientationToUpVector(betaDeg, gammaDeg);
  if (u0.z <= SCREEN_UP_EPSILON) {
    return null;
  }
  return { u0, betaDeg, gammaDeg };
}

/**
 * Computes baseline-relative pitch and roll angles via minimal Rodrigues rotation
 * mapping baseline normal u0 -> (0, 0, 1), avoiding Euler gimbal-lock coupling.
 */
export function extractRelativeAngles(
  betaDeg: number,
  gammaDeg: number,
  baseline: MotionBaseline,
): MotionRelativeAngles {
  const u = orientationToUpVector(betaDeg, gammaDeg);
  const { u0 } = baseline;

  // v = u0 x (0, 0, 1) = (u0.y, -u0.x, 0), c = u0.z
  const vx = u0.y;
  const vy = -u0.x;
  const c = u0.z;

  // v x u
  const cx = vy * u.z;
  const cy = -vx * u.z;
  const cz = vx * u.y - vy * u.x;

  // v x (v x u)
  const ccx = vy * cz;
  const ccy = -vx * cz;
  const ccz = vx * cy - vy * cx;

  const scale = 1 / (1 + c);
  const uRelX = u.x + cx + ccx * scale;
  const uRelY = u.y + cy + ccy * scale;
  const uRelZ = u.z + cz + ccz * scale;

  const isInverted = u.z <= SCREEN_UP_EPSILON || uRelZ <= SCREEN_UP_EPSILON;
  const relPitchDownDeg = -Math.asin(clamp(uRelY, -1, 1)) * RAD_TO_DEG || 0;
  const relRollRightDeg = -Math.asin(clamp(uRelX, -1, 1)) * RAD_TO_DEG || 0;

  return { relPitchDownDeg, relRollRightDeg, isInverted };
}

/**
 * Maps an angle inside ±deadzoneDeg to 0 and linearly scales beyond deadzoneDeg to ±1 at maxDeg.
 */
export function normalizeDeadzoneAxis(
  angleDeg: number,
  deadzoneDeg: number,
  maxDeg: number,
): number {
  const dz = Math.max(0, deadzoneDeg);
  const absAngle = Math.abs(angleDeg);
  if (absAngle <= dz) {
    return 0;
  }
  const span = Math.max(1, maxDeg - dz);
  const magnitude = clamp((absAngle - dz) / span, 0, 1);
  return Math.sign(angleDeg) * magnitude;
}

/**
 * Converts relative angles into normalized 2D bullseye dot offsets.
 * Pointing downward (+pitchDown) maps upward (-y) toward FWD.
 */
export function computeBullseyeOffsets(
  angles: MotionRelativeAngles,
  config: MotionGestureConfig,
): BullseyeOffsets {
  const steerMax = Math.max(1, config.steerMaxDeg);
  const pitchMax = Math.max(1, config.pitchMaxDeg);
  return {
    x: clamp(angles.relRollRightDeg / steerMax, -BULLSEYE_MAX_OFFSET, BULLSEYE_MAX_OFFSET) || 0,
    y: -clamp(angles.relPitchDownDeg / pitchMax, -BULLSEYE_MAX_OFFSET, BULLSEYE_MAX_OFFSET) || 0,
  };
}

/**
 * Advances the simulated vehicle speed, steering, and stop-latch state by one frame.
 */
export function stepMotionGesture(
  prev: MotionGestureState,
  angles: MotionRelativeAngles,
  dtSec: number,
  config: MotionGestureConfig,
): MotionGestureState {
  if (angles.isInverted) {
    return {
      speedPct: prev.speedPct,
      steerPct: 0,
      stopLatched: prev.stopLatched,
      pitchAction: 'inverted',
    };
  }

  const dt = clamp(dtSec, 0, MOTION_MAX_DT_SEC);
  const steerNorm = normalizeDeadzoneAxis(
    angles.relRollRightDeg,
    config.steerDeadzoneDeg,
    config.steerMaxDeg,
  );
  const pitchNorm = normalizeDeadzoneAxis(
    angles.relPitchDownDeg,
    config.pitchDeadzoneDeg,
    config.pitchMaxDeg,
  );
  const steerPct = Math.round(steerNorm * 100) || 0;

  if (pitchNorm === 0) {
    return {
      speedPct: prev.speedPct,
      steerPct,
      stopLatched: false,
      pitchAction: prev.speedPct === 0 ? 'flat-idle' : 'flat-cruise',
    };
  }

  if (prev.stopLatched) {
    return {
      speedPct: 0,
      steerPct,
      stopLatched: true,
      pitchAction: 'stop-latched',
    };
  }

  const pitchSign = Math.sign(pitchNorm);
  const speedSign = Math.sign(prev.speedPct);

  if (prev.speedPct === 0 || pitchSign === speedSign) {
    const nextSpeed = clamp(prev.speedPct + pitchNorm * config.accelRatePctPerSec * dt, -100, 100);
    return {
      speedPct: nextSpeed || 0,
      steerPct,
      stopLatched: false,
      pitchAction: pitchNorm > 0 ? 'accel-forward' : 'accel-reverse',
    };
  }

  const nextSpeed = prev.speedPct + pitchNorm * config.brakeRatePctPerSec * dt;
  if (nextSpeed === 0 || Math.sign(nextSpeed) !== speedSign) {
    return {
      speedPct: 0,
      steerPct,
      stopLatched: true,
      pitchAction: 'stop-latched',
    };
  }

  return {
    speedPct: nextSpeed,
    steerPct,
    stopLatched: false,
    pitchAction: 'braking',
  };
}

/**
 * Resets simulated speed to 0% and clears any active stop-latch while preserving steering.
 */
export function resetMotionSpeed(prev: MotionGestureState): MotionGestureState {
  return {
    speedPct: 0,
    steerPct: prev.steerPct,
    stopLatched: false,
    pitchAction: prev.pitchAction === 'inverted' ? 'inverted' : 'flat-idle',
  };
}
