// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextMoveConsole, type NextMoveConsoleProps } from './NextMoveConsole.tsx';

function makeProps(overrides: Partial<NextMoveConsoleProps> = {}): NextMoveConsoleProps {
  return {
    driverState: 'READY',
    stallDirection: null,
    isBraking: false,
    isManeuverActive: false,
    activeManeuverLabel: null,
    canRunRecoveryManeuver: true,
    canRunUTurn: true,
    onRunRecovery: vi.fn(),
    onRunUTurn: vi.fn(),
    ...overrides,
  };
}

describe('NextMoveConsole (src/components/NextMoveConsole.tsx)', () => {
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

  it('keeps fixed h-14 height across all console modes and displays active maneuver banner', async () => {
    await act(async () => {
      root.render(
        <NextMoveConsole
          {...makeProps({ isManeuverActive: true, activeManeuverLabel: 'Rev + Right 90°' })}
        />,
      );
    });
    const shell = container.querySelector('[data-testid="next-move-console"]') as HTMLElement;
    expect(shell.className).toContain('h-14');
    expect(container.querySelector('[data-testid="next-move-active"]')?.textContent).toContain(
      'Rev + Right 90°',
    );
  });

  it('shows 3 compact recovery switches on forward stall and respects disabled state', async () => {
    const onRunRecovery = vi.fn();
    await act(async () => {
      root.render(
        <NextMoveConsole
          {...makeProps({ stallDirection: 'forward', canRunRecoveryManeuver: true, onRunRecovery })}
        />,
      );
    });

    const left = container.querySelector(
      '[data-testid="next-move-reverse_left_90"]',
    ) as HTMLButtonElement;
    const uturn = container.querySelector(
      '[data-testid="next-move-reverse_uturn_180"]',
    ) as HTMLButtonElement;
    const right = container.querySelector(
      '[data-testid="next-move-reverse_right_90"]',
    ) as HTMLButtonElement;

    expect(left.textContent).toBe('↶ 90°');
    expect(uturn.textContent).toBe('↺ 180°');
    expect(right.textContent).toBe('↷ 90°');

    await act(async () => {
      left.click();
      uturn.click();
      right.click();
    });

    expect(onRunRecovery.mock.calls).toEqual([
      ['reverse_left_90', 'Rev + Left 90°'],
      ['reverse_uturn_180', 'Rev + 180°'],
      ['reverse_right_90', 'Rev + Right 90°'],
    ]);

    await act(async () => {
      root.render(
        <NextMoveConsole
          {...makeProps({ stallDirection: 'forward', canRunRecoveryManeuver: false })}
        />,
      );
    });
    expect(
      (container.querySelector('[data-testid="next-move-reverse_left_90"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('shows 2 compact recovery switches on reverse stall', async () => {
    const onRunRecovery = vi.fn();
    await act(async () => {
      root.render(
        <NextMoveConsole {...makeProps({ stallDirection: 'reverse', onRunRecovery })} />,
      );
    });

    const left = container.querySelector(
      '[data-testid="next-move-forward_left_90"]',
    ) as HTMLButtonElement;
    const right = container.querySelector(
      '[data-testid="next-move-forward_right_90"]',
    ) as HTMLButtonElement;

    expect(left.textContent).toBe('↰ 90°');
    expect(right.textContent).toBe('↱ 90°');
    expect(container.querySelector('[data-testid="next-move-reverse_uturn_180"]')).toBeNull();

    await act(async () => {
      left.click();
      right.click();
    });
    expect(onRunRecovery.mock.calls).toEqual([
      ['forward_left_90', 'Fwd Left 90°'],
      ['forward_right_90', 'Fwd Right 90°'],
    ]);
  });

  it('shows U-turn switches in stopped READY and quiet idle state while driving or braking', async () => {
    const onRunUTurn = vi.fn();
    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ onRunUTurn })} />);
    });

    const uLeft = container.querySelector(
      '[data-testid="next-move-uturn-left"]',
    ) as HTMLButtonElement;
    const uRight = container.querySelector(
      '[data-testid="next-move-uturn-right"]',
    ) as HTMLButtonElement;
    expect(uLeft.textContent).toBe('↺ 180°');
    expect(uRight.textContent).toBe('↻ 180°');

    await act(async () => {
      uLeft.click();
      uRight.click();
    });
    expect(onRunUTurn.mock.calls).toEqual([
      ['left', 'U-Turn Left'],
      ['right', 'U-Turn Right'],
    ]);

    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ canRunUTurn: false })} />);
    });
    expect(
      (container.querySelector('[data-testid="next-move-uturn-left"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ driverState: 'DRIVING' })} />);
    });
    expect(container.querySelector('[data-testid="next-move-idle"]')).not.toBeNull();

    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ driverState: 'READY', isBraking: true })} />);
    });
    expect(container.querySelector('[data-testid="next-move-idle"]')).not.toBeNull();
  });
});
