import { describe, it, expect } from 'vitest';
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
import { HeadingHoldController } from './heading-hold.ts';

function firstStepPidNorm(errorDeg: number, dtSec: number): number {
  const alpha = dtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + dtSec);
  const filteredRate = alpha * (errorDeg / dtSec);
  return (
    HEADING_HOLD_KP * errorDeg +
    HEADING_HOLD_KI * errorDeg * dtSec +
    HEADING_HOLD_KD * filteredRate
  );
}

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
        Math.min(HEADING_HOLD_MAX_CORRECTION_NORM, firstStepPidNorm(10, 0.05)),
        6,
      );
      expect(fwdStep.correctionNorm).toBeGreaterThan(0);
    }

    // Re-engage in reverse -> resets integral and derivative and flips correction sign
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
        -Math.min(HEADING_HOLD_MAX_CORRECTION_NORM, firstStepPidNorm(10, 0.05)),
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

    // Immediate PID correction on first frame without waiting HEADING_HOLD_SETTLE_MS
    const step = ctrl.update(1050, 32, 1050, 0.4);
    expect(step && 'correctionNorm' in step).toBe(true);
    if (step && 'correctionNorm' in step) {
      expect(step.correctionNorm).toBeCloseTo(
        Math.min(HEADING_HOLD_MAX_CORRECTION_NORM, firstStepPidNorm(10, 0.05)),
        6,
      );
    }
  });

  it('ignores proportional correction inside deadband and gates integral at standstill', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, 1, 0);

    // Within ±HEADING_HOLD_DEADBAND_DEG -> P = 0, D = 0, and integral stays 0
    const inside = ctrl.update(1100, -HEADING_HOLD_DEADBAND_DEG, 1100, 0.5);
    expect(inside).toEqual({ correctionNorm: 0 });

    // Below HEADING_HOLD_MIN_SPEED_MPS -> P responds to error, I and D stay 0
    const lowSpeed = ctrl.update(2100, -10, 2100, HEADING_HOLD_MIN_SPEED_MPS - 0.01);
    expect(lowSpeed).toEqual({ correctionNorm: HEADING_HOLD_KP * 10 });

    // Same error with speed >= HEADING_HOLD_MIN_SPEED_MPS builds steady-bias integral up to cap
    let lastNorm = 0;
    for (let t = 2200; t <= 15000; t += 100) {
      const res = ctrl.update(t, -10, t, 0.5);
      expect(res && 'correctionNorm' in res).toBe(true);
      if (res && 'correctionNorm' in res) {
        expect(res.correctionNorm).toBeLessThanOrEqual(HEADING_HOLD_MAX_CORRECTION_NORM);
        lastNorm = res.correctionNorm;
      }
    }
    expect(lastNorm).toBe(HEADING_HOLD_MAX_CORRECTION_NORM);

    // Returning steadily inside deadband drops P and keeps output bounded without growing integral
    const settled = ctrl.update(16000, -0.5, 16000, 0.5);
    const settled2 = ctrl.update(16500, -0.5, 16500, 0.5);
    expect(settled && 'correctionNorm' in settled).toBe(true);
    expect(settled2 && 'correctionNorm' in settled2).toBe(true);
    if (settled2 && 'correctionNorm' in settled2) {
      expect(settled2.correctionNorm).toBeLessThan(HEADING_HOLD_MAX_CORRECTION_NORM);
    }
  });

  it('applies derivative yaw-rate damping when heading swings back toward reference in forward and reverse', () => {
    for (const dir of [1, -1] as const) {
      const ctrl = new HeadingHoldController();
      ctrl.engage(1000, dir, 0);

      // Build error at -10° (error = +10)
      const peak = ctrl.update(1100, -10, 1100, dir * 0.5);
      expect(peak && 'correctionNorm' in peak).toBe(true);
      // Hold steady briefly so derivative decays near zero
      const steady = ctrl.update(2000, -10, 2000, dir * 0.5);
      expect(steady && 'correctionNorm' in steady).toBe(true);

      // Swing rapidly back toward reference (-10 -> -4 in 100 ms -> rate = -60°/s)
      const returning = ctrl.update(2100, -4, 2100, dir * 0.5);
      expect(returning && 'correctionNorm' in returning).toBe(true);
      if (returning && 'correctionNorm' in returning && steady && 'correctionNorm' in steady) {
        // Damping reduces magnitude sharply—even countering below P+I—before crossing 0
        expect(Math.abs(returning.correctionNorm)).toBeLessThan(Math.abs(steady.correctionNorm));
        expect(dir * returning.correctionNorm).toBeLessThan(HEADING_HOLD_KP * 4 + 0.05);
      }
    }
  });

  it('freezes integral windup while saturated in the error direction', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, 1, 0);

    // Drive far into positive saturation (error = +25 -> P = 0.75 > 0.5 cap)
    for (let t = 1100; t <= 4000; t += 100) {
      const res = ctrl.update(t, -25, t, 0.5);
      expect(res).toEqual({ correctionNorm: HEADING_HOLD_MAX_CORRECTION_NORM });
    }

    // Because integral did not wind up while saturated, dropping back to a small error responds immediately
    const recovered = ctrl.update(4100, -2, 4100, 0.5);
    expect(recovered && 'correctionNorm' in recovered).toBe(true);
    if (recovered && 'correctionNorm' in recovered) {
      expect(recovered.correctionNorm).toBeLessThan(0.2);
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

  it('keeps yaw-rate damping smooth when unchanged-heading orientation updates arrive between 1° steps', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, -1, 5);

    // Steady reverse drift of -10°/s (1° step every 100 ms) with unchanged-heading pitch/roll frames every 50 ms
    const sampleTimes: Array<[number, number]> = [
      [1050, 5],
      [1100, 4],
      [1150, 4],
      [1200, 3],
      [1250, 3],
      [1300, 2],
      [1350, 2],
      [1400, 1],
    ];
    let prevCorr = 0;
    const deltasAfterOutside: number[] = [];
    for (const [t, hdg] of sampleTimes) {
      const res = ctrl.update(t, hdg, t, -0.6);
      expect(res && 'correctionNorm' in res).toBe(true);
      if (res && 'correctionNorm' in res) {
        if (t >= 1200) {
          // Reverse CCW drift -> negative steering correction; unchanged frames at 1250 & 1350 must NOT bounce positive
          expect(res.correctionNorm).toBeLessThan(0);
          deltasAfterOutside.push(res.correctionNorm - prevCorr);
        }
        prevCorr = res.correctionNorm;
      }
    }
    // Every unchanged-heading frame after outside deadband stays non-sawtoothing (never jumps back toward 0)
    expect(deltasAfterOutside[1]).toBeLessThanOrEqual(0); // 1250 (unchanged at hdg=3)
    expect(deltasAfterOutside[3]).toBeLessThanOrEqual(0); // 1350 (unchanged at hdg=2)
  });

  it('keeps derivative damping active across ±1° during a fast swing and clears it once settled below 3°/s', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, -1, 5);

    // Drift out to +1° (err=+4) and hold briefly so outward rate decays before swinging rapidly back across ref=5°
    ctrl.update(1100, 1, 1100, -0.6);
    for (let t = 1200; t <= 1800; t += 100) {
      ctrl.update(t, 1, t, -0.6);
    }
    ctrl.update(1900, 3, 1900, -0.6);
    const enterBand = ctrl.update(1950, 4, 1950, -0.6); // err = +1 (inside ±1°), fast return rate
    const atRef = ctrl.update(2000, 5, 2000, -0.6); // err = 0 (both prev & cur inside ±1°)
    const pastRef = ctrl.update(2050, 6, 2050, -0.6); // err = -1

    expect(enterBand && 'correctionNorm' in enterBand).toBe(true);
    expect(atRef && 'correctionNorm' in atRef).toBe(true);
    expect(pastRef && 'correctionNorm' in pastRef).toBe(true);
    if (
      enterBand && 'correctionNorm' in enterBand &&
      atRef && 'correctionNorm' in atRef &&
      pastRef && 'correctionNorm' in pastRef
    ) {
      // Derivative damping keeps reverse steering positive (counter-steering right) right across ref=5°
      expect(enterBand.correctionNorm).toBeGreaterThan(0.05);
      expect(atRef.correctionNorm).toBeGreaterThan(0.05);
      expect(pastRef.correctionNorm).toBeGreaterThan(0.05);
    }

    // Hold steadily at ref=5° until quiet interval drops rate bound below 3°/s -> clears outsideDeadband
    let finalCorr = 1;
    for (let t = 2100; t <= 2900; t += 100) {
      const res = ctrl.update(t, 5, t, -0.6);
      expect(res && 'correctionNorm' in res).toBe(true);
      if (res && 'correctionNorm' in res) {
        finalCorr = res.correctionNorm;
      }
    }
    // Small settled ±1° chatter inside deadband now applies zero derivative damping
    const chatter = ctrl.update(3000, 4, 3000, -0.6);
    expect(chatter && 'correctionNorm' in chatter).toBe(true);
    if (chatter && 'correctionNorm' in chatter) {
      expect(chatter.correctionNorm).toBeCloseTo(finalCorr, 6);
    }
  });

  it('applies no derivative damping for settled on-course chatter that stays inside ±1°', () => {
    const ctrl = new HeadingHoldController();
    ctrl.engage(1000, 1, 0);

    const sequence: Array<[number, number]> = [
      [1050, 1],
      [1100, 0],
      [1150, -1],
      [1200, 0],
      [1250, 1],
    ];
    for (const [t, hdg] of sequence) {
      expect(ctrl.update(t, hdg, t, 0.5)).toEqual({ correctionNorm: 0 });
    }
  });
});
