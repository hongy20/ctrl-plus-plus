// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';
import { VehicleSession } from '../session/vehicle-session.ts';
import { ConnectStep } from './ConnectStep.tsx';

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

async function flushMicrotasks(ticks = 50): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

function Harness({ session, onNext }: { session: VehicleSession; onNext: () => void }) {
  const [, setTick] = useState(0);
  useEffect(() => session.subscribe(() => setTick((n) => n + 1)), [session]);
  return <ConnectStep session={session} onNext={onNext} />;
}

describe('ConnectStep (src/components/ConnectStep.tsx)', () => {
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

  it('shows connect guide and displays an alert if connect fails', async () => {
    const adapter = new MockHubAdapter('hub-1', 'Buggy');
    const session = new VehicleSession(adapter);
    vi.spyOn(session.hub, 'connect').mockRejectedValueOnce(new Error('Bluetooth cancelled'));

    await act(async () => {
      root.render(<Harness session={session} onNext={vi.fn()} />);
    });

    const connectBtn = container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement;
    expect(connectBtn).not.toBeNull();

    await act(async () => {
      connectBtn.click();
      await flushMicrotasks();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Bluetooth cancelled');
  });

  it('connects, updates battery chemistry and LED color, advances via Next, and disconnects', async () => {
    const adapter = new MockHubAdapter('hub-step1', 'Trail Buggy');
    const session = new VehicleSession(adapter);
    const onNext = vi.fn();

    await act(async () => {
      root.render(<Harness session={session} onNext={onNext} />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(84));
      await flushMicrotasks();
    });

    expect(container.querySelector('[data-testid="step1-hub-name"]')?.textContent).toBe(
      'Trail Buggy',
    );
    expect(container.querySelector('[data-testid="step1-battery-pct"]')?.textContent).toBe('84%');
    expect(
      (container.querySelector('[data-testid="step1-battery-bar"]') as HTMLDivElement).style
        .backgroundColor,
    ).toBe('rgb(34, 197, 94)');

    const nimhBtn = container.querySelector(
      '[data-testid="step1-battery-nimh"]',
    ) as HTMLButtonElement;
    const ledBtn = container.querySelector('[data-testid="step1-led-green"]') as HTMLButtonElement;
    const nextBtn = container.querySelector('[data-testid="step1-next-btn"]') as HTMLButtonElement;

    await act(async () => {
      nimhBtn.click();
      ledBtn.click();
      await flushMicrotasks();
    });

    expect(session.hub.getProfile()?.batteryType).toBe('nimh');
    expect(session.hub.getProfile()?.ledColor).toBe('green');
    expect(nextBtn.disabled).toBe(false);

    await act(async () => {
      nextBtn.click();
    });
    expect(onNext).toHaveBeenCalledTimes(1);

    await act(async () => {
      (container.querySelector('[data-testid="step1-disconnect-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
    });
    expect(session.getState()).toBe('DISCONNECTED');
  });

  it('shows inline low-battery warning, disables Next, and keeps chemistry & Disconnect active', async () => {
    const adapter = new MockHubAdapter('hub-low', 'Low Hub');
    const session = new VehicleSession(adapter);

    await act(async () => {
      root.render(<Harness session={session} onNext={vi.fn()} />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="step1-connect-btn"]') as HTMLButtonElement).click();
      await flushMicrotasks();
      adapter.emitMessage(encodeBatteryPacket(5));
      await flushMicrotasks();
    });

    expect(container.querySelector('[data-testid="step1-low-battery-warning"]')).not.toBeNull();
    expect(
      (container.querySelector('[data-testid="step1-battery-bar"]') as HTMLDivElement).style
        .backgroundColor,
    ).toBe('rgb(239, 68, 68)');
    expect(
      (container.querySelector('[data-testid="step1-next-btn"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (container.querySelector('[data-testid="step1-battery-nimh"]') as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      (container.querySelector('[data-testid="step1-disconnect-btn"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});
