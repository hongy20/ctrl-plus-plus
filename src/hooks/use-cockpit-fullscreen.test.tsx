// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useCockpitFullscreen, type CockpitFullscreenState } from './use-cockpit-fullscreen.ts';

function Harness({
  active,
  onViolation,
  onState,
}: {
  active: boolean;
  onViolation: (reason: string) => void;
  onState: (state: CockpitFullscreenState) => void;
}) {
  onState(useCockpitFullscreen({ active, onViolation }));
  return null;
}

describe('useCockpitFullscreen (src/hooks/use-cockpit-fullscreen.ts)', () => {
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
    vi.restoreAllMocks();
  });

  it('requests fullscreen and landscape lock, fires violation on unexpected fullscreen exit, and bypasses on silent exit', async () => {
    let fsEl: Element | null = null;
    const reqFs = vi.fn(async () => {
      fsEl = document.documentElement;
    });
    const exitFs = vi.fn(async () => {
      fsEl = null;
    });
    const lock = vi.fn(async () => undefined);
    const unlock = vi.fn();

    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: reqFs,
    });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFs });
    Object.defineProperty(screen, 'orientation', {
      configurable: true,
      value: { angle: 90, lock, unlock },
    });

    const onViolation = vi.fn();
    let api!: CockpitFullscreenState;
    await act(async () => {
      root.render(<Harness active={true} onViolation={onViolation} onState={(s) => (api = s)} />);
    });

    expect(api.isFullscreenSupported).toBe(true);
    await act(async () => {
      await api.enterCockpit();
    });
    expect(reqFs).toHaveBeenCalledTimes(1);
    expect(lock).toHaveBeenCalledWith('landscape');

    // Unexpected fullscreen exit triggers violation
    fsEl = null;
    await act(async () => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(onViolation).toHaveBeenCalledWith('Exited fullscreen mode');

    // Re-enter and exit silently -> no second violation
    onViolation.mockClear();
    await act(async () => {
      await api.enterCockpit();
    });
    await act(async () => {
      await api.exitCockpitSilently();
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(exitFs).toHaveBeenCalledTimes(1);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(onViolation).not.toHaveBeenCalled();
  });

  it('falls back to portrait-rotation violation when Fullscreen API is unavailable', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 844 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 390 });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((q: string) => ({
        matches: q.includes('landscape') ? window.innerWidth >= window.innerHeight : false,
      })),
    });

    const onViolation = vi.fn();
    let api!: CockpitFullscreenState;
    await act(async () => {
      root.render(<Harness active={true} onViolation={onViolation} onState={(s) => (api = s)} />);
    });

    expect(api.isFullscreenSupported).toBe(false);
    expect(api.isLandscape).toBe(true);

    await act(async () => {
      await api.enterCockpit();
    });

    // Rotate to portrait
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    await act(async () => {
      window.dispatchEvent(new Event('orientationchange'));
    });
    expect(api.isLandscape).toBe(false);
    expect(onViolation).toHaveBeenCalledWith('Rotated out of landscape mode');
  });

  it('handles rejected requestFullscreen and orientation.lock gracefully', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: vi.fn(async () => {
        throw new Error('denied');
      }),
    });
    Object.defineProperty(screen, 'orientation', {
      configurable: true,
      value: {
        angle: 0,
        lock: vi.fn(async () => {
          throw new Error('unsupported');
        }),
      },
    });

    const onViolation = vi.fn();
    let api!: CockpitFullscreenState;
    await act(async () => {
      root.render(<Harness active={true} onViolation={onViolation} onState={(s) => (api = s)} />);
    });

    await act(async () => {
      await api.enterCockpit();
    });
    expect(onViolation).not.toHaveBeenCalled();
  });
});
