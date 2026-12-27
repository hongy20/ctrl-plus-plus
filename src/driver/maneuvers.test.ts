import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  UTURN_LEG_TIMEOUT_MS,
  UTURN_MAX_LEGS,
  UTURN_SPEED_MPS,
  UTURN_STALL_GRACE_MS,
  UTURN_STALL_WINDOW_MS,
  UTURN_STEER_SETTLE_MS,
  UTURN_TICK_MS,
} from '../core/constants.ts';
import type { UTurnDirection } from '../core/contracts.ts';
import { UTurnController } from './maneuvers.ts';

type Op = { kind: 'steer'; norm: number } | { kind: 'drive'; mps: number } | { kind: 'brake' };

/** 1000 encoder degrees per meter keeps leg travel math readable in tests. */
const DEG_PER_METER = 1000;

function createHarness(
  direction: UTurnDirection,
  options: { targetSignedYawDeg?: number; reverseClearanceMeters?: number } = {},
) {
  const ops: Op[] = [];
  const sim = { heading: 0 as number | null, travel: 0 as number | null };
  const driveListeners = new Set<() => void>();
  const imuListeners = new Set<() => void>();
  const controller = new UTurnController({
    direction,
    targetSignedYawDeg: options.targetSignedYawDeg,
    reverseClearanceMeters: options.reverseClearanceMeters,
    getHeadingDeg: () => sim.heading,
    getDriveTravelDeg: () => sim.travel,
    driveDegToMeters: (deg) => Math.abs(deg) / DEG_PER_METER,
    sendDriveSpeed: async (mps) => {
      ops.push({ kind: 'drive', mps });
    },
    sendSteer: async (norm) => {
      ops.push({ kind: 'steer', norm });
    },
    sendBrakeHold: async () => {
      ops.push({ kind: 'brake' });
    },
    subscribeDriveTelemetry: (listener) => {
      driveListeners.add(listener);
      return () => driveListeners.delete(listener);
    },
    subscribeImu: (listener) => {
      imuListeners.add(listener);
      return () => imuListeners.delete(listener);
    },
  });
  const emit = () => {
    for (const l of Array.from(driveListeners)) l();
    for (const l of Array.from(imuListeners)) l();
  };
  return { ops, sim, controller, emit, driveListeners, imuListeners };
}

async function flushMicrotasks(ticks = 30): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

/** Advance time in small steps, applying per-step motion. */
async function drive(
  h: ReturnType<typeof createHarness>,
  ms: number,
  step: (sim: { heading: number | null; travel: number | null }) => void,
): Promise<void> {
  for (let t = 0; t < ms; t += UTURN_TICK_MS) {
    step(h.sim);
    h.emit();
    await vi.advanceTimersByTimeAsync(UTURN_TICK_MS);
  }
}

