// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { BenchApp } from '../bench/BenchApp.tsx';
import { BRAKE_TAP_MAX_MS } from '../core/constants.ts';
import { VehicleSession } from '../session/vehicle-session.ts';

function dispatchOrientation(beta: number, gamma: number): void {
  const event = new Event('deviceorientation') as DeviceOrientationEvent;
  Object.defineProperty(event, 'beta', { value: beta });
  Object.defineProperty(event, 'gamma', { value: gamma });
  window.dispatchEvent(event);
}

function dispatchPointer(target: Element, type: string, pointerId = 1): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  target.dispatchEvent(event);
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

  it('preserves an active hub session and sends zero hub motor commands during gear, brake, and tilt interactions', async () => {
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
    const gear2 = container.querySelector('[data-testid="gear-btn-2"]') as HTMLButtonElement;
    const brakePedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;

    await act(async () => {
      toggleBtn.click();
    });

    await act(async () => {
      gear2.click();
      dispatchOrientation(0, 18);
      vi.advanceTimersByTime(100);
      (container.querySelector('[data-testid="brake-variant-metal"]') as HTMLButtonElement).click();
      (container.querySelector('[data-testid="gear-variant-tbar"]') as HTMLButtonElement).click();
    });

    const tbarTrack = container.querySelector('[data-testid="tbar-track"]') as HTMLElement;
    vi.spyOn(tbarTrack, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 92,
      bottom: 206,
      width: 92,
      height: 206,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const pointerAtY = (type: string, clientY: number, pointerId = 9) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerId', { value: pointerId });
      Object.defineProperty(event, 'clientY', { value: clientY });
      tbarTrack.dispatchEvent(event);
    };

    await act(async () => {
      pointerAtY('pointerdown', 103); // '2'
      pointerAtY('pointermove', 22);  // '5' (+100%)
      pointerAtY('pointerup', 22);
    });
    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('5');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('+100%');

    // Two short brake taps auto-downshift 5 -> 4 (+80%) -> 3 (+60%)
    await act(async () => {
      dispatchPointer(brakePedal, 'pointerdown', 1);
      vi.advanceTimersByTime(80);
      dispatchPointer(brakePedal, 'pointerup', 1);
      vi.advanceTimersByTime(900);
    });
    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('4');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('+80%');

    await act(async () => {
      dispatchPointer(brakePedal, 'pointerdown', 1);
      vi.advanceTimersByTime(80);
      dispatchPointer(brakePedal, 'pointerup', 1);
      vi.advanceTimersByTime(900);
    });
    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('3');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('+60%');

    await act(async () => {
      pointerAtY('pointerdown', 157, 10); // 'N'
      pointerAtY('pointerup', 157, 10);
      vi.advanceTimersByTime(900);
      (container.querySelector('[data-testid="gear-variant-hgate"]') as HTMLButtonElement).click();
      (container.querySelector('[data-testid="gear-btn-1"]') as HTMLButtonElement).click();
    });

    await act(async () => {
      (container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement).click();
    });

    const hgateKnob = container.querySelector('[data-testid="hgate-knob"]') as HTMLElement;
    await act(async () => {
      vi.advanceTimersByTime(110);
    });
    expect(hgateKnob.dataset.y).toBe('50.00');

    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(hgateKnob.dataset.x).toBe('78.00');
    expect(hgateKnob.dataset.y).toBe('72.00');

    await act(async () => {
      dispatchOrientation(0, -18);
      vi.advanceTimersByTime(100);
      dispatchPointer(brakePedal, 'pointerdown', 2);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
      dispatchPointer(brakePedal, 'pointerup', 2);
      vi.advanceTimersByTime(900);
    });

    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('0%');
    expect(adapter.isConnected()).toBe(true);
    expect(session.getState()).toBe('READY');
    expect(adapter.sentPackets.length).toBe(txCountBeforeMotionLab);

    await act(async () => {
      benchTab.click();
    });

    expect(container.querySelector('[data-testid="motion-lab"]')).toBeNull();
    expect(adapter.isConnected()).toBe(true);
    expect(session.getState()).toBe('READY');
    expect(adapter.sentPackets.length).toBe(txCountBeforeMotionLab);
  });
});
