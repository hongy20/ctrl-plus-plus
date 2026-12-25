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

  it('triggers onBrakeStep on short tap under BRAKE_TAP_MAX_MS', async () => {
    const onBrakeStep = vi.fn();
    const onBrakeStop = vi.fn();

    await act(async () => {
      root.render(<BrakePedal onBrakeStep={onBrakeStep} onBrakeStop={onBrakeStop} />);
    });

    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 1);
      vi.advanceTimersByTime(100);
      dispatchPointer(pedal, 'pointerup', 1);
    });

    expect(onBrakeStep).toHaveBeenCalledTimes(1);
    expect(onBrakeStop).not.toHaveBeenCalled();
  });

  it('triggers onBrakeStop immediately at BRAKE_TAP_MAX_MS and suppresses tap on release', async () => {
    const onBrakeStep = vi.fn();
    const onBrakeStop = vi.fn();

    await act(async () => {
      root.render(<BrakePedal onBrakeStep={onBrakeStep} onBrakeStop={onBrakeStop} />);
    });

    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 1);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS);
    });

    expect(onBrakeStop).toHaveBeenCalledTimes(1);
    expect(onBrakeStep).not.toHaveBeenCalled();
    expect(pedal.getAttribute('data-hold-triggered')).toBe('true');

    await act(async () => {
      dispatchPointer(pedal, 'pointerup', 1);
    });

    expect(onBrakeStop).toHaveBeenCalledTimes(1);
    expect(onBrakeStep).not.toHaveBeenCalled();
  });

  it('cancels cleanly on pointercancel and ignores mismatched pointerId', async () => {
    const onBrakeStep = vi.fn();
    const onBrakeStop = vi.fn();

    await act(async () => {
      root.render(<BrakePedal onBrakeStep={onBrakeStep} onBrakeStop={onBrakeStop} />);
    });

    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
    await act(async () => {
      dispatchPointer(pedal, 'pointerdown', 1);
      dispatchPointer(pedal, 'pointerup', 2); // ignored
      dispatchPointer(pedal, 'pointercancel', 1);
      vi.advanceTimersByTime(BRAKE_TAP_MAX_MS + 50);
    });

    expect(onBrakeStep).not.toHaveBeenCalled();
    expect(onBrakeStop).not.toHaveBeenCalled();
  });

  it('supports keyboard Enter/Space tap and hold and ignores disabled state', async () => {
    const onBrakeStep = vi.fn();
    const onBrakeStop = vi.fn();

    await act(async () => {
      root.render(<BrakePedal onBrakeStep={onBrakeStep} onBrakeStop={onBrakeStop} isBraking />);
    });

    const pedal = container.querySelector('[data-testid="brake-pedal"]') as HTMLButtonElement;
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
    expect(onBrakeStep).toHaveBeenCalledTimes(1);

    // Disabled ignores pointerdown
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
});
