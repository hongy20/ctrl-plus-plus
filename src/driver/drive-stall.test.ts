import { describe, it, expect } from 'vitest';
import {
  DRIVE_ACC_TIME_MS,
  DRIVE_STALL_GRACE_MS,
  DRIVE_STALL_SPEED_MPS,
  DRIVE_STALL_WINDOW_MS,
} from '../core/constants.ts';
import { DriveStallMonitor } from './drive-stall.ts';
import { IDLE_ZERO_TIMEOUT_MS } from './telemetry.ts';

describe('DriveStallMonitor (src/driver/drive-stall.ts)', () => {
  it('exports tuned drive stall constants matching 42124 traces', () => {
    expect(DRIVE_STALL_SPEED_MPS).toBe(0.03);
    expect(DRIVE_STALL_WINDOW_MS).toBe(400);
    expect(DRIVE_STALL_GRACE_MS).toBe(DRIVE_ACC_TIME_MS);
    expect(IDLE_ZERO_TIMEOUT_MS).toBe(300);
  });

  it('flags a stall after consecutive fresh below-threshold frames exceed the window post-grace', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.12, 1000);

    // Cruising normally past grace period
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0.12, frameAtMs: 3200 }),
    ).toBe(false);

    // Hits obstacle; small gear creep (0.017 m/s < 0.03 m/s) starts stall window at 3400 ms
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0.017, frameAtMs: 3400 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0.012, frameAtMs: 3600 }),
    ).toBe(false);
    // Elapsed = 3800 - 3400 = 400 ms -> triggers stall
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0, frameAtMs: 3800 }),
    ).toBe(true);
  });

  it('supports negative/reverse commanded speeds and ignores bounce-back until wheels settle', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(-0.24, 0);

    // Brief bounce-back above threshold (0.05 m/s) clears window
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 2200 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0.05, frameAtMs: 2350 }),
    ).toBe(false);

    // Wheels settle below threshold at 2450 -> needs fresh 400 ms ending at 2850
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 2450 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: -0.01, frameAtMs: 2650 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 2850 }),
    ).toBe(true);
  });

  it('suppresses stall detection during grace period from standstill and on reversal, but not same-direction changes', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.12, 1000);

    // Inside [1000, 3000) grace window even with zero measured speed
    for (let t = 1200; t <= 2800; t += 200) {
      expect(
        monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.12, measuredSpeedMps: 0, frameAtMs: t }),
      ).toBe(false);
    }

    // Same-direction speed adjustment at t=3100 does NOT restart grace period
    monitor.onCommandedSpeed(0.24, 3100);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.24, measuredSpeedMps: 0, frameAtMs: 3200 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.24, measuredSpeedMps: 0, frameAtMs: 3400 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.24, measuredSpeedMps: 0, frameAtMs: 3600 }),
    ).toBe(true);

    // Reversing direction (+ -> -) DOES restart grace period
    monitor.onCommandedSpeed(-0.24, 3700);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 3900 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: -0.24, measuredSpeedMps: 0, frameAtMs: 4500 }),
    ).toBe(false);
  });

  it('never flags when commanded speed is 0 or state is not DRIVING', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.2, 0);

    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2100 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'READY', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2500 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'CALIBRATING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2700 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0, measuredSpeedMps: 0, frameAtMs: 2900 }),
    ).toBe(false);

    // Window was reset by non-DRIVING / 0-command evaluations -> requires full 400ms again
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3100 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3300 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3500 }),
    ).toBe(true);
  });

  it('resets the stall window across >= IDLE_ZERO_TIMEOUT_MS gaps and rejects duplicate/stale frames', () => {
    const monitor = new DriveStallMonitor();
    monitor.onCommandedSpeed(0.2, 0);

    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2100 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2300 }),
    ).toBe(false);
    // Duplicate timestamp does not advance
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2300 }),
    ).toBe(false);

    // Gap >= 300 ms expires stale window
    monitor.expireStale(2600);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2650 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 2850 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 3050 }),
    ).toBe(true);

    // Direct gap check even without expireStale() resets window
    monitor.reset();
    monitor.onCommandedSpeed(0.2, 5000);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7100 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7400 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7600 }),
    ).toBe(false);
    expect(
      monitor.evaluate({ state: 'DRIVING', commandedSpeedMps: 0.2, measuredSpeedMps: 0, frameAtMs: 7800 }),
    ).toBe(true);
  });
});
