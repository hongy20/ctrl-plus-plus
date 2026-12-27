// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { App } from '../App.tsx';
import { BRAKE_TAP_MAX_MS } from '../core/constants.ts';
import { DebugLogger } from '../core/debug-logger.ts';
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
    window.history.replaceState(null, '', '/bench');

    class MockDeviceOrientationEvent extends Event {}
    vi.stubGlobal('DeviceOrientationEvent', MockDeviceOrientationEvent);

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

  it('disconnects active BLE session on route switch to /motion and sends zero hub motor commands during tilt, T-bar gear, and brake interactions', async () => {
    const adapter = new MockHubAdapter('hub-motion-iso', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });

    expect(session.debugLog.isEnabled()).toBe(true);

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

    // Open sandwich menu and switch to /motion
    await act(async () => {
      (container.querySelector('[data-testid="nav-menu-button"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="nav-link-motion"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    expect(window.location.pathname).toBe('/motion');
    expect(window.location.hash).toBe('');
    expect(adapter.isConnected()).toBe(false);
    expect(session.getState()).toBe('DISCONNECTED');
    expect(session.debugLog.isEnabled()).toBe(false);
    const txCountInMotionLab = adapter.sentPackets.length;

    const brakePedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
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

    // Tilt works automatically with no Start Motion button (19.5° -> ease-in 25%)
    await act(async () => {
      dispatchOrientation(0, 19.5);
      vi.advanceTimersByTime(60);
    });
    expect(container.querySelector('[data-testid="steer-center-indicator"]')?.textContent).toBe(
      'RIGHT 25%',
    );

    // Drag T-bar to 5th (+100%)
    await act(async () => {
      pointerAtY('pointerdown', 103); // '2'
      pointerAtY('pointermove', 22); // '5' (+100%)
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

    // Drag T-bar to N -> stop
    await act(async () => {
      pointerAtY('pointerdown', 157, 10);
      pointerAtY('pointerup', 157, 10);
      vi.advanceTimersByTime(900);
    });
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('0%');

    // Reverse (-50%) -> long-press full stop
    await act(async () => {
      (container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement).click();
      dispatchOrientation(0, -18);
      vi.advanceTimersByTime(100);
      dispatchPointer(brakePedal, 'pointerdown', 2);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
      dispatchPointer(brakePedal, 'pointerup', 2);
      vi.advanceTimersByTime(900);
    });

    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('0%');
    expect(adapter.isConnected()).toBe(false);
    expect(session.getState()).toBe('DISCONNECTED');
    expect(adapter.sentPackets.length).toBe(txCountInMotionLab);

    // Navigate back to /bench via sandwich menu
    await act(async () => {
      (container.querySelector('[data-testid="nav-menu-button"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="nav-link-bench"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    expect(window.location.pathname).toBe('/bench');
    expect(window.location.hash).toBe('');
    expect(container.querySelector('[data-testid="motion-lab"]')).toBeNull();
    expect(session.debugLog.isEnabled()).toBe(true);
    expect(adapter.sentPackets.length).toBe(txCountInMotionLab);
  });
});