describe('UTurnController (src/driver/maneuvers.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('completes an open-space left U-turn in a single forward full-left arc, then brakes and centers', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    expect(h.controller.isActive()).toBe(true);
    // Full-left lock first, no drive during the steering settle window
    expect(h.ops).toEqual([{ kind: 'steer', norm: -1 }]);
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    expect(h.ops).toEqual([
      { kind: 'steer', norm: -1 },
      { kind: 'drive', mps: UTURN_SPEED_MPS },
    ]);

    // Counter-clockwise (heading decreasing) 2°/tick with wheels rolling forward
    await drive(h, 3000, (sim) => {
      sim.heading = Math.max(-175, (sim.heading ?? 0) - 2);
      sim.travel = (sim.travel ?? 0) + 3;
    });

    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', direction: 'left', legsUsed: 1 });
    expect(result.turnedDeg).toBeGreaterThanOrEqual(172);
    expect(result.durationMs).toBeGreaterThan(0);
    expect(h.ops.slice(-2)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: 0 }]);
    expect(h.controller.isActive()).toBe(false);
    expect(h.driveListeners.size).toBe(0);
    expect(h.imuListeners.size).toBe(0);
  });

  it('completes an open-space right U-turn steering full right while heading increases clockwise', async () => {
    const h = createHarness('right');
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, 3000, (sim) => {
      sim.heading = Math.min(175, (sim.heading ?? 0) + 2);
      sim.travel = (sim.travel ?? 0) + 3;
    });
    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', direction: 'right', legsUsed: 1 });
    expect(h.ops[0]).toEqual({ kind: 'steer', norm: 1 });
    expect(h.ops[1]).toEqual({ kind: 'drive', mps: UTURN_SPEED_MPS });
  });

  it('reverses on a wall stall despite ±1° encoder chatter and finishes a 2-leg K-turn', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);

    // Leg 1: turn to -95° while rolling forward
    await drive(h, 1000, (sim) => {
      sim.heading = Math.max(-95, (sim.heading ?? 0) - 4);
      sim.travel = (sim.travel ?? 0) + 4;
    });
    expect(h.ops.filter((o) => o.kind === 'brake')).toEqual([]);

    // Wall contact: encoder chatters ±1° without net progress for longer than the stall window
    const wallAt = h.sim.travel ?? 0;
    let flip = 1;
    await drive(h, UTURN_STALL_WINDOW_MS + 100, (sim) => {
      flip = -flip;
      sim.travel = wallAt + flip;
    });
    // Brake, then opposite lock (full right) for the reverse leg
    const afterStall = h.ops.slice(2);
    expect(afterStall[0]).toEqual({ kind: 'brake' });
    expect(afterStall[1]).toEqual({ kind: 'steer', norm: 1 });

    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    expect(h.ops.at(-1)).toEqual({ kind: 'drive', mps: -UTURN_SPEED_MPS });

    // Leg 2 reverse: heading keeps decreasing (nose keeps rotating counter-clockwise)
    await drive(h, 2000, (sim) => {
      sim.heading = Math.max(-175, (sim.heading ?? 0) - 4);
      sim.travel = (sim.travel ?? 0) - 4;
    });
    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', legsUsed: 2 });
    expect(h.ops.slice(-2)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: 0 }]);
  });

  it('treats rollback against the leg drive direction (slope) as a stall', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    // Forward leg rolls steadily backward down a slope: no forward progress
    await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50, (sim) => {
      sim.travel = (sim.travel ?? 0) - 3;
      sim.heading = (sim.heading ?? 0) - 0.5;
    });
    expect(h.ops[2]).toEqual({ kind: 'brake' });
    expect(h.ops[3]).toEqual({ kind: 'steer', norm: 1 });
    h.controller.abort();
    expect((await p).reason).toBe('aborted');
  });

  it('does not flag a stall before the 350 ms grace elapses', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS - 2 * UTURN_TICK_MS, () => undefined);
    expect(h.ops.some((o) => o.kind === 'brake')).toBe(false);
    await drive(h, 3 * UTURN_TICK_MS, () => undefined);
    expect(h.ops.some((o) => o.kind === 'brake')).toBe(true);
    h.controller.abort();
    await p;
  });

  it('aborts as trapped after two consecutive low-progress stalled legs', async () => {
    const h = createHarness('right');
    const p = h.controller.run();
    await flushMicrotasks();
    for (let leg = 0; leg < 2; leg += 1) {
      await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
      await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50, (sim) => {
        sim.heading = (sim.heading ?? 0) + 0.05; // < 5° per leg
      });
    }
    const result = await p;
    expect(result).toMatchObject({ completed: false, reason: 'trapped', legsUsed: 2 });
    expect(h.ops.filter((o) => o.kind === 'drive')).toHaveLength(2);
    expect(h.ops.slice(-2)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: 0 }]);
  });

  it('resets the trapped counter when a stalled leg still makes progress', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    // Leg 1: low-progress stall
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50, () => undefined);
    // Leg 2: makes 20° of yaw then stalls
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, 200, (sim) => {
      sim.heading = (sim.heading ?? 0) - 2;
      sim.travel = (sim.travel ?? 0) - 10;
    });
    await drive(h, UTURN_STALL_WINDOW_MS + 50, () => undefined);
    // Leg 3: low-progress stall again -> counter is only 1, keeps going
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50, () => undefined);
    expect(h.controller.isActive()).toBe(true);
    expect(h.ops.filter((o) => o.kind === 'drive')).toHaveLength(3);
    h.controller.abort();
    expect((await p).reason).toBe('aborted');
  });

  it('switches legs on the 0.6 m travel cap and stops cleanly at the 7-leg limit', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    for (let leg = 1; leg <= UTURN_MAX_LEGS; leg += 1) {
      await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
      const dir = leg % 2 === 1 ? 1 : -1;
      // 10° per leg, 0.6 m travel reached in 30 ticks
      await drive(h, 31 * UTURN_TICK_MS, (sim) => {
        sim.heading = (sim.heading ?? 0) - 10 / 30;
        sim.travel = (sim.travel ?? 0) + dir * 20;
      });
    }
    const result = await p;
    expect(result).toMatchObject({ completed: false, reason: 'max_legs', legsUsed: UTURN_MAX_LEGS });
    const drives = h.ops.filter((o) => o.kind === 'drive').map((o) => (o as { mps: number }).mps);
    expect(drives).toEqual([1, -1, 1, -1, 1, -1, 1].map((s) => s * UTURN_SPEED_MPS));
    const steers = h.ops.filter((o) => o.kind === 'steer').map((o) => (o as { norm: number }).norm);
    expect(steers).toEqual([-1, 1, -1, 1, -1, 1, -1, 0]);
    expect(h.ops.slice(-2)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: 0 }]);
  });

  it('advances to the next leg when a leg times out after 6 s without stall or travel cap', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, UTURN_LEG_TIMEOUT_MS - 100, (sim) => {
      sim.travel = (sim.travel ?? 0) + 2; // slow crawl, 0.48 m total
    });
    expect(h.ops.some((o) => o.kind === 'brake')).toBe(false);
    await drive(h, 150, (sim) => {
      sim.travel = (sim.travel ?? 0) + 2;
    });
    expect(h.ops[2]).toEqual({ kind: 'brake' });
    expect(h.ops[3]).toEqual({ kind: 'steer', norm: 1 });
    h.controller.abort();
    await p;
  });

  it('aborts synchronously, resolves aborted, and sends nothing afterwards', async () => {
    const h = createHarness('left');
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, 200, (sim) => {
      sim.heading = (sim.heading ?? 0) - 2;
      sim.travel = (sim.travel ?? 0) + 3;
    });
    const opsAtAbort = h.ops.length;
    h.controller.abort();
    expect(h.controller.isActive()).toBe(false);
    expect(h.driveListeners.size).toBe(0);
    expect(h.imuListeners.size).toBe(0);
    await drive(h, 8000, (sim) => {
      sim.heading = (sim.heading ?? 0) - 5;
    });
    const result = await p;
    expect(result).toMatchObject({ completed: false, reason: 'aborted', direction: 'left', legsUsed: 1 });
    expect(h.ops.length).toBe(opsAtAbort);
  });

  it('aborts during the steering settle wait without ever starting the drive', async () => {
    const h = createHarness('right');
    const p = h.controller.run();
    await flushMicrotasks();
    h.controller.abort();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS * 4);
    expect((await p).reason).toBe('aborted');
    expect(h.ops).toEqual([{ kind: 'steer', norm: 1 }]);
  });

  it('rejects when no heading is available at start', async () => {
    const h = createHarness('left');
    h.sim.heading = null;
    await expect(h.controller.run()).rejects.toThrow(/heading/i);
    expect(h.ops).toEqual([]);
  });

  it('executes straight 0.25 m reverse clearance then completes a left 90° escape', async () => {
    const h = createHarness('left', {
      targetSignedYawDeg: 84,
      reverseClearanceMeters: 0.25,
    });
    const p = h.controller.run();
    await flushMicrotasks();
    expect(h.ops).toEqual([{ kind: 'steer', norm: 0 }]);

    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    expect(h.ops).toEqual([
      { kind: 'steer', norm: 0 },
      { kind: 'drive', mps: -UTURN_SPEED_MPS },
    ]);

    // Reverse 0.25 m (250 encoder degrees) straight (10 ticks * 25 deg)
    await drive(h, 250, (sim) => {
      sim.travel = (sim.travel ?? 0) - 25;
    });
    expect(h.ops.slice(2, 4)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: -1 }]);

    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    expect(h.ops[4]).toEqual({ kind: 'drive', mps: UTURN_SPEED_MPS });

    // Forward full-left turn reaching -84°
    await drive(h, 1500, (sim) => {
      sim.heading = Math.max(-86, (sim.heading ?? 0) - 3);
      sim.travel = (sim.travel ?? 0) + 4;
    });

    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', direction: 'left', legsUsed: 1 });
    expect(result.turnedDeg).toBeGreaterThanOrEqual(84);
    expect(h.ops.slice(-2)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: 0 }]);
  });

  it('switches immediately to forward turn leg 1 when reverse clearance hits a rear wall', async () => {
    const h = createHarness('right', {
      targetSignedYawDeg: 84,
      reverseClearanceMeters: 0.25,
    });
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);

    // Immediate rear wall stall (0° yaw, 0 m travel) -> trappedCount = 1, must NOT abort yet
    await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50, () => undefined);
    expect(h.controller.isActive()).toBe(true);
    expect(h.ops.slice(2, 4)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: 1 }]);

    // Forward full-right turn reaches 84° and completes
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, 1500, (sim) => {
      sim.heading = Math.min(86, (sim.heading ?? 0) + 3);
      sim.travel = (sim.travel ?? 0) + 4;
    });

    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', direction: 'right', legsUsed: 1 });
  });

  it('aborts trapped when both reverse clearance and turn leg 1 stall with low progress', async () => {
    const h = createHarness('left', {
      targetSignedYawDeg: 84,
      reverseClearanceMeters: 0.25,
    });
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50, () => undefined);
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, UTURN_STALL_GRACE_MS + UTURN_STALL_WINDOW_MS + 50, () => undefined);

    const result = await p;
    expect(result).toMatchObject({ completed: false, reason: 'trapped', legsUsed: 1 });
    expect(h.ops.slice(-2)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: 0 }]);
  });

  it('completes a forward 90° pull-out in 2 legs after a wall stall', async () => {
    const h = createHarness('right', {
      targetSignedYawDeg: 84,
      reverseClearanceMeters: 0,
    });
    const p = h.controller.run();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);

    await drive(h, 600, (sim) => {
      sim.heading = Math.min(45, (sim.heading ?? 0) + 3);
      sim.travel = (sim.travel ?? 0) + 4;
    });
    await drive(h, UTURN_STALL_WINDOW_MS + 100, () => undefined);
    expect(h.ops.slice(2, 4)).toEqual([{ kind: 'brake' }, { kind: 'steer', norm: -1 }]);

    await vi.advanceTimersByTimeAsync(UTURN_STEER_SETTLE_MS);
    await drive(h, 1500, (sim) => {
      sim.heading = Math.min(86, (sim.heading ?? 0) + 3);
      sim.travel = (sim.travel ?? 0) - 4;
    });
    const result = await p;
    expect(result).toMatchObject({ completed: true, reason: 'target_reached', direction: 'right', legsUsed: 2 });
  });
});
