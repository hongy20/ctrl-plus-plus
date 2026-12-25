import { describe, it, expect } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  MOTION_FLOOR_TILE_PX,
} from './constants.ts';
import {
  DRIVE_GEARS,
  DRIVE_GEAR_META,
  INITIAL_MOTION_DRIVE_STATE,
  computeEasedSteering,
  extractRollFromOrientation,
  resetMotionDrive,
  selectDriveGear,
  stepMotionDrive,
  triggerBrakeFullStop,
  triggerBrakeStep,
  type MotionDriveState,
} from './motion-gesture.ts';

function advanceSeconds(
  start: MotionDriveState,
  totalSec: number,
  rollSample: { rollRightDeg: number; isInverted: boolean } | null = null,
  stepSec = 0.05,
): MotionDriveState {
  let state = start;
  const steps = Math.round(totalSec / stepSec);
  for (let i = 0; i < steps; i += 1) {
    state = stepMotionDrive(state, rollSample, stepSec);
  }
  return state;
}

describe('motion-gesture engine (horizon roll, gears, braking, floor scroll)', () => {
  describe('extractRollFromOrientation', () => {
    it('returns null for non-finite inputs', () => {
      expect(extractRollFromOrientation(Number.NaN, 0)).toBeNull();
      expect(extractRollFromOrientation(0, Number.POSITIVE_INFINITY)).toBeNull();
    });

    it('extracts level 0° roll when flat or tilted forward without sideways roll', () => {
      const flat = extractRollFromOrientation(0, 0)!;
      expect(flat.rollRightDeg).toBeCloseTo(0, 5);
      expect(flat.isInverted).toBe(false);

      const pitched = extractRollFromOrientation(35, 0)!;
      expect(pitched.rollRightDeg).toBeCloseTo(0, 5);
      expect(pitched.isInverted).toBe(false);
    });

    it('maps right tilt to positive roll and left tilt to negative roll', () => {
      const right = extractRollFromOrientation(0, 20)!;
      expect(right.rollRightDeg).toBeCloseTo(20, 4);

      const left = extractRollFromOrientation(0, -20)!;
      expect(left.rollRightDeg).toBeCloseTo(-20, 4);
    });

    it('flags screen-down inversion past vertical threshold', () => {
      expect(extractRollFromOrientation(110, 0)?.isInverted).toBe(true);
      expect(extractRollFromOrientation(0, 120)?.isInverted).toBe(true);
      expect(extractRollFromOrientation(30, 0)?.isInverted).toBe(false);
    });
  });

  describe('computeEasedSteering', () => {
    it('holds centered 0% steering inside ±deadzone', () => {
      expect(computeEasedSteering(0)).toEqual({ steerNorm: 0, steerPct: 0, isCentered: true });
      expect(computeEasedSteering(6)).toEqual({ steerNorm: 0, steerPct: 0, isCentered: true });
      expect(computeEasedSteering(-6)).toEqual({ steerNorm: 0, steerPct: 0, isCentered: true });
    });

    it('applies quadratic ease-out beyond deadzone so halfway tilt reaches 75% and clamps at ±100%', () => {
      const halfRight = computeEasedSteering(18); // t = (18 - 6) / (30 - 6) = 0.5 -> 1 - 0.25 = 0.75
      expect(halfRight.steerNorm).toBeCloseTo(0.75, 5);
      expect(halfRight.steerPct).toBe(75);
      expect(halfRight.isCentered).toBe(false);

      const halfLeft = computeEasedSteering(-18);
      expect(halfLeft.steerNorm).toBeCloseTo(-0.75, 5);
      expect(halfLeft.steerPct).toBe(-75);
      expect(halfLeft.isCentered).toBe(false);

      expect(computeEasedSteering(30)).toEqual({ steerNorm: 1, steerPct: 100, isCentered: false });
      expect(computeEasedSteering(55)).toEqual({ steerNorm: 1, steerPct: 100, isCentered: false });
      expect(computeEasedSteering(-55)).toEqual({ steerNorm: -1, steerPct: -100, isCentered: false });
    });
  });

  describe('selectDriveGear & brake pedal ramps', () => {
    it('maps 3rd, 2nd, 1st, and Reverse gears to expected speed targets', () => {
      expect(DRIVE_GEARS).toEqual(['3', '2', '1', 'R']);
      expect(DRIVE_GEAR_META['3'].speedPct).toBe(100);
      expect(DRIVE_GEAR_META['2'].speedPct).toBe(65);
      expect(DRIVE_GEAR_META['1'].speedPct).toBe(35);
      expect(DRIVE_GEAR_META.R.speedPct).toBe(-50);

      const g1 = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '1');
      expect(g1.activeGear).toBe('1');
      expect(g1.speedPct).toBe(35);
      expect(g1.targetSpeedPct).toBe(35);
      expect(g1.brakeRamp).toBeNull();

      const rev = selectDriveGear(g1, 'R');
      expect(rev.activeGear).toBe('R');
      expect(rev.speedPct).toBe(-50);
    });

    it('steps forward and reverse speed down by 20% smoothly on short tap and keeps active gear', () => {
      const g2 = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '2'); // +65%
      const tapped = triggerBrakeStep(g2);
      expect(tapped.activeGear).toBe('2');
      expect(tapped.targetSpeedPct).toBe(45);
      expect(tapped.brakeRamp).not.toBeNull();

      // Halfway through cubic ease-out ramp should already have dropped most of the step
      const mid = advanceSeconds(tapped, (BRAKE_FULL_STOP_DURATION_MS / 1000) * 0.5);
      expect(mid.speedPct).toBeGreaterThan(45);
      expect(mid.speedPct).toBeLessThan(50);

      // Completed ramp settles at +45% with 2nd gear still active
      const done = advanceSeconds(mid, (BRAKE_FULL_STOP_DURATION_MS / 1000) * 0.6);
      expect(done.speedPct).toBe(45);
      expect(done.brakeRamp).toBeNull();
      expect(done.activeGear).toBe('2');

      // Re-selecting attenuated active gear restores full +65% immediately
      const restored = selectDriveGear(done, '2');
      expect(restored.speedPct).toBe(65);
      expect(restored.targetSpeedPct).toBe(65);

      // Reverse step: -50% -> -30%
      const rev = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, 'R');
      const revTapped = triggerBrakeStep(rev);
      expect(revTapped.targetSpeedPct).toBe(-30);
      expect(revTapped.activeGear).toBe('R');
      const revDone = advanceSeconds(revTapped, 0.9);
      expect(revDone.speedPct).toBe(-30);
    });

    it('snaps brake tap to 0% and clears active gear when remaining speed falls below threshold', () => {
      const lowSpeed: MotionDriveState = {
        ...selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '1'),
        speedPct: 22,
        targetSpeedPct: 22,
      };
      const tapped = triggerBrakeStep(lowSpeed);
      expect(tapped.targetSpeedPct).toBe(0);
      expect(tapped.activeGear).toBeNull();

      const stopped = advanceSeconds(tapped, 0.9);
      expect(stopped.speedPct).toBe(0);
      expect(stopped.brakeRamp).toBeNull();

      // Tapping brake at 0% is a safe no-op
      const idleTap = triggerBrakeStep(INITIAL_MOTION_DRIVE_STATE);
      expect(idleTap.speedPct).toBe(0);
      expect(idleTap.brakeRamp).toBeNull();
    });

    it('full stop brake clears active gear immediately and ramps smoothly to 0%', () => {
      const g3 = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '3');
      const stopping = triggerBrakeFullStop(g3);
      expect(stopping.activeGear).toBeNull();
      expect(stopping.targetSpeedPct).toBe(0);
      expect(stopping.brakeRamp).not.toBeNull();

      const done = advanceSeconds(stopping, 0.9);
      expect(done.speedPct).toBe(0);
      expect(done.brakeRamp).toBeNull();

      // Full stop when already at 0% stays clean without ramp
      const idleStop = triggerBrakeFullStop(INITIAL_MOTION_DRIVE_STATE);
      expect(idleStop.brakeRamp).toBeNull();
    });
  });

  describe('stepMotionDrive floor scroll, screen-down guard, and resetMotionDrive', () => {
    it('scrolls floor downward for forward, upward for reverse, wraps cleanly, and freezes at 0%', () => {
      const fwd = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '3');
      const fwdMoved = advanceSeconds(fwd, 0.5);
      expect(fwdMoved.floorOffsetPx).toBeGreaterThanOrEqual(0);
      expect(fwdMoved.floorOffsetPx).toBeLessThan(MOTION_FLOOR_TILE_PX);

      const fwdSingle = stepMotionDrive(fwd, null, 0.05);
      expect(fwdSingle.floorOffsetPx).toBeGreaterThan(0);

      const rev = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, 'R');
      const revSingle = stepMotionDrive(rev, null, 0.05);
      expect(revSingle.floorOffsetPx).toBeLessThan(MOTION_FLOOR_TILE_PX);
      expect(revSingle.floorOffsetPx).toBeGreaterThan(0);

      const idleAfter = stepMotionDrive(
        { ...INITIAL_MOTION_DRIVE_STATE, floorOffsetPx: 12 },
        null,
        0.1,
      );
      expect(idleAfter.floorOffsetPx).toBe(12);
    });

    it('zeroes steering while screen-down and recovers when returned upright', () => {
      const inverted = stepMotionDrive(
        INITIAL_MOTION_DRIVE_STATE,
        { rollRightDeg: 25, isInverted: true },
        0.05,
      );
      expect(inverted.steerPct).toBe(0);
      expect(inverted.isCentered).toBe(true);
      expect(inverted.isInverted).toBe(true);

      const upright = stepMotionDrive(
        inverted,
        { rollRightDeg: 18, isInverted: false },
        0.05,
      );
      expect(upright.steerPct).toBe(75);
      expect(upright.isCentered).toBe(false);
      expect(upright.isInverted).toBe(false);
    });

    it('resetMotionDrive clears speed, gear, brake ramp, and steering while preserving floor offset', () => {
      const active: MotionDriveState = {
        ...triggerBrakeStep(selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '3')),
        steerPct: 80,
        isCentered: false,
        floorOffsetPx: 37,
      };
      expect(resetMotionDrive(active)).toEqual({
        ...INITIAL_MOTION_DRIVE_STATE,
        floorOffsetPx: 37,
      });
    });
  });
});
