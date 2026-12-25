import { describe, it, expect } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  MOTION_FLOOR_TILE_PX,
  MOTION_WHEEL_TREAD_PITCH_PX,
} from './constants.ts';
import {
  BRAKE_PEDAL_VARIANTS,
  DRIVE_GEARS,
  DRIVE_GEAR_META,
  GEAR_BOX_VARIANTS,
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

describe('motion-gesture engine (horizon roll, gears, braking, rotating floor & treads)', () => {
  it('exports expected gear and style variant tuples', () => {
    expect(DRIVE_GEARS).toEqual(['5', '4', '3', '2', '1', 'R']);
    expect(BRAKE_PEDAL_VARIANTS).toEqual(['metal', 'rubber']);
    expect(GEAR_BOX_VARIANTS).toEqual(['tbar', 'hgate']);
  });

  describe('extractRollFromOrientation', () => {
    it('returns null for non-finite inputs', () => {
      expect(extractRollFromOrientation(Number.NaN, 0)).toBeNull();
      expect(extractRollFromOrientation(0, Number.POSITIVE_INFINITY)).toBeNull();
    });

    it('extracts level 0° roll when flat or tilted forward without sideways roll', () => {
      expect(extractRollFromOrientation(0, 0)?.rollRightDeg).toBeCloseTo(0, 5);
      expect(extractRollFromOrientation(35, 0)?.rollRightDeg).toBeCloseTo(0, 5);
    });

    it('maps right tilt to positive roll and left tilt to negative roll', () => {
      expect(extractRollFromOrientation(0, 20)?.rollRightDeg).toBeCloseTo(20, 4);
      expect(extractRollFromOrientation(0, -20)?.rollRightDeg).toBeCloseTo(-20, 4);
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
      const halfRight = computeEasedSteering(18);
      expect(halfRight.steerNorm).toBeCloseTo(0.75, 5);
      expect(halfRight.steerPct).toBe(75);
      expect(halfRight.isCentered).toBe(false);

      const halfLeft = computeEasedSteering(-18);
      expect(halfLeft.steerPct).toBe(-75);

      expect(computeEasedSteering(30)).toEqual({ steerNorm: 1, steerPct: 100, isCentered: false });
      expect(computeEasedSteering(-55)).toEqual({ steerNorm: -1, steerPct: -100, isCentered: false });
    });
  });

  describe('selectDriveGear & brake pedal ramps', () => {
    it('maps 5th through 1st and Reverse gears to expected speed targets', () => {
      expect(DRIVE_GEAR_META['5'].speedPct).toBe(100);
      expect(DRIVE_GEAR_META['4'].speedPct).toBe(80);
      expect(DRIVE_GEAR_META['3'].speedPct).toBe(60);
      expect(DRIVE_GEAR_META['2'].speedPct).toBe(40);
      expect(DRIVE_GEAR_META['1'].speedPct).toBe(20);
      expect(DRIVE_GEAR_META.R.speedPct).toBe(-50);

      const g1 = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '1');
      expect(g1.activeGear).toBe('1');
      expect(g1.speedPct).toBe(20);

      const g4 = selectDriveGear(g1, '4');
      expect(g4.activeGear).toBe('4');
      expect(g4.speedPct).toBe(80);

      const g5 = selectDriveGear(g4, '5');
      expect(g5.activeGear).toBe('5');
      expect(g5.speedPct).toBe(100);

      const rev = selectDriveGear(g5, 'R');
      expect(rev.activeGear).toBe('R');
      expect(rev.speedPct).toBe(-50);
    });

    it('steps forward and reverse speed down by 20% smoothly and restores on gear re-tap', () => {
      const g3 = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '3'); // +60%
      const tapped = triggerBrakeStep(g3);
      expect(tapped.activeGear).toBe('3');
      expect(tapped.targetSpeedPct).toBe(40);

      const done = advanceSeconds(tapped, (BRAKE_FULL_STOP_DURATION_MS / 1000) + 0.1);
      expect(done.speedPct).toBe(40);
      expect(done.brakeRamp).toBeNull();
      expect(done.activeGear).toBe('3');

      expect(selectDriveGear(done, '3').speedPct).toBe(60);

      const revTapped = triggerBrakeStep(selectDriveGear(INITIAL_MOTION_DRIVE_STATE, 'R'));
      expect(revTapped.targetSpeedPct).toBe(-30);
      expect(advanceSeconds(revTapped, 0.9).speedPct).toBe(-30);
    });

    it('snaps brake tap to 0% from 1st gear and handles full-stop hold', () => {
      const g1 = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '1'); // +20% - 20% = 0%
      const tapped = triggerBrakeStep(g1);
      expect(tapped.targetSpeedPct).toBe(0);
      expect(tapped.activeGear).toBeNull();
      expect(advanceSeconds(tapped, 0.9).speedPct).toBe(0);

      expect(triggerBrakeStep(INITIAL_MOTION_DRIVE_STATE).brakeRamp).toBeNull();
      expect(triggerBrakeFullStop(INITIAL_MOTION_DRIVE_STATE).brakeRamp).toBeNull();

      const stopping = triggerBrakeFullStop(selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '5'));
      expect(stopping.activeGear).toBeNull();
      expect(advanceSeconds(stopping, 0.9).speedPct).toBe(0);
    });
  });

  describe('2D rotating floor & 4-wheel tread kinematics', () => {
    it('translates floor and advances treads in opposite directions for forward vs reverse', () => {
      const fwdStep = stepMotionDrive(selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '3'), null, 0.05);
      expect(fwdStep.floorY).toBeGreaterThan(0);
      expect(fwdStep.floorY).toBeLessThan(MOTION_FLOOR_TILE_PX);
      expect(fwdStep.floorHeadingDeg).toBe(0);
      expect(fwdStep.wheelTreadOffsetPx).toBeGreaterThan(0);
      expect(fwdStep.wheelTreadOffsetPx).toBeLessThan(MOTION_WHEEL_TREAD_PITCH_PX);

      const revStep = stepMotionDrive(selectDriveGear(INITIAL_MOTION_DRIVE_STATE, 'R'), null, 0.05);
      expect(revStep.floorY).toBeGreaterThan(0);
      expect(revStep.floorY).toBeLessThan(fwdStep.floorY); // wrapped forward vs backward across 64px tile
      expect(revStep.wheelTreadOffsetPx).toBeGreaterThan(MOTION_WHEEL_TREAD_PITCH_PX / 2);
    });

    it('rotates floor heading during turns in motion and flips yaw sign in reverse', () => {
      const fwdRight = advanceSeconds(
        selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '2'),
        0.2,
        { rollRightDeg: 30, isInverted: false },
      );
      expect(fwdRight.floorHeadingDeg).toBeGreaterThan(0);
      expect(fwdRight.floorHeadingDeg).toBeLessThan(90);

      const revRight = advanceSeconds(
        selectDriveGear(INITIAL_MOTION_DRIVE_STATE, 'R'),
        0.2,
        { rollRightDeg: 30, isInverted: false },
      );
      expect(revRight.floorHeadingDeg).toBeGreaterThan(270);
    });

    it('freezes floor translation, floor rotation, and wheel treads when stopped even while tilted', () => {
      const stopped: MotionDriveState = {
        ...INITIAL_MOTION_DRIVE_STATE,
        floorX: 12,
        floorY: 20,
        floorHeadingDeg: 45,
        wheelTreadOffsetPx: 3.5,
      };
      const after = stepMotionDrive(stopped, { rollRightDeg: 30, isInverted: false }, 0.1);
      expect(after.steerPct).toBe(100);
      expect(after.floorX).toBe(12);
      expect(after.floorY).toBe(20);
      expect(after.floorHeadingDeg).toBe(45);
      expect(after.wheelTreadOffsetPx).toBe(3.5);
    });

    it('zeroes steering while screen-down and preserves floor/tread pose on resetMotionDrive', () => {
      const inverted = stepMotionDrive(
        INITIAL_MOTION_DRIVE_STATE,
        { rollRightDeg: 25, isInverted: true },
        0.05,
      );
      expect(inverted.steerPct).toBe(0);
      expect(inverted.isInverted).toBe(true);

      const active: MotionDriveState = {
        ...triggerBrakeStep(selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '3')),
        steerPct: 80,
        isCentered: false,
        floorX: 15,
        floorY: 25,
        floorHeadingDeg: 30,
        wheelTreadOffsetPx: 4,
      };
      expect(resetMotionDrive(active)).toEqual({
        ...INITIAL_MOTION_DRIVE_STATE,
        floorX: 15,
        floorY: 25,
        floorHeadingDeg: 30,
        wheelTreadOffsetPx: 4,
      });
    });
  });
});
