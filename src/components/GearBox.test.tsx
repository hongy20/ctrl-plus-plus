// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GearBox } from './GearBox.tsx';

function dispatchPointerAt(
  target: Element,
  type: string,
  clientX: number,
  clientY: number,
  pointerId = 1,
): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  target.dispatchEvent(event);
}

describe('GearBox (src/components/GearBox.tsx)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it.each(['tbar', 'hgate'] as const)(
    'supports clicking 3, 2, 1, R, Neutral, and re-tapping active gear in %s style',
    async (variant) => {
      const onSelectGear = vi.fn();
      const onSelectNeutral = vi.fn();

      await act(async () => {
        root.render(
          <GearBox
            variant={variant}
            activeGear="2"
            onSelectGear={onSelectGear}
            onSelectNeutral={onSelectNeutral}
          />,
        );
      });

      const box = container.querySelector('[data-testid="gear-box"]') as HTMLElement;
      expect(box.getAttribute('data-variant')).toBe(variant);

      const g3 = container.querySelector('[data-testid="gear-btn-3"]') as HTMLButtonElement;
      const g2 = container.querySelector('[data-testid="gear-btn-2"]') as HTMLButtonElement;
      const g1 = container.querySelector('[data-testid="gear-btn-1"]') as HTMLButtonElement;
      const gN = container.querySelector('[data-testid="gear-btn-N"]') as HTMLButtonElement;
      const gR = container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement;

      expect(g2.getAttribute('aria-pressed')).toBe('true');

      await act(async () => {
        g2.click();
        g3.click();
        g1.click();
        gR.click();
        gN.click();
      });

      expect(onSelectGear.mock.calls).toEqual([['2'], ['3'], ['1'], ['R']]);
      expect(onSelectNeutral).toHaveBeenCalledTimes(1);
    },
  );

  it('supports vertical pointer dragging on T-bar track', async () => {
    const onSelectGear = vi.fn();
    const onSelectNeutral = vi.fn();

    await act(async () => {
      root.render(
        <GearBox
          variant="tbar"
          activeGear={null}
          onSelectGear={onSelectGear}
          onSelectNeutral={onSelectNeutral}
        />,
      );
    });

    const track = container.querySelector('[data-testid="tbar-track"]') as HTMLElement;
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await act(async () => {
      dispatchPointerAt(track, 'pointerdown', 30, 10); // '3'
      dispatchPointerAt(track, 'pointermove', 30, 32); // '2'
      dispatchPointerAt(track, 'pointermove', 30, 50); // '1'
      dispatchPointerAt(track, 'pointermove', 30, 68); // 'N'
      dispatchPointerAt(track, 'pointermove', 30, 90); // 'R'
      dispatchPointerAt(track, 'pointerup', 30, 90);
    });

    expect(onSelectGear.mock.calls).toEqual([['3'], ['2'], ['1'], ['R']]);
    expect(onSelectNeutral).toHaveBeenCalledTimes(1);
  });

  it('supports 2D pointer dragging across H-pattern gate plate', async () => {
    const onSelectGear = vi.fn();
    const onSelectNeutral = vi.fn();

    await act(async () => {
      root.render(
        <GearBox
          variant="hgate"
          activeGear={null}
          onSelectGear={onSelectGear}
          onSelectNeutral={onSelectNeutral}
        />,
      );
    });

    const plate = container.querySelector('[data-testid="hgate-plate"]') as HTMLElement;
    vi.spyOn(plate, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await act(async () => {
      dispatchPointerAt(plate, 'pointerdown', 24, 15); // '1'
      dispatchPointerAt(plate, 'pointermove', 24, 85); // '2'
      dispatchPointerAt(plate, 'pointermove', 50, 50); // 'N'
      dispatchPointerAt(plate, 'pointermove', 76, 15); // '3'
      dispatchPointerAt(plate, 'pointermove', 76, 85); // 'R'
      dispatchPointerAt(plate, 'pointerup', 76, 85);
    });

    expect(onSelectGear.mock.calls).toEqual([['1'], ['2'], ['3'], ['R']]);
    expect(onSelectNeutral).toHaveBeenCalledTimes(1);
  });

  it('disables buttons when disabled prop is true', async () => {
    const onSelectGear = vi.fn();
    await act(async () => {
      root.render(<GearBox variant="hgate" activeGear="R" onSelectGear={onSelectGear} disabled />);
    });
    const gR = container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement;
    expect(gR.disabled).toBe(true);
    await act(async () => {
      gR.click();
    });
    expect(onSelectGear).not.toHaveBeenCalled();
  });
});
