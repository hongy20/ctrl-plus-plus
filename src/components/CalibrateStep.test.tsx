// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import {
  DISTANCE_CAL_IMU_WAIT_MS,
  HUB_IMU_ORIENTATION_PORT,
  STALL_HOLD_MS,
  STEER_CAL_SETTLE_MS,
} from '../core/constants.ts';
import { computeDistanceCalTargetDeg } from '../driver/telemetry.ts';
import { VehicleSession } from '../session/vehicle-session.ts';
import { CalibrateStep } from './CalibrateStep.tsx';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function encodeBatteryPacket(pct: number): Uint8Array {
  return new Uint8Array([0x06, 0x00, 0x01, 0x06, 0x06, pct]);
}

function encodePosPacket(port: number, angleDeg: number): Uint8Array {
  const buf = new Uint8Array(8);
  buf[0] = 0x08;
  buf[1] = 0x00;
  buf[2] = 0x45;
  buf[3] = port;
  new DataView(buf.buffer).setInt32(4, angleDeg, true);
  return buf;
}

function encodeImuPacket(port: number, x: number, y: number, z: number): Uint8Array {
  const buf = new Uint8Array(10);
  buf[0] = 0x0a;
  buf[1] = 0x00;
  buf[2] = 0x45;
  buf[3] = port;
  const view = new DataView(buf.buffer);
  view.setInt16(4, x, true);
  view.setInt16(6, y, true);
  view.setInt16(8, z, true);
  return buf;
}

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

function Harness({
  session,
  onBack,
  onNext,
}: {
  session: VehicleSession;
  onBack: () => void;
  onNext: () => void;
}) {
  const [, setTick] = useState(0);
  useEffect(() => session.subscribe(() => setTick((n) => n + 1)), [session]);
  return <CalibrateStep session={session} onBack={onBack} onNext={onNext} />;
}

async function connectReady(session: VehicleSession, adapter: MockHubAdapter) {
  const connectPromise = session.hub.connect();
  await flushMicrotasks();
  adapter.emitMessage(encodeBatteryPacket(85));
  await connectPromise;
}

async function runSteeringCalSequence(adapter: MockHubAdapter) {
  adapter.emitMessage(encodePosPacket(0x00, -100));
  adapter.emitMessage(encodePosPacket(0x01, -90));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, 0));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, -100));
  adapter.emitMessage(encodePosPacket(0x01, 90));
  await vi.advanceTimersByTimeAsync(STALL_HOLD_MS);
  await flushMicrotasks();
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x00, 0));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
  adapter.emitMessage(encodePosPacket(0x01, 0));
  await vi.advanceTimersByTimeAsync(STEER_CAL_SETTLE_MS);
  await flushMicrotasks();
}

describe('CalibrateStep (src/components/CalibrateStep.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(10000);
    vi.stubGlobal('localStorage', createMemoryStorage());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('gates Next on required steering calibration and collapses optional distance cal by default', async () => {
    const adapter = new MockHubAdapter('hub-cal', 'Buggy');
    const session = new VehicleSession(adapter);
    const onBack = vi.fn();
    const onNext = vi.fn();

    await connectReady(session, adapter);

    await act(async () => {
      root.render(<Harness session={session} onBack={onBack} onNext={onNext} />);
    });

    expect(container.querySelector('[data-testid="step2-steer-summary"]')?.textContent).toBe(
      'Steering Cal: --',
    );
    expect(container.querySelector('[data-testid="step2-steer-badge"]')?.textContent).toBe(
      'Required',
    );
    expect(
      (container.querySelector('[data-testid="step2-next-btn"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(container.querySelector('[data-testid="step2-distance-panel"]')).toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="step2-back-btn"]') as HTMLButtonElement).click();
    });
    expect(onBack).toHaveBeenCalledTimes(1);

    // Run steering calibration
    await act(async () => {
      (
        container.querySelector('[data-testid="step2-calibrate-steering-btn"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
      await runSteeringCalSequence(adapter);
    });

    expect(container.querySelector('[data-testid="step2-steer-badge"]')?.textContent).toBe(
      'Calibrated ✓',
    );
    expect(container.querySelector('[data-testid="step2-steer-summary"]')?.textContent).toContain(
      'Left -90°',
    );

    const nextBtn = container.querySelector('[data-testid="step2-next-btn"]') as HTMLButtonElement;
    expect(nextBtn.disabled).toBe(false);
    await act(async () => {
      nextBtn.click();
    });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('expands optional 1m distance calibration, dismisses fallback warning, and saves kCal', async () => {
    const adapter = new MockHubAdapter('hub-dist', 'Buggy');
    const session = new VehicleSession(adapter);
    await connectReady(session, adapter);

    await act(async () => {
      root.render(<Harness session={session} onBack={vi.fn()} onNext={vi.fn()} />);
    });

    // Complete steering calibration first so distance drive is allowed
    await act(async () => {
      (
        container.querySelector('[data-testid="step2-calibrate-steering-btn"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
      await runSteeringCalSequence(adapter);
    });

    await act(async () => {
      (container.querySelector('[data-testid="step2-distance-toggle"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="step2-distance-panel"]')).not.toBeNull();

    const targetDeg = computeDistanceCalTargetDeg(75.1, 28 / 36);
    await act(async () => {
      (
        container.querySelector('[data-testid="step2-distance-drive-btn"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, 0));
      // Let IMU wait expire to trigger fallback warning
      await vi.advanceTimersByTimeAsync(DISTANCE_CAL_IMU_WAIT_MS + 100);
      await flushMicrotasks();
      adapter.emitMessage(encodeImuPacket(HUB_IMU_ORIENTATION_PORT, 0, 0, 0));
      adapter.emitMessage(encodePosPacket(0x00, Math.round(targetDeg / 2)));
      await vi.advanceTimersByTimeAsync(100);
      await flushMicrotasks();
      adapter.emitMessage(encodePosPacket(0x00, targetDeg));
      await vi.advanceTimersByTimeAsync(300);
      await flushMicrotasks();
    });

    const warningBanner = container.querySelector('[data-testid="step2-cal-warning"]');
    expect(warningBanner).not.toBeNull();
    const dismissBtn = warningBanner?.querySelector('button') as HTMLButtonElement;
    await act(async () => {
      dismissBtn.click();
    });
    expect(container.querySelector('[data-testid="step2-cal-warning"]')).toBeNull();

    const saveBtn = container.querySelector(
      '[data-testid="step2-distance-save-btn"]',
    ) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    await act(async () => {
      saveBtn.click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="step2-distance-panel"]')?.textContent).toContain(
      'Saved kCal =',
    );
  });
});
