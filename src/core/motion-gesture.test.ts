import { describe, it, expect } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  MOTION_FLOOR_TILE_PX,
  MOTION_WHEEL_TREAD_PITCH_PX,
} from './constants.ts';
import {
  DRIVE_GEARS,
  DRIVE_GEAR_META,
  INITIAL_MOTION_DRIVE_STATE,
  computeEasedSteering,
  extractRollFromOrientation,
  resolveGearForSpeedPct,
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
  it('exports expected gear tuple', () => {
    expect(DRIVE_GEARS).toEqual(['5', '4', '3', '2', '1', 'R']);
  });

  describe('extractRollFromOrientation', () => {
    it('returns null for non-finite inputs', () => {
      expect(extractRollFromOrientation(Number.NaN, 0)).toBeNull();
      expect(extractRollFromOrientation(0, Number.POSITIVE_INFINITY)).toBeNull();
      expect(extractRollFromOrientation(0, 0, Number.NaN)).toBeNull();
    });

    it('extracts level 0° roll when flat or tilted forward without sideways roll', () => {
      expect(extractRollFromOrientation(0, 0)?.rollRightDeg).toBeCloseTo(0, 5);
      expect(extractRollFromOrientation(35, 0)?.rollRightDeg).toBeCloseTo(0, 5);
    });

    it('maps right tilt to positive roll and left tilt to negative roll', () => {
      expect(extractRollFromOrientation(0, 20)?.rollRightDeg).toBeCloseTo(20, 4);
      expect(extractRollFromOrientation(0, -20)?.rollRightDeg).toBeCloseTo(-20, 4);
    });

    it('rotates sideways roll across portrait 180° and both landscape orientations (90°, 270°/-90°)', () => {
      expect(extractRollFromOrientation(0, 20, 180)?.rollRightDeg).toBeCloseTo(-20, 4);
      expect(extractRollFromOrientation(0, -20, 180)?.rollRightDeg).toBeCloseTo(20, 4);

      expect(extractRollFromOrientation(20, 0, 90)?.rollRightDeg).toBeCloseTo(20, 4);
      expect(extractRollFromOrientation(-20, 0, 90)?.rollRightDeg).toBeCloseTo(-20, 4);
      expect(extractRollFromOrientation(20, -35, 90)?.rollRightDeg).toBeCloseTo(20, 4);

      expect(extractRollFromOrientation(-20, 0, 270)?.rollRightDeg).toBeCloseTo(20, 4);
      expect(extractRollFromOrientation(20, 0, 270)?.rollRightDeg).toBeCloseTo(-20, 4);
      expect(extractRollFromOrientation(-20, 0, -90)?.rollRightDeg).toBeCloseTo(20, 4);
      expect(extractRollFromOrientation(20, 0, -90)?.rollRightDeg).toBeCloseTo(-20, 4);
    });

    it('flags screen-down inversion past vertical threshold regardless of screen orientation', () => {
      expect(extractRollFromOrientation(110, 0)?.isInverted).toBe(true);
      expect(extractRollFromOrientation(0, 120)?.isInverted).toBe(true);
      expect(extractRollFromOrientation(30, 0)?.isInverted).toBe(false);
      expect(extractRollFromOrientation(110, 0, 90)?.isInverted).toBe(true);
      expect(extractRollFromOrientation(20, 0, 90)?.isInverted).toBe(false);
      expect(extractRollFromOrientation(0, 120, 270)?.isInverted).toBe(true);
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

    it('auto-downshifts forward gears on 20% brake taps and attenuates reverse while keeping R active', () => {
      expect(resolveGearForSpeedPct(100)).toBe('5');
      expect(resolveGearForSpeedPct(80)).toBe('4');
      expect(resolveGearForSpeedPct(60)).toBe('3');
      expect(resolveGearForSpeedPct(40)).toBe('2');
      expect(resolveGearForSpeedPct(20)).toBe('1');
      expect(resolveGearForSpeedPct(0)).toBeNull();
      expect(resolveGearForSpeedPct(-30)).toBe('R');

      let state = selectDriveGear(INITIAL_MOTION_DRIVE_STATE, '5'); // +100%
      const expectedSteps = [
        { gear: '4', speed: 80 },
        { gear: '3', speed: 60 },
        { gear: '2', speed: 40 },
        { gear: '1', speed: 20 },
        { gear: null, speed: 0 },
      ] as const;

      for (const expected of expectedSteps) {
        state = triggerBrakeStep(state);
        expect(state.activeGear).toBe(expected.gear);
        expect(state.targetSpeedPct).toBe(expected.speed);
        state = advanceSeconds(state, (BRAKE_FULL_STOP_DURATION_MS / 1000) + 0.1);
        expect(state.speedPct).toBe(expected.speed);
        expect(state.brakeRamp).toBeNull();
        expect(state.activeGear).toBe(expected.gear);
      }

      const revTapped1 = triggerBrakeStep(selectDriveGear(INITIAL_MOTION_DRIVE_STATE, 'R'));
      expect(revTapped1.activeGear).toBe('R');
      expect(revTapped1.targetSpeedPct).toBe(-30);
      const revDone1 = advanceSeconds(revTapped1, 0.9);
      expect(revDone1.speedPct).toBe(-30);
      expect(revDone1.activeGear).toBe('R');
      expect(selectDriveGear(revDone1, 'R').speedPct).toBe(-50);

      const revTapped2 = triggerBrakeStep(revDone1);
      expect(revTapped2.activeGear).toBe('R');
      expect(revTapped2.targetSpeedPct).toBe(-10);
      const revDone2 = advanceSeconds(revTapped2, 0.9);
      expect(revDone2.speedPct).toBe(-10);

      const revTapped3 = triggerBrakeStep(revDone2);
      expect(revTapped3.activeGear).toBeNull();
      expect(revTapped3.targetSpeedPct).toBe(0);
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

    it('zeroes steering while screen-down', () => {
      const inverted = stepMotionDrive(
        INITIAL_MOTION_DRIVE_STATE,
        { rollRightDeg: 25, isInverted: true },
        0.05,
      );
      expect(inverted.steerPct).toBe(0);
      expect(inverted.isInverted).toBe(true);
    });
  });
});
