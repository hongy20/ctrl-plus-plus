// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { BenchApp } from '../bench/BenchApp.tsx';
import { VehicleSession } from '../session/vehicle-session.ts';

function dispatchOrientation(beta: number, gamma: number): void {
  const event = new Event('deviceorientation') as DeviceOrientationEvent;
  Object.defineProperty(event, 'beta', { value: beta });
  Object.defineProperty(event, 'gamma', { value: gamma });
  window.dispatchEvent(event);
}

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

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

describe('Motion Lab isolation integration (src/__integration__/motion-lab.test.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(20000);
    vi.stubGlobal('localStorage', createMemoryStorage());

    class MockDeviceOrientationEvent extends Event {}
    vi.stubGlobal('DeviceOrientationEvent', MockDeviceOrientationEvent);

    Object.defineProperty(window.screen, 'orientation', {
      configurable: true,
      value: {
        angle: 0,
        lock: vi.fn(async () => undefined),
        unlock: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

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

  it('preserves an active hub session and sends zero hub motor commands while running Motion Lab', async () => {
    const adapter = new MockHubAdapter('hub-motion-iso', 'Buggy');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<BenchApp session={session} />);
    });

    const connectBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Connect',
    ) as HTMLButtonElement;
    await act(async () => {
      connectBtn.click();
      await flushMicrotasks();
      adapter.emitMessage(new Uint8Array([0x06, 0x00, 0x01, 0x06, 0x06, 85]));
      await flushMicrotasks();
    });

    expect(adapter.isConnected()).toBe(true);
    expect(session.getState()).toBe('READY');
    const txCountBeforeMotionLab = adapter.sentPackets.length;

    const motionTab = container.querySelector(
      '[data-testid="workspace-tab-motion"]',
    ) as HTMLButtonElement;
    const benchTab = container.querySelector(
      '[data-testid="workspace-tab-bench"]',
    ) as HTMLButtonElement;

    await act(async () => {
      motionTab.click();
    });

    const toggleBtn = container.querySelector(
      '[data-testid="motion-toggle-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      toggleBtn.click();
    });

    // Run combined forward accel + steering, flat cruise, braking to stop-latch, re-arm, and switch back
    await act(async () => {
      dispatchOrientation(25, 0);
      dispatchOrientation(-5, 20);
      vi.advanceTimersByTime(1000);
      dispatchOrientation(25, 0);
      vi.advanceTimersByTime(200);
      dispatchOrientation(55, -20);
      vi.advanceTimersByTime(1500);
      dispatchOrientation(25, -10);
      vi.advanceTimersByTime(100);
    });

    expect(container.querySelector('[data-testid="motion-speed-readout"]')?.textContent).toBe('0%');
    expect(adapter.isConnected()).toBe(true);
    expect(session.getState()).toBe('READY');
    expect(adapter.sentPackets.length).toBe(txCountBeforeMotionLab);

    // Switching back to Bench keeps the hub connected and clean
    await act(async () => {
      benchTab.click();
    });

    expect(container.querySelector('[data-testid="motion-lab"]')).toBeNull();
    expect(adapter.isConnected()).toBe(true);
    expect(session.getState()).toBe('READY');
    expect(adapter.sentPackets.length).toBe(txCountBeforeMotionLab);
  });
});
