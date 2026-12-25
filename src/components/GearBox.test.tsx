// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GearBox } from './GearBox.tsx';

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

  it('renders 3rd, 2nd, 1st, and R gears, highlights active gear, and fires onSelectGear even on re-tap', async () => {
    const onSelectGear = vi.fn();

    await act(async () => {
      root.render(<GearBox activeGear="2" onSelectGear={onSelectGear} />);
    });

    const g3 = container.querySelector('[data-testid="gear-btn-3"]') as HTMLButtonElement;
    const g2 = container.querySelector('[data-testid="gear-btn-2"]') as HTMLButtonElement;
    const g1 = container.querySelector('[data-testid="gear-btn-1"]') as HTMLButtonElement;
    const gR = container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement;

    expect(g3.getAttribute('aria-pressed')).toBe('false');
    expect(g2.getAttribute('aria-pressed')).toBe('true');
    expect(g1.getAttribute('aria-pressed')).toBe('false');
    expect(gR.getAttribute('aria-pressed')).toBe('false');
    expect(gR.textContent).toContain('-50%');

    await act(async () => {
      g2.click();
      gR.click();
      g3.click();
    });

    expect(onSelectGear.mock.calls).toEqual([['2'], ['R'], ['3']]);
  });

  it('disables all buttons when disabled prop is true', async () => {
    const onSelectGear = vi.fn();

    await act(async () => {
      root.render(<GearBox activeGear="R" onSelectGear={onSelectGear} disabled />);
    });

    const gR = container.querySelector('[data-testid="gear-btn-R"]') as HTMLButtonElement;
    expect(gR.disabled).toBe(true);
    expect(gR.getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      gR.click();
    });
    expect(onSelectGear).not.toHaveBeenCalled();
  });
});
