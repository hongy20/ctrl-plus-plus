import { describe, it, expect } from 'vitest';
import {
  DRIVE_ACC_TIME_MS,
  DRIVE_STALL_ACTIVE_SPEED_MPS,
  DRIVE_STALL_GRACE_MS,
  DRIVE_STALL_SPEED_MPS,
  DRIVE_STALL_WINDOW_MS,
  STANDARD_GRAVITY_MPS2,
} from '../core/constants.ts';
import { DRIVE_STALL_REASONS, DriveStallMonitor } from './drive-stall.ts';
import { IDLE_ZERO_TIMEOUT_MS } from './telemetry.ts';

describe('DriveStallMonitor (src/driver/drive-stall.ts)', () => {
  it('exports tuned drive stall constants matching 42124 traces', () => {
    expect(DRIVE_STALL_SPEED_MPS).toBe(0.03);
    expect(DRIVE_STALL_WINDOW_MS).toBe(400);
    expect(DRIVE_STALL_GRACE_MS).toBe(DRIVE_ACC_TIME_MS);
    expect(DRIVE_STALL_ACTIVE_SPEED_MPS).toBe(0.08);
    expect(IDLE_ZERO_TIMEOUT_MS).toBe(300);
    expect(DRIVE_STALL_REASONS).toEqual([
      'encoder_lock',
      'turn_slip',
      'launch_slip',
      'impact_slip',
    ]);
  });

  it('flags a stall after consecutive fresh below-threshold frames exceed the window post-grace', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.12, 1000);

    // Cruising normally past grace period
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0.12, frameAtMs: 3200 }),
    ).toBeNull();

    // Hits obstacle; small gear creep (0.017 m/s < 0.03 m/s) starts stall window at 3400 ms
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0.017, frameAtMs: 3400 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0.012, frameAtMs: 3600 }),
    ).toBeNull();
    // Elapsed = 3800 - 3400 = 400 ms -> triggers stall
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0, frameAtMs: 3800 }),
    ).toBe('encoder_lock');
  });

  it('supports negative/reverse commanded speeds and ignores bounce-back until wheels settle', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(-0.24, 0);

    // Brief bounce-back above threshold (0.05 m/s) clears window
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 2200 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0.05, frameAtMs: 2350 }),
    ).toBeNull();

    // Wheels settle below threshold at 2450 -> needs fresh 400 ms ending at 2850
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 2450 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: -0.01, frameAtMs: 2650 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 2850 }),
    ).toBe('encoder_lock');
  });

  it('suppresses stall detection during grace period from standstill and on reversal, but not same-direction changes', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.12, 1000);

    // Inside [1000, 3000) grace window even with zero measured speed
    for (let t = 1200; t <= 2800; t += 200) {
      expect(
        monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0, frameAtMs: t }),
      ).toBeNull();
    }

    // Same-direction speed adjustment at t=3100 does NOT restart grace period
    monitor.onCommandedSpeed(0.24, 3100);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.24, measuredSpeedMps: 0, frameAtMs: 3200 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.24, measuredSpeedMps: 0, frameAtMs: 3400 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.24, measuredSpeedMps: 0, frameAtMs: 3600 }),
    ).toBe('encoder_lock');

    // Reversing direction (+ -> -) DOES restart grace period
    monitor.onCommandedSpeed(-0.24, 3700);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 3900 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 4500 }),
    ).toBeNull();
  });

  it('ends startup and reversal grace early once measured wheel speed reaches 0.08 m/s in target direction', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.4, 1000);

    // Sub-threshold creep (0.07 m/s < 0.08 m/s) keeps grace armed
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.4, measuredSpeedMps: 0.07, frameAtMs: 1300 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.4, measuredSpeedMps: 0, frameAtMs: 1500 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.4, measuredSpeedMps: 0, frameAtMs: 1950 }),
    ).toBeNull();

    // Reaching active speed (0.08 m/s) ends grace early; lockup triggers well before t=3000
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.4, measuredSpeedMps: 0.08, frameAtMs: 2000 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.4, measuredSpeedMps: 0, frameAtMs: 2100 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.4, measuredSpeedMps: 0, frameAtMs: 2300 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.4, measuredSpeedMps: 0, frameAtMs: 2500 }),
    ).toBe('encoder_lock');

    // Reversal: opposite-direction coasting (-0.25 while commanding +0.4) does NOT clear grace
    monitor.onCommandedSpeed(-0.4, 3000);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.4, measuredSpeedMps: 0.25, frameAtMs: 3100 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.4, measuredSpeedMps: 0, frameAtMs: 3300 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.4, measuredSpeedMps: 0, frameAtMs: 3750 }),
    ).toBeNull();

    // Once reverse speed hits -0.10 m/s, grace clears early and lockup fires at 4300 (< 5000)
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.4, measuredSpeedMps: -0.1, frameAtMs: 3800 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.4, measuredSpeedMps: 0, frameAtMs: 3900 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.4, measuredSpeedMps: 0, frameAtMs: 4100 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.4, measuredSpeedMps: 0, frameAtMs: 4300 }),
    ).toBe('encoder_lock');
  });

  it('never flags when commanded speed is 0 or state is not DRIVING', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.2, 0);

    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2100 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'READY', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2500 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'CALIBRATING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2700 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0, measuredSpeedMps: 0, frameAtMs: 2900 }),
    ).toBeNull();

    // Window was reset by non-DRIVING / 0-command evaluations -> requires full 400ms again
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3100 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3300 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3500 }),
    ).toBe('encoder_lock');
  });

  it('resets the stall window across >= IDLE_ZERO_TIMEOUT_MS gaps and rejects duplicate/stale frames', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.2, 0);

    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2100 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2300 }),
    ).toBeNull();
    // Duplicate timestamp does not advance
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2300 }),
    ).toBeNull();

    // Gap >= 300 ms expires stale window
    monitor.expireStale(2600);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2650 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2850 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3050 }),
    ).toBe('encoder_lock');

    // Direct gap check even without expireStale() resets window
    monitor.reset();
    monitor.onCommandedSpeed(0.2, 5000);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7100 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7400 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7600 }),
    ).toBeNull();
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7800 }),
    ).toBe('encoder_lock');
  });

  it('detects turn_slip across forward/reverse and left/right turns while ignoring healthy turns, brief slips, straight driving, and stale heading', () => {
    const monitor = new DriveStallMonitor();

    // 1. Forward right turn blocked: +v * +steer expects +heading rotation; flat heading triggers turn_slip at 700 ms
    monitor.onCommandedSpeed(0.4, 0);
    let t = 500;
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.4,
        measuredSpeedMps: 0.4,
        frameAtMs: t,
        actualSteerNorm: 0.6,
        headingDeg: 10,
        headingUpdatedAtMs: t,
      }),
    ).toBeNull();

    for (let i = 1; i <= 6; i += 1) {
      t += 100;
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.4,
          measuredSpeedMps: 0.4,
          frameAtMs: t,
          actualSteerNorm: 0.6,
          headingDeg: 10,
          headingUpdatedAtMs: t,
        }),
      ).toBeNull();
    }
    t += 100; // elapsed = 700 ms, expected = 80 * 0.4 * 0.6 * 0.7 = 13.44°
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.4,
        measuredSpeedMps: 0.4,
        frameAtMs: t,
        actualSteerNorm: 0.6,
        headingDeg: 10,
        headingUpdatedAtMs: t,
      }),
    ).toBe('turn_slip');

    // 2. Reverse right turn blocked: -v * +steer expects -heading rotation; wrong-way/flat heading triggers turn_slip
    monitor.reset();
    monitor.onCommandedSpeed(-0.4, 0);
    t = 500;
    for (let i = 0; i < 7; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: -0.4,
          measuredSpeedMps: -0.4,
          frameAtMs: t,
          actualSteerNorm: 0.6,
          headingDeg: 20 + i, // drifting wrong way (+yaw instead of -yaw)
          headingUpdatedAtMs: t,
        }),
      ).toBeNull();
      t += 100;
    }
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: -0.4,
        measuredSpeedMps: -0.4,
        frameAtMs: t,
        actualSteerNorm: 0.6,
        headingDeg: 27,
        headingUpdatedAtMs: t,
      }),
    ).toBe('turn_slip');

    // 3. Healthy forward left turn (expected -yaw) resets rolling window continuously
    monitor.reset();
    monitor.onCommandedSpeed(0.4, 0);
    t = 500;
    for (let i = 0; i < 15; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.4,
          measuredSpeedMps: 0.4,
          frameAtMs: t,
          actualSteerNorm: -0.6,
          headingDeg: -i * 2,
          headingUpdatedAtMs: t,
        }),
      ).toBeNull();
      t += 100;
    }

    // 4. Brief 200 ms slip (door frame) followed by resumed rotation never triggers turn_slip
    monitor.reset();
    monitor.onCommandedSpeed(0.4, 0);
    t = 500;
    const headings = [0, 0, 0, 3, 6, 9, 12, 15, 18];
    for (const h of headings) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.4,
          measuredSpeedMps: 0.4,
          frameAtMs: t,
          actualSteerNorm: 0.6,
          headingDeg: h,
          headingUpdatedAtMs: t,
        }),
      ).toBeNull();
      t += 100;
    }

    // 5. Straight steering (|steer| < 0.22) and stale/missing heading fall back cleanly
    monitor.reset();
    monitor.onCommandedSpeed(0.4, 0);
    t = 500;
    for (let i = 0; i < 12; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.4,
          measuredSpeedMps: 0.4,
          frameAtMs: t,
          actualSteerNorm: 0.15,
          headingDeg: 0,
          headingUpdatedAtMs: t,
        }),
      ).toBeNull();
      t += 100;
    }
    for (let i = 0; i < 12; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.4,
          measuredSpeedMps: 0.4,
          frameAtMs: t,
          actualSteerNorm: 0.8,
          headingDeg: 0,
          headingUpdatedAtMs: t - 350, // stale >= 300 ms
        }),
      ).toBeNull();
      t += 100;
    }
  });

  it('detects launch_slip with pitch gravity compensation across forward and reverse while exempting normal launches and pivots', () => {
    const gFwd = (pitchDeg: number) => -Math.sin((pitchDeg * Math.PI) / 180) * STANDARD_GRAVITY_MPS2;
    const monitor = new DriveStallMonitor();

    // 1. Pinned forward launch on 42124 resting pitch (+7°): wheels spin up to 0.35 m/s while linear accel ≈ 0
    monitor.onCommandedSpeed(0.5, 0);
    let t = 100;
    for (let i = 0; i < 7; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.5,
          measuredSpeedMps: 0.35,
          frameAtMs: t,
          headingDeg: 0,
          headingUpdatedAtMs: t,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: t,
        }),
      ).toBeNull();
      t += 100;
    }
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.35,
        frameAtMs: t, // elapsed above 0.20 m/s = 700 ms (window started at t=100 -> 800 ms)
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      }),
    ).toBeNull();
    t += 100;
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.35,
        frameAtMs: t, // elapsed = 800 ms >= 750 ms
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      }),
    ).toBe('launch_slip');

    // 2. Reverse launch with 42124 squat (+7° -> +11°): pitch compensation cancels gravity leak -> trips launch_slip when pinned
    monitor.reset();
    monitor.onCommandedSpeed(-0.5, 0);
    t = 100;
    for (let i = 0; i < 9; i += 1) {
      const pitch = i < 2 ? 7 : 11;
      const res = monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: -0.5,
        measuredSpeedMps: -0.35,
        frameAtMs: t,
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, pitch, 0],
        accelMps2Tuple: [gFwd(pitch), 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      });
      if (i < 8) {
        expect(res).toBeNull();
      } else {
        expect(res).toBe('launch_slip');
      }
      t += 100;
    }

    // 3. Normal accelerated launch (0 -> 0.08 -> 0.40 m/s with +0.8 m/s² accel) clears launchPending so steady cruise never trips
    monitor.reset();
    monitor.onCommandedSpeed(0.5, 0);
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.05,
        frameAtMs: 100,
        headingDeg: 0,
        headingUpdatedAtMs: 100,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7) + 0.8, 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: 100,
      }),
    ).toBeNull();
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.25,
        frameAtMs: 250,
        headingDeg: 0,
        headingUpdatedAtMs: 250,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7) + 0.8, 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: 250,
      }),
    ).toBeNull();
    for (let i = 0; i < 20; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.5,
          measuredSpeedMps: 0.4,
          frameAtMs: 350 + i * 100,
          headingDeg: 0,
          headingUpdatedAtMs: 350 + i * 100,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: 350 + i * 100,
        }),
      ).toBeNull();
    }

    // 4. Chassis pivot (>= 5° heading change during launch) exempts launch_slip
    monitor.reset();
    monitor.onCommandedSpeed(0.5, 0);
    for (let i = 0; i < 12; i += 1) {
      const ts = 100 + i * 100;
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.5,
          measuredSpeedMps: 0.35,
          frameAtMs: ts,
          headingDeg: i === 0 ? 0 : 6,
          headingUpdatedAtMs: ts,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: ts,
        }),
      ).toBeNull();
    }
  });

  it('detects impact_slip on unrecovered collision decel and rejects door-frame re-acceleration, wheel slowdown, throttle reduction, and stale accel', () => {
    const gFwd = (pitchDeg: number) => -Math.sin((pitchDeg * Math.PI) / 180) * STANDARD_GRAVITY_MPS2;
    const monitor = new DriveStallMonitor();

    const warmCruise = (cmd: number, speed: number, startMs: number, count = 6, bias = 0) => {
      for (let i = 0; i < count; i += 1) {
        const ts = startMs + i * 100;
        expect(
          monitor.evaluate({
            state: 'DRIVING',
            commandedSpeedMps: cmd,
            measuredSpeedMps: speed,
            frameAtMs: ts,
            headingDeg: 0,
            headingUpdatedAtMs: ts,
            orientationRawAxes: [0, 7, 0],
            accelMps2Tuple: [
              gFwd(7) + bias + (i < 3 ? Math.sign(cmd) * 0.8 : 0),
              0,
              STANDARD_GRAVITY_MPS2,
            ],
            accelUpdatedAtMs: ts,
          }),
        ).toBeNull();
      }
    };

    // 1. Forward straight-on impact burnout with steady residual slope bias (+0.3 m/s²)
    monitor.onCommandedSpeed(0.5, 0);
    warmCruise(0.5, 0.4, 100, 8, 0.3);
    // Sharp opposing deceleration (-2.5 m/s² for 100 ms => loss = 0.25 m/s >= max(0.14, 0.18))
    let t = 900;
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.4,
        frameAtMs: t,
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7) + 0.3 - 2.5, 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      }),
    ).toBeNull();
    // Wheels keep spinning with no recovery across 450 ms
    for (let i = 0; i < 4; i += 1) {
      t += 100;
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.5,
          measuredSpeedMps: 0.4,
          frameAtMs: t,
          headingDeg: 0,
          headingUpdatedAtMs: t,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7) + 0.3, 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: t,
        }),
      ).toBeNull();
    }
    t += 100; // elapsed = 500 ms >= 450 ms
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.4,
        frameAtMs: t,
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7) + 0.3, 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      }),
    ).toBe('impact_slip');

    // 2. Reverse impact burnout
    monitor.reset();
    monitor.onCommandedSpeed(-0.5, 0);
    warmCruise(-0.5, -0.4, 100, 6);
    t = 700;
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: -0.5,
        measuredSpeedMps: -0.4,
        frameAtMs: t,
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7) + 2.5, 0, STANDARD_GRAVITY_MPS2], // opposing reverse motion
        accelUpdatedAtMs: t,
      }),
    ).toBeNull();
    for (let i = 0; i < 4; i += 1) {
      t += 100;
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: -0.5,
          measuredSpeedMps: -0.4,
          frameAtMs: t,
          headingDeg: 0,
          headingUpdatedAtMs: t,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: t,
        }),
      ).toBeNull();
    }
    t += 100;
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: -0.5,
        measuredSpeedMps: -0.4,
        frameAtMs: t,
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      }),
    ).toBe('impact_slip');

    // 3. Door-frame biphasic bump (decel -2.5 m/s² then climb-over re-accel +1.8 m/s²) cancels latch
    monitor.reset();
    monitor.onCommandedSpeed(0.5, 0);
    warmCruise(0.5, 0.4, 100, 6);
    t = 700;
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.4,
        frameAtMs: t,
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7) - 2.5, 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      }),
    ).toBeNull();
    t += 100;
    expect(
      monitor.evaluate({
        state: 'DRIVING',
        commandedSpeedMps: 0.5,
        measuredSpeedMps: 0.4,
        frameAtMs: t,
        headingDeg: 0,
        headingUpdatedAtMs: t,
        orientationRawAxes: [0, 7, 0],
        accelMps2Tuple: [gFwd(7) + 1.8, 0, STANDARD_GRAVITY_MPS2],
        accelUpdatedAtMs: t,
      }),
    ).toBeNull();
    for (let i = 0; i < 6; i += 1) {
      t += 100;
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.5,
          measuredSpeedMps: 0.4,
          frameAtMs: t,
          headingDeg: 0,
          headingUpdatedAtMs: t,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: t,
        }),
      ).toBeNull();
    }

    // 4. Wheel slowdown (< 0.15 m/s) cancels impact latch cleanly
    monitor.reset();
    monitor.onCommandedSpeed(0.5, 0);
    warmCruise(0.5, 0.4, 100, 6);
    monitor.evaluate({
      state: 'DRIVING',
      commandedSpeedMps: 0.5,
      measuredSpeedMps: 0.4,
      frameAtMs: 700,
      headingDeg: 0,
      headingUpdatedAtMs: 700,
      orientationRawAxes: [0, 7, 0],
      accelMps2Tuple: [gFwd(7) - 2.5, 0, STANDARD_GRAVITY_MPS2],
      accelUpdatedAtMs: 700,
    });
    for (let i = 1; i <= 6; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.5,
          measuredSpeedMps: 0.12,
          frameAtMs: 700 + i * 100,
          headingDeg: 0,
          headingUpdatedAtMs: 700 + i * 100,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: 700 + i * 100,
        }),
      ).toBeNull();
    }

    // 5. Commanded speed reduction (braking) clears impact latch
    monitor.reset();
    monitor.onCommandedSpeed(0.5, 0);
    warmCruise(0.5, 0.4, 100, 6);
    monitor.evaluate({
      state: 'DRIVING',
      commandedSpeedMps: 0.5,
      measuredSpeedMps: 0.4,
      frameAtMs: 700,
      headingDeg: 0,
      headingUpdatedAtMs: 700,
      orientationRawAxes: [0, 7, 0],
      accelMps2Tuple: [gFwd(7) - 2.5, 0, STANDARD_GRAVITY_MPS2],
      accelUpdatedAtMs: 700,
    });
    monitor.onCommandedSpeed(0.25, 750);
    for (let i = 1; i <= 6; i += 1) {
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.25,
          measuredSpeedMps: 0.3,
          frameAtMs: 700 + i * 100,
          headingDeg: 0,
          headingUpdatedAtMs: 700 + i * 100,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7), 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: 700 + i * 100,
        }),
      ).toBeNull();
    }

    // 6. Stale accelerometer never triggers launch_slip or impact_slip
    monitor.reset();
    monitor.onCommandedSpeed(0.5, 0);
    for (let i = 0; i < 15; i += 1) {
      const ts = 100 + i * 100;
      expect(
        monitor.evaluate({
          state: 'DRIVING',
          commandedSpeedMps: 0.5,
          measuredSpeedMps: 0.4,
          frameAtMs: ts,
          headingDeg: 0,
          headingUpdatedAtMs: ts,
          orientationRawAxes: [0, 7, 0],
          accelMps2Tuple: [gFwd(7) - 3, 0, STANDARD_GRAVITY_MPS2],
          accelUpdatedAtMs: ts - 350, // stale >= 300 ms
        }),
      ).toBeNull();
    }
  });
});
