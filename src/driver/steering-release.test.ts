import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STEER_STALL_MAX_WAIT_MS,
  STEER_STALL_SETTLE_MS,
} from '../core/constants.ts';
import type { MotorTelemetry } from '../core/contracts.ts';
import { SteeringReleaseController } from './steering-release.ts';

describe('SteeringReleaseController (src/driver/steering-release.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createHarness() {
    const listeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
    let steerTel: MotorTelemetry | null = null;
    let valid = true;
    let releaseCalls = 0;

    const emit = (portId: number, angleDeg: number, speedDegPerSec = 0) => {
      const tel: MotorTelemetry = {
        portId,
        angleDeg,
        speedDegPerSec,
        updatedAt: Date.now(),
      };
      if (portId === 0x01) {
        steerTel = tel;
      }
      for (const listener of listeners) {
        listener(portId, tel);
      }
    };

    const controller = new SteeringReleaseController();
    const arm = (sendImpl?: () => Promise<void>) => {
      controller.arm({
        steerPort: 0x01,
        getPortTelemetry: (portId) => (portId === 0x01 ? steerTel : null),
        subscribeTelemetry: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        sendRelease: async () => {
          releaseCalls += 1;
          if (sendImpl) {
            await sendImpl();
          }
        },
        isStillValid: () => valid,
      });
    };

    return {
      controller,
      arm,
      emit,
      setValid: (next: boolean) => {
        valid = next;
      },
      getReleaseCalls: () => releaseCalls,
      listenerCount: () => listeners.size,
    };
  }

  it('triggers release after 250 ms settle window while ignoring +-1 deg encoder chatter', async () => {
    const h = createHarness();
    h.emit(0x01, 0, 0);
    h.arm();

    // Travel to -26 deg over 100 ms
    await vi.advanceTimersByTimeAsync(50);
    h.emit(0x01, -15, -300);
    await vi.advanceTimersByTimeAsync(50);
    h.emit(0x01, -26, 0);
    expect(h.getReleaseCalls()).toBe(0);

    // Emit +-1 deg chatter across 225 ms; must not reset settle timer and must not release early
    await vi.advanceTimersByTimeAsync(100);
    h.emit(0x01, -25, 20);
    await vi.advanceTimersByTimeAsync(100);
    h.emit(0x01, -26, -20);
    await vi.advanceTimersByTimeAsync(25);
    expect(h.getReleaseCalls()).toBe(0);

    // At +250 ms since -26 anchor, release fires once and cleans up subscription
    await vi.advanceTimersByTimeAsync(25);
    expect(h.getReleaseCalls()).toBe(1);
    expect(h.listenerCount()).toBe(0);
  });

  it('releases after 250 ms even when already stalled and no new telemetry frames arrive', async () => {
    const h = createHarness();
    // Stale pre-arm frame at -26 deg
    h.emit(0x01, -26, 0);
    await vi.advanceTimersByTimeAsync(100);
    h.arm();

    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS - 25);
    expect(h.getReleaseCalls()).toBe(0);

    await vi.advanceTimersByTimeAsync(25);
    expect(h.getReleaseCalls()).toBe(1);
  });

  it('initializes anchor when first fresh frame arrives after null initial telemetry', async () => {
    const h = createHarness();
    h.arm();

    // Ignore non-steer port updates
    h.emit(0x00, 180, 100);
    await vi.advanceTimersByTimeAsync(100);
    h.emit(0x01, -30, 0);

    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS - 25);
    expect(h.getReleaseCalls()).toBe(0);

    await vi.advanceTimersByTimeAsync(25);
    expect(h.getReleaseCalls()).toBe(1);
  });

  it('extends settle detection on >=2 deg motion and enforces 1500 ms fallback timeout', async () => {
    const h = createHarness();
    h.emit(0x01, 0, 0);
    h.arm();

    // Step by 2 deg every 150 ms (< 250 ms quiet window) until 1500 ms fallback hits
    for (let i = 1; i <= 9; i += 1) {
      await vi.advanceTimersByTimeAsync(150);
      h.emit(0x01, i * 2, 12);
      expect(h.getReleaseCalls()).toBe(0);
    }

    await vi.advanceTimersByTimeAsync(STEER_STALL_MAX_WAIT_MS - 1350);
    expect(h.getReleaseCalls()).toBe(1);
    expect(h.listenerCount()).toBe(0);
  });

  it('cancels cleanly on cancel(), re-arm, invalid context, or rejected sendRelease', async () => {
    const h = createHarness();
    h.emit(0x01, 0, 0);

    // 1. Explicit cancel suppresses release and cleans up listeners
    h.arm();
    await vi.advanceTimersByTimeAsync(100);
    h.controller.cancel();
    await vi.advanceTimersByTimeAsync(STEER_STALL_MAX_WAIT_MS);
    expect(h.getReleaseCalls()).toBe(0);
    expect(h.listenerCount()).toBe(0);

    // 2. Re-arming supersedes earlier timer
    h.arm();
    await vi.advanceTimersByTimeAsync(200);
    h.arm();
    await vi.advanceTimersByTimeAsync(100);
    expect(h.getReleaseCalls()).toBe(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(h.getReleaseCalls()).toBe(1);

    // 3. Invalid context at settle time skips sendRelease
    h.arm();
    h.setValid(false);
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    expect(h.getReleaseCalls()).toBe(1);

    // 4. Rejected sendRelease is swallowed without unhandled rejection
    h.setValid(true);
    h.arm(async () => {
      throw new Error('Link closed');
    });
    await vi.advanceTimersByTimeAsync(STEER_STALL_SETTLE_MS);
    expect(h.getReleaseCalls()).toBe(2);
  });
});
