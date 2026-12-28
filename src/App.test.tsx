// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from './__testing__/mock-hub-adapter.ts';
import { STALL_HOLD_MS, STEER_CAL_SETTLE_MS } from './core/constants.ts';
import { DebugLogger } from './core/debug-logger.ts';
import { VehicleSession } from './session/vehicle-session.ts';
import { App } from './App.tsx';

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

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

async function calibrateSteering(adapter: MockHubAdapter) {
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

describe('App routing, menu visibility & fault Restart (src/App.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(10000);
    vi.stubGlobal('localStorage', createMemoryStorage());
    window.history.replaceState(null, '', '/');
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

  const openMenuAndClick = async (route: 'control' | 'bench' | 'motion') => {
    const menuBtn = container.querySelector('[data-testid="nav-menu-button"]') as HTMLButtonElement;
    await act(async () => {
      menuBtn.click();
    });
    const drawerText = container.querySelector('[data-testid="nav-menu-drawer"]')?.textContent ?? '';
    expect(drawerText).not.toContain('#/');
    expect(drawerText).not.toContain('#/bench');
    expect(drawerText).not.toContain('#/motion');
    const link = container.querySelector(`[data-testid="nav-link-${route}"]`) as HTMLButtonElement;
    await act(async () => {
      link.click();
      await flushMicrotasks();
    });
  };

  it('defaults to Step 1 with debugLog OFF, uses clean path URLs without hash labels, supports popstate, and applies extended LED theme', async () => {
    const adapter = new MockHubAdapter('hub-app', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });

    expect(container.querySelector('[data-testid="wizard-step-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="app-top-header"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="app-header-brand"]')?.textContent).toBe('Ctrl++');
    expect(container.querySelector('[data-testid="wizard-stepper"]')?.getAttribute('data-step')).toBe('1');
    expect(container.querySelector('[data-testid="wizard-stepper"]')?.textContent).toContain('Connect');
    expect(container.querySelector('[data-testid="nav-menu-button"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="nav-menu-icon"]')).not.toBeNull();
    expect(session.debugLog.isEnabled()).toBe(false);
    expect(document.documentElement.getAttribute('data-led-theme')).toBe('cyan');
    expect(document.documentElement.style.getPropertyValue('--theme-bg')).toBe('#031017');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#031017');

    // Connect on / and switch Hub LED color to green -> whole app switches accent, background, surfaces & theme-color
    await act(async () => {
      (container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(88));
      await flushMicrotasks();
    });
    expect(adapter.isConnected()).toBe(true);
    await act(async () => {
      (container.querySelector('[data-testid="step1-led-green"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(document.documentElement.getAttribute('data-led-theme')).toBe('green');
    expect(document.documentElement.style.getPropertyValue('--theme-accent')).toBe('#22c55e');
    expect(document.documentElement.style.getPropertyValue('--theme-bg')).toBe('#03120a');
    expect(document.documentElement.style.getPropertyValue('--theme-surface')).toBe('#071f13');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#03120a');

    // Switch / -> /bench: disconnects BLE and enables debugLog; header stays without stepper
    await openMenuAndClick('bench');
    expect(window.location.pathname).toBe('/bench');
    expect(window.location.hash).toBe('');
    expect(adapter.isConnected()).toBe(false);
    expect(session.getState()).toBe('DISCONNECTED');
    expect(session.debugLog.isEnabled()).toBe(true);
    expect(container.querySelector('[data-testid="app-header-brand"]')?.textContent).toBe('Ctrl++');
    expect(container.querySelector('[data-testid="wizard-stepper"]')).toBeNull();
    expect(container.textContent).toContain('Ctrl++ Hardware Bench');
    expect(container.querySelector('[data-testid="workspace-tab-motion"]')).toBeNull();

    // Connect again on /bench, then switch /bench -> /motion: disconnects BLE, disables debugLog, keeps theme
    const connectBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Connect',
    ) as HTMLButtonElement;
    await act(async () => {
      connectBtn.click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(88));
      await flushMicrotasks();
    });
    expect(adapter.isConnected()).toBe(true);

    await openMenuAndClick('motion');
    expect(window.location.pathname).toBe('/motion');
    expect(window.location.hash).toBe('');
    expect(adapter.isConnected()).toBe(false);
    expect(session.getState()).toBe('DISCONNECTED');
    expect(session.debugLog.isEnabled()).toBe(false);
    expect(container.querySelector('[data-testid="app-header-brand"]')?.textContent).toBe('Ctrl++');
    expect(container.querySelector('[data-testid="wizard-stepper"]')).toBeNull();
    expect(document.documentElement.getAttribute('data-led-theme')).toBe('green');
    expect(container.querySelector('[data-testid="motion-lab"]')).not.toBeNull();

    // Browser history popstate back to /bench re-enables debugLog
    await act(async () => {
      window.history.replaceState(null, '', '/bench');
      window.dispatchEvent(new PopStateEvent('popstate'));
      await flushMicrotasks();
    });
    expect(session.debugLog.isEnabled()).toBe(true);
    expect(container.textContent).toContain('Ctrl++ Hardware Bench');

    // Return to /: resets cleanly to Step 1 with debugLog OFF
    await openMenuAndClick('control');
    expect(window.location.pathname).toBe('/');
    expect(window.location.hash).toBe('');
    expect(container.querySelector('[data-testid="wizard-step-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="wizard-stepper"]')?.getAttribute('data-step')).toBe('1');
    expect(session.debugLog.isEnabled()).toBe(false);
  });

  it('hides header, stepper, and sandwich menu during Step 3 driving & E-STOP overlay, and overrides with Restart fault overlay on disconnect/low-battery', async () => {
    const adapter = new MockHubAdapter('hub-fault', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });

    // Step 1 -> Step 2
    await act(async () => {
      (container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(85));
      await flushMicrotasks();
    });
    await act(async () => {
      (container.querySelector('[data-testid="step1-next-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="wizard-step-2"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="wizard-stepper"]')?.getAttribute('data-step')).toBe('2');
    expect(container.querySelector('[data-testid="wizard-stepper"]')?.textContent).toContain('Calibrate');
    expect(container.querySelector('[data-testid="nav-menu-button"]')).not.toBeNull();

    // Calibrate steering -> Step 3 standby (header, stepper, and menu still visible)
    await act(async () => {
      (
        container.querySelector('[data-testid="step2-calibrate-steering-btn"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
      await calibrateSteering(adapter);
    });
    await act(async () => {
      (container.querySelector('[data-testid="step2-next-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="wizard-step-3-standby"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="wizard-stepper"]')?.getAttribute('data-step')).toBe('3');
    expect(container.querySelector('[data-testid="wizard-stepper"]')?.textContent).toContain('Drive');
    expect(container.querySelector('[data-testid="nav-menu-button"]')).not.toBeNull();

    // Start session -> entire top header bar & menu hidden
    await act(async () => {
      (container.querySelector('[data-testid="start-driving-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="wizard-step-3-cockpit"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="app-top-header"]')).toBeNull();
    expect(container.querySelector('[data-testid="nav-menu-button"]')).toBeNull();

    // Manual E-STOP -> Resume & Exit overlay shown, header & menu still hidden
    await act(async () => {
      (container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="estop-exit-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="app-top-header"]')).toBeNull();
    expect(container.querySelector('[data-testid="nav-menu-button"]')).toBeNull();

    // Unexpected BLE disconnect overrides Resume overlay with Restart fault overlay
    await act(async () => {
      adapter.simulateUnexpectedDisconnect();
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="estop-resume-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="fault-overlay"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="fault-overlay"]')?.textContent).toContain(
      'Connection Lost',
    );

    await act(async () => {
      (container.querySelector('[data-testid="fault-restart-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="wizard-step-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="app-top-header"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="nav-menu-button"]')).not.toBeNull();
  });

  it('exits fullscreen silently, disconnects BLE, and returns to Step 1 on E-STOP Exit without fault overlay', async () => {
    const adapter = new MockHubAdapter('hub-exit', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(85));
      await flushMicrotasks();
    });
    await act(async () => {
      (container.querySelector('[data-testid="step1-next-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="step2-calibrate-steering-btn"]') as HTMLButtonElement
      ).click();
      await flushMicrotasks();
      await calibrateSteering(adapter);
    });
    await act(async () => {
      (container.querySelector('[data-testid="step2-next-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="start-driving-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    await act(async () => {
      (container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    await act(async () => {
      (container.querySelector('[data-testid="estop-exit-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    expect(adapter.isConnected()).toBe(false);
    expect(session.getState()).toBe('DISCONNECTED');
    expect(container.querySelector('[data-testid="fault-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="wizard-step-1"]')).not.toBeNull();
  });

  it('triggers Restart fault overlay on low battery cutoff (< 10%) during Step 2', async () => {
    const adapter = new MockHubAdapter('hub-low2', 'Buggy');
    const session = new VehicleSession(adapter, new DebugLogger({ enabled: false }));

    await act(async () => {
      root.render(<App session={session} />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(85));
      await flushMicrotasks();
    });
    await act(async () => {
      (container.querySelector('[data-testid="step1-next-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="wizard-step-2"]')).not.toBeNull();

    await act(async () => {
      adapter.emitMessage(encodeBatteryPacket(5));
      await flushMicrotasks();
    });
    expect(container.querySelector('[data-testid="fault-overlay"]')?.textContent).toContain(
      'Low Battery Cutoff',
    );

    await act(async () => {
      (container.querySelector('[data-testid="fault-restart-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="wizard-step-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="step1-low-battery-warning"]')).not.toBeNull();
    expect(
      (container.querySelector('[data-testid="step1-next-btn"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (container.querySelector('[data-testid="step1-battery-nimh"]') as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});
