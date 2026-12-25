import { describe, it, expect } from 'vitest';
import {
  DEFAULT_MOTION_GESTURE_CONFIG,
  INITIAL_MOTION_GESTURE_STATE,
  captureMotionBaseline,
  computeBullseyeOffsets,
  extractRelativeAngles,
  normalizeDeadzoneAxis,
  orientationToUpVector,
  resetMotionSpeed,
  stepMotionGesture,
  type MotionGestureConfig,
  type MotionGestureState,
  type MotionRelativeAngles,
} from './motion-gesture.ts';

function anglesOf(
  relPitchDownDeg: number,
  relRollRightDeg: number,
  isInverted = false,
): MotionRelativeAngles {
  return { relPitchDownDeg, relRollRightDeg, isInverted };
}

function advanceTicks(
  start: MotionGestureState,
  angles: MotionRelativeAngles,
  ticks: number,
  dtSec = 0.05,
  config: MotionGestureConfig = DEFAULT_MOTION_GESTURE_CONFIG,
): MotionGestureState {
  let state = start;
  for (let i = 0; i < ticks; i += 1) {
    state = stepMotionGesture(state, angles, dtSec, config);
  }
  return state;
}

describe('motion-gesture engine', () => {
  describe('orientationToUpVector & captureMotionBaseline', () => {
    it('maps flat screen-up phone to (0, 0, 1)', () => {
      const up = orientationToUpVector(0, 0);
      expect(up.x).toBeCloseTo(0, 6);
      expect(up.y).toBeCloseTo(0, 6);
      expect(up.z).toBeCloseTo(1, 6);
    });

    it('rejects non-finite and screen-down postures when capturing baseline', () => {
      expect(captureMotionBaseline(Number.NaN, 0)).toBeNull();
      expect(captureMotionBaseline(0, Number.POSITIVE_INFINITY)).toBeNull();
      expect(captureMotionBaseline(120, 0)).toBeNull();
      expect(captureMotionBaseline(0, 95)).toBeNull();
      expect(captureMotionBaseline(90, 0)).toBeNull();

      const valid = captureMotionBaseline(35, 0);
      expect(valid).not.toBeNull();
      expect(valid?.u0.z).toBeGreaterThan(0);
    });
  });

  describe('extractRelativeAngles', () => {
    it('zeroes relative pitch and roll at the captured resting baseline', () => {
      const baseline = captureMotionBaseline(35, 10)!;
      const rel = extractRelativeAngles(35, 10, baseline);
      expect(rel.relPitchDownDeg).toBeCloseTo(0, 5);
      expect(rel.relRollRightDeg).toBeCloseTo(0, 5);
      expect(rel.isInverted).toBe(false);
    });

    it('maps downward pitch to positive forward angle and upward pitch to negative reverse angle', () => {
      const baseline = captureMotionBaseline(30, 0)!;
      const down = extractRelativeAngles(10, 0, baseline);
      expect(down.relPitchDownDeg).toBeCloseTo(20, 4);
      expect(down.relRollRightDeg).toBeCloseTo(0, 4);

      const up = extractRelativeAngles(50, 0, baseline);
      expect(up.relPitchDownDeg).toBeCloseTo(-20, 4);
      expect(up.relRollRightDeg).toBeCloseTo(0, 4);
    });

    it('maps right tilt to positive roll and left tilt to negative roll without gimbal-lock jumps', () => {
      const baseline = captureMotionBaseline(40, 0)!;
      const right = extractRelativeAngles(40, 25, baseline);
      expect(right.relRollRightDeg).toBeGreaterThan(15);
      expect(right.isInverted).toBe(false);

      const left = extractRelativeAngles(40, -25, baseline);
      expect(left.relRollRightDeg).toBeLessThan(-15);
      expect(left.isInverted).toBe(false);
    });

    it('detects screen-down inversion past vertical', () => {
      const baseline = captureMotionBaseline(20, 0)!;
      expect(extractRelativeAngles(110, 0, baseline).isInverted).toBe(true);
      expect(extractRelativeAngles(-100, 0, baseline).isInverted).toBe(true);
      expect(extractRelativeAngles(0, 110, baseline).isInverted).toBe(true);
    });
  });

  describe('normalizeDeadzoneAxis & steering scaling', () => {
    it('outputs 0 inside deadzone, scales linearly to 1 at max, and clamps beyond max', () => {
      expect(normalizeDeadzoneAxis(0, 6, 30)).toBe(0);
      expect(normalizeDeadzoneAxis(6, 6, 30)).toBe(0);
      expect(normalizeDeadzoneAxis(-6, 6, 30)).toBe(0);
      expect(normalizeDeadzoneAxis(18, 6, 30)).toBeCloseTo(0.5, 6);
      expect(normalizeDeadzoneAxis(-18, 6, 30)).toBeCloseTo(-0.5, 6);
      expect(normalizeDeadzoneAxis(45, 6, 30)).toBe(1);
      expect(normalizeDeadzoneAxis(-45, 6, 30)).toBe(-1);
    });

    it('handles degenerate max <= deadzone without dividing by zero', () => {
      expect(normalizeDeadzoneAxis(10, 10, 10)).toBe(0);
      expect(normalizeDeadzoneAxis(15, 10, 10)).toBe(1);
    });
  });

  describe('computeBullseyeOffsets', () => {
    it('maps downward pitch upward (-y), right tilt rightward (+x), and clamps to ±1.15', () => {
      const mid = computeBullseyeOffsets(anglesOf(15, -15), DEFAULT_MOTION_GESTURE_CONFIG);
      expect(mid.x).toBeCloseTo(-0.5, 5);
      expect(mid.y).toBeCloseTo(-0.5, 5);

      const extreme = computeBullseyeOffsets(anglesOf(-60, 60), DEFAULT_MOTION_GESTURE_CONFIG);
      expect(extreme.x).toBe(1.15);
      expect(extreme.y).toBe(1.15);
    });
  });

  describe('stepMotionGesture state machine', () => {
    it('keeps flat idle at 0% and tracks steering inside pitch deadzone', () => {
      const next = stepMotionGesture(
        INITIAL_MOTION_GESTURE_STATE,
        anglesOf(3, 18),
        0.05,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      expect(next.speedPct).toBe(0);
      expect(next.steerPct).toBe(50);
      expect(next.stopLatched).toBe(false);
      expect(next.pitchAction).toBe('flat-idle');
    });

    it('accelerates forward when pointing down, holds cruise when flat, brakes upward to stop-latch, and requires flat to re-arm while steering', () => {
      // Point down at max pitch (30 deg) for 1 second -> +50% forward
      const fwd = advanceTicks(INITIAL_MOTION_GESTURE_STATE, anglesOf(30, 18), 20, 0.05);
      expect(fwd.speedPct).toBeCloseTo(50, 4);
      expect(fwd.steerPct).toBe(50);
      expect(fwd.pitchAction).toBe('accel-forward');
      expect(fwd.stopLatched).toBe(false);

      // Return pitch to flat while keeping right turn -> holds 50% cruise
      const cruise = stepMotionGesture(fwd, anglesOf(0, 18), 0.1, DEFAULT_MOTION_GESTURE_CONFIG);
      expect(cruise.speedPct).toBeCloseTo(50, 4);
      expect(cruise.steerPct).toBe(50);
      expect(cruise.pitchAction).toBe('flat-cruise');

      // Point upward at max pitch -> brakes at 90%/s -> still moving after 0.3s (50 - 27 = 23%)
      const braking = advanceTicks(cruise, anglesOf(-30, -18), 6, 0.05);
      expect(braking.speedPct).toBeCloseTo(23, 4);
      expect(braking.steerPct).toBe(-50);
      expect(braking.pitchAction).toBe('braking');
      expect(braking.stopLatched).toBe(false);

      // Continue braking past zero -> clamps to 0% and latches without reversing
      const latched = advanceTicks(braking, anglesOf(-30, -18), 10, 0.05);
      expect(latched.speedPct).toBe(0);
      expect(latched.steerPct).toBe(-50);
      expect(latched.stopLatched).toBe(true);
      expect(latched.pitchAction).toBe('stop-latched');

      // Continued upward pitch stays latched at 0%
      const stillLatchedSame = stepMotionGesture(
        latched,
        anglesOf(-30, -18),
        0.1,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      expect(stillLatchedSame.speedPct).toBe(0);
      expect(stillLatchedSame.stopLatched).toBe(true);
      expect(stillLatchedSame.pitchAction).toBe('stop-latched');

      // Jumping directly to opposite (downward) pitch without pausing flat stays latched
      const stillLatchedOpposite = stepMotionGesture(
        stillLatchedSame,
        anglesOf(30, -18),
        0.1,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      expect(stillLatchedOpposite.speedPct).toBe(0);
      expect(stillLatchedOpposite.stopLatched).toBe(true);
      expect(stillLatchedOpposite.pitchAction).toBe('stop-latched');

      // Returning pitch inside flat deadzone while holding left steering clears latch
      const rearmed = stepMotionGesture(
        stillLatchedOpposite,
        anglesOf(2, -18),
        0.05,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      expect(rearmed.speedPct).toBe(0);
      expect(rearmed.steerPct).toBe(-50);
      expect(rearmed.stopLatched).toBe(false);
      expect(rearmed.pitchAction).toBe('flat-idle');

      // Now pointing upward accelerates in reverse
      const rev = advanceTicks(rearmed, anglesOf(-30, -18), 10, 0.05);
      expect(rev.speedPct).toBeCloseTo(-25, 4);
      expect(rev.steerPct).toBe(-50);
      expect(rev.pitchAction).toBe('accel-reverse');
    });

    it('brakes reverse motion when pointing downward and latches at 0% without moving forward', () => {
      const revCruise: MotionGestureState = {
        speedPct: -40,
        steerPct: 0,
        stopLatched: false,
        pitchAction: 'flat-cruise',
      };
      const braking = advanceTicks(revCruise, anglesOf(30, 0), 4, 0.05);
      expect(braking.speedPct).toBeCloseTo(-22, 4);
      expect(braking.pitchAction).toBe('braking');

      const latched = advanceTicks(braking, anglesOf(30, 0), 10, 0.05);
      expect(latched.speedPct).toBe(0);
      expect(latched.stopLatched).toBe(true);
      expect(latched.pitchAction).toBe('stop-latched');
    });

    it('scales ramp rate proportionally with pitch angle and caps at max pitch angle', () => {
      const gentleAngle = 18.5; // halfway between 7° deadzone and 30° max -> 0.5
      const gentle = stepMotionGesture(
        INITIAL_MOTION_GESTURE_STATE,
        anglesOf(gentleAngle, 0),
        0.1,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      const full = stepMotionGesture(
        INITIAL_MOTION_GESTURE_STATE,
        anglesOf(30, 0),
        0.1,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      const overMax = stepMotionGesture(
        INITIAL_MOTION_GESTURE_STATE,
        anglesOf(50, 0),
        0.1,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );

      expect(gentle.speedPct).toBeCloseTo(full.speedPct * 0.5, 5);
      expect(overMax.speedPct).toBeCloseTo(full.speedPct, 5);
    });

    it('clamps speed to ±100% and clamps dt to MOTION_MAX_DT_SEC', () => {
      const hugeDt = stepMotionGesture(
        INITIAL_MOTION_GESTURE_STATE,
        anglesOf(30, 0),
        5.0,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      expect(hugeDt.speedPct).toBeCloseTo(5, 5); // 50%/s * 0.1s cap

      const maxFwd = advanceTicks(INITIAL_MOTION_GESTURE_STATE, anglesOf(30, 0), 30, 0.1);
      expect(maxFwd.speedPct).toBe(100);

      const maxRev = advanceTicks(INITIAL_MOTION_GESTURE_STATE, anglesOf(-30, 0), 30, 0.1);
      expect(maxRev.speedPct).toBe(-100);
    });

    it('zeroes steering and pauses speed ramping when screen is inverted, then resumes upright', () => {
      const moving: MotionGestureState = {
        speedPct: 40,
        steerPct: 60,
        stopLatched: false,
        pitchAction: 'accel-forward',
      };
      const inverted = stepMotionGesture(
        moving,
        anglesOf(30, 25, true),
        0.1,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      expect(inverted.speedPct).toBe(40);
      expect(inverted.steerPct).toBe(0);
      expect(inverted.pitchAction).toBe('inverted');

      const recovered = stepMotionGesture(
        inverted,
        anglesOf(30, 18, false),
        0.1,
        DEFAULT_MOTION_GESTURE_CONFIG,
      );
      expect(recovered.speedPct).toBeGreaterThan(40);
      expect(recovered.steerPct).toBe(50);
      expect(recovered.pitchAction).toBe('accel-forward');
    });

    it('resetMotionSpeed zeroes speed and clears stop-latch while keeping steering and inverted state', () => {
      const latched: MotionGestureState = {
        speedPct: 0,
        steerPct: 40,
        stopLatched: true,
        pitchAction: 'stop-latched',
      };
      expect(resetMotionSpeed(latched)).toEqual({
        speedPct: 0,
        steerPct: 40,
        stopLatched: false,
        pitchAction: 'flat-idle',
      });

      const inverted: MotionGestureState = {
        speedPct: 55,
        steerPct: 0,
        stopLatched: true,
        pitchAction: 'inverted',
      };
      expect(resetMotionSpeed(inverted)).toEqual({
        speedPct: 0,
        steerPct: 0,
        stopLatched: false,
        pitchAction: 'inverted',
      });
    });
  });
});
