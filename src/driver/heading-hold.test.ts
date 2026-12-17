import { describe, it, expect } from 'vitest';
import {
  HEADING_HOLD_DEADBAND_DEG,
  HEADING_HOLD_IMU_STALE_MS,
  HEADING_HOLD_KI,
  HEADING_HOLD_KP,
  HEADING_HOLD_MAX_CORRECTION_NORM,
  HEADING_HOLD_MIN_SPEED_MPS,
  HEADING_HOLD_SETTLE_MS,
} from '../core/constants.ts';
import { HeadingHoldController } from './heading-hold.ts';

describe('HeadingHoldController (src/driver/heading-hold.ts)', () => {
  it('waits HEADING_HOLD_SETTLE_MS before locking reference and outputs forward/reverse direction signs', () => {
    const ctrl = new HeadingHoldController();
    expect(ctrl.isEngaged()).toBe(false);
    expect(ctrl.getStatus()).toBeNull();
    expect(ctrl.update(1000, 10, 1000, 0.5)).toBeNull();

    ctrl.engage(1000, 1);
    expect(ctrl.isEngaged()).toBe(true);
    expect(ctrl.hasReference()).toBe(false);
    expect(ctrl.getDirectionSign()).toBe(1);
    expect(ctrl.getStatus()).toBeNull();

    // During settle window -> returns null without locking
    expect(ctrl.update(1000 + HEADING_HOLD_SETTLE_MS - 1, 5, 1200, 0.3)).toBeNull();
    expect(ctrl.hasReference()).toBe(false);

    // At settle boundary -> locks live heading as reference
    const lockRes = ctrl.update(1000 + HEADING_HOLD_SETTLE_MS, 15, 1300, 0.3);
    expect(lockRes).toEqual({ correctionNorm: 0, lockedNow: true });
    expect(ctrl.hasReference()).toBe(true);
    expect(ctrl.getStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 15,
      errorDeg: 0,
      correctionNorm: 0,
    });

    // Forward motion + CCW drift (15 -> 5, error = +10) -> steers right (+norm)
    const fwdStep = ctrl.update(1350, 5, 1350, 0.5);
    expect(fwdStep).toEqual({
      correctionNorm: expect.any(Number),
    });
    if (fwdStep && 'correctionNorm' in fwdStep) {
      expect(fwdStep.correctionNorm).toBeCloseTo(
        HEADING_HOLD_KP * 10 + HEADING_HOLD_KI * 10 * 0.05,
        6,
      );
      expect(fwdStep.correctionNorm).toBeGreaterThan(0);
    }

    // Re-engage in reverse -> resets integral and flips correction sign for identical CCW drift
    ctrl.engage(2000, -1);
    expect(ctrl.getDirectionSign()).toBe(-1);
    expect(ctrl.update(2000 + HEADING_HOLD_SETTLE_MS, 15, 2300, -0.4)).toEqual({
      correctionNorm: 0,
      lockedNow: true,
    });
    const revStep = ctrl.update(2350, 5, 2350, -0.4);
    expect(revStep).toEqual({
      correctionNorm: expect.any(Number),
    });
    if (revStep && 'correctionNorm' in revStep) {
      expect(revStep.correctionNorm).toBeCloseTo(
        -(HEADING_HOLD_KP * 10 + HEADING_HOLD_KI * 10 * 0.05),
        6,
      );
      expect(revStep.correctionNorm).toBeLessThan(0);
    }

    ctrl.reset();
    expect(ctrl.isEngaged()).toBe(false);
    expect(ctrl.getStatus()).toBeNull();
  });

  it('supports immediate reference lock for 1-meter speed calibration', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, 1, 42);
    expect(ctrl.hasReference()).toBe(true);
    expect(ctrl.getStatus()).toEqual({
      active: true,
      referenceHeadingDeg: 42,
      errorDeg: 0,
      correctionNorm: 0,
    });

    // Immediate correction on first frame without waiting HEADING_HOLD_SETTLE_MS
    const step = ctrl.update(1050, 32, 1050, 0.4);
    expect(step).toEqual({
      correctionNorm: HEADING_HOLD_KP * 10 + HEADING_HOLD_KI * 10 * 0.05,
    });
  });

  it('ignores proportional correction inside deadband and gates integral at standstill', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, 1, 0);

    // Within ±HEADING_HOLD_DEADBAND_DEG -> P = 0 and integral stays 0
    const inside = ctrl.update(1100, -HEADING_HOLD_DEADBAND_DEG, 1100, 0.5);
    expect(inside).toEqual({ correctionNorm: 0 });

    // Below HEADING_HOLD_MIN_SPEED_MPS -> P responds to error, integral does not wind up
    const lowSpeed = ctrl.update(2100, -10, 2100, HEADING_HOLD_MIN_SPEED_MPS - 0.01);
    expect(lowSpeed).toEqual({ correctionNorm: HEADING_HOLD_KP * 10 });

    // Same error with speed >= HEADING_HOLD_MIN_SPEED_MPS builds steady-bias integral up to cap
    let lastNorm = 0;
    for (let t = 2200; t <= 10000; t += 100) {
      const res = ctrl.update(t, -10, t, 0.5);
      expect(res && 'correctionNorm' in res).toBe(true);
      if (res && 'correctionNorm' in res) {
        expect(res.correctionNorm).toBeLessThanOrEqual(HEADING_HOLD_MAX_CORRECTION_NORM);
        lastNorm = res.correctionNorm;
      }
    }
    expect(lastNorm).toBe(HEADING_HOLD_MAX_CORRECTION_NORM);

    // Returning inside deadband drops P while holding converged integral without growing further
    const settled = ctrl.update(10100, -0.5, 10100, 0.5);
    const settled2 = ctrl.update(10500, -0.5, 10500, 0.5);
    expect(settled).toEqual(settled2);
    if (settled && 'correctionNorm' in settled) {
      expect(settled.correctionNorm).toBe(HEADING_HOLD_MAX_CORRECTION_NORM);
    }
  });

  it('reports stale IMU when heading is null or older than HEADING_HOLD_IMU_STALE_MS', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, 1, 0);

    expect(ctrl.update(1100, null, null, 0.5)).toEqual({ stale: true });
    expect(ctrl.update(1500, 0, 1500 - HEADING_HOLD_IMU_STALE_MS - 1, 0.5)).toEqual({
      stale: true,
    });
    expect(ctrl.update(1500, 0, 1500 - HEADING_HOLD_IMU_STALE_MS, 0.5)).toEqual({
      correctionNorm: 0,
    });
  });

  it('flags diverging runaway only when saturated and error keeps growing past threshold', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, 1, 0);

    // Error grows 20 -> 45 -> 51 (threshold = 3 * 0.5 / 0.03 = 50°)
    const step1 = ctrl.update(1100, -20, 1100, 0.5);
    expect(step1).toEqual({ correctionNorm: HEADING_HOLD_MAX_CORRECTION_NORM });

    const step2 = ctrl.update(1200, -45, 1200, 0.5);
    expect(step2).toEqual({ correctionNorm: HEADING_HOLD_MAX_CORRECTION_NORM });

    // Error at 52° while improving from 55° would not trigger, whereas growing past 50° does
    const step3 = ctrl.update(1300, -51, 1300, 0.5);
    expect(step3).toEqual({ diverging: true });
  });
});
