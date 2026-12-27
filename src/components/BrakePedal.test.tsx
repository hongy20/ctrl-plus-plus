// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BRAKE_TAP_MAX_MS } from '../core/constants.ts';
import { BrakePedal } from './BrakePedal.tsx';

function dispatchPointer(target: Element, type: string, pointerId = 1): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  target.dispatchEvent(event);
}

describe('BrakePedal (src/components/BrakePedal.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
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
  });

  it('supports tap-vs-hold progressive braking on the ribbed rubber pedal', async () => {
    const onBrakeStep = vi.fn();
    const onBrakeStop = vi.fn();

    await act(async () => {
      root.render(
        <BrakePedal
          activeGear="3"
          speedPct={60}
          onBrakeStep={onBrakeStep}
          onBrakeStop={onBrakeStop}
        />,
      );
    });

    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    expect(pedal.getAttribute('data-variant')).toBeNull();

    // Short tap (< 250ms)
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 1);
      vi.advanceTimersByTime(100);
      dispatchPointer(pedal, 'pointerup', 1);
    });
    expect(onBrakeStep).toHaveBeenCalledTimes(1);
    expect(onBrakeStop).not.toHaveBeenCalled();

    // Long hold (>= 250ms) fires stop immediately and suppresses tap on release
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 2);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
    });
    expect(onBrakeStop).toHaveBeenCalledTimes(1);
    expect(pedal.getAttribute('data-hold-triggered')).toBe('true');

    await act(async () => {
      dispatchPointer(pedal, 'pointerup', 2);
    });
    expect(onBrakeStep).toHaveBeenCalledTimes(1);
  });

  it('cancels cleanly on pointercancel, ignores mismatched pointerId, and supports keyboard + disabled state', async () => {
    const onBrakeStep = vi.fn();
    const onBrakeStop = vi.fn();

    await act(async () => {
      root.render(
        <BrakePedal
          isBraking
          onBrakeStep={onBrakeStep}
          onBrakeStop={onBrakeStop}
        />,
      );
    });

    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 1);
      dispatchPointer(pedal, 'pointerup', 2);
      dispatchPointer(pedal, 'pointercancel', 1);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS + 50);
    });
    expect(onBrakeStep).not.toHaveBeenCalled();
    expect(onBrakeStop).not.toHaveBeenCalled();

    await act(async () => {
      pedal.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      vi.advanceTimersByTime(80);
      pedal.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    });
    expect(onBrakeStep).toHaveBeenCalledTimes(1);

    await act(async () => {
      pedal.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
      pedal.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    });
    expect(onBrakeStop).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.render(<BrakePedal onBrakeStep={onBrakeStep} onBrakeStop={onBrakeStop} disabled />);
    });
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 3);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
      dispatchPointer(pedal, 'pointerup', 3);
    });
    expect(onBrakeStop).toHaveBeenCalledTimes(1);
    expect(onBrakeStep).toHaveBeenCalledTimes(1);
  });

  it('renders compact sizing classes for short landscape cockpit columns', async () => {
    await act(async () => {
      root.render(
        <BrakePedal onBrakeStep={() => undefined} onBrakeStop={() => undefined} compact />,
      );
    });
    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    expect(pedal.className).toContain('min-h-0');
    expect(pedal.className).not.toContain('min-h-52');
    expect(pedal.querySelector('svg')?.getAttribute('class')).toContain('flex-1');
  });

  it('prevents contextmenu, ignores mismatched pointercancel, and supports touch-only hold stop', async () => {
    const onBrakeStep = vi.fn();
    const onBrakeStop = vi.fn();

    await act(async () => {
      root.render(<BrakePedal onBrakeStep={onBrakeStep} onBrakeStop={onBrakeStop} />);
    });

    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    const ctxEvent = new Event('contextmenu', { bubbles: true, cancelable: true });
    pedal.dispatchEvent(ctxEvent);
    expect(ctxEvent.defaultPrevented).toBe(true);

    // Mismatched pointercancel must NOT cancel active hold
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 10);
      dispatchPointer(pedal, 'pointercancel', 99);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
    });
    expect(onBrakeStop).toHaveBeenCalledTimes(1);
    await act(async () => {
      dispatchPointer(pedal, 'pointerup', 10);
    });

    // Touch-only hold fallback fires onBrakeStop
    await act(async () => {
      pedal.dispatchEvent(new Event('touchstart', { bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
      pedal.dispatchEvent(new Event('touchend', { bubbles: true, cancelable: true }));
    });
    expect(onBrakeStop).toHaveBeenCalledTimes(2);
    expect(onBrakeStep).not.toHaveBeenCalled();

    // Touch cancel clears active press without triggering tap or stop
    await act(async () => {
      pedal.dispatchEvent(new Event('touchstart', { bubbles: true, cancelable: true }));
      pedal.dispatchEvent(new Event('touchcancel', { bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
    });
    expect(onBrakeStop).toHaveBeenCalledTimes(2);
    expect(onBrakeStep).not.toHaveBeenCalled();
  });
});
