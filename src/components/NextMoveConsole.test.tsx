// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextMoveConsole, type NextMoveConsoleProps } from './NextMoveConsole.tsx';

const ALL_IDS = [
  'uturn-left',
  'forward_left_90',
  'reverse_left_90',
  'reverse_uturn_180',
  'reverse_right_90',
  'forward_right_90',
  'uturn-right',
] as const;

function makeProps(overrides: Partial<NextMoveConsoleProps> = {}): NextMoveConsoleProps {
  return {
    driverState: 'READY',
    stallDirection: null,
    isBraking: false,
    isManeuverActive: false,
    activeManeuverLabel: null,
    canRunRecoveryManeuver: true,
    canRunUTurn: true,
    canEmergencyStop: true,
    onRunRecovery: vi.fn(),
    onRunUTurn: vi.fn(),
    onEmergencyStop: vi.fn(),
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

  const btn = (id: string) =>
    container.querySelector(`[data-testid="next-move-${id}"]`) as HTMLButtonElement;
  const estopBtn = () =>
    container.querySelector('[data-testid="cockpit-estop-btn"]') as HTMLButtonElement;

  it('renders kill-switch E-STOP plus all 7 centered road-sign icons and enables only U-turns in stopped READY', async () => {
    const onRunUTurn = vi.fn();
    const onEmergencyStop = vi.fn();
    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ onRunUTurn, onEmergencyStop })} />);
    });

    const shell = container.querySelector('[data-testid="next-move-console"]') as HTMLElement;
    expect(shell.className).toContain('h-14');
    expect(shell.querySelectorAll('button')).toHaveLength(8);
    expect(shell.querySelector('.justify-center')).not.toBeNull();
    expect(estopBtn()).not.toBeNull();
    expect(estopBtn().querySelector('[data-testid="estop-icon"]')).not.toBeNull();
    expect(estopBtn().disabled).toBe(false);
    expect(estopBtn().getAttribute('data-prohibited')).toBeNull();

    for (const id of ALL_IDS) {
      expect(btn(id)).not.toBeNull();
      expect(btn(id).querySelector('svg')).not.toBeNull();
    }

    expect(btn('uturn-left').disabled).toBe(false);
    expect(btn('uturn-left').getAttribute('data-prohibited')).toBe('false');
    expect(btn('uturn-right').disabled).toBe(false);
    expect(btn('reverse_uturn_180').disabled).toBe(true);
    expect(btn('reverse_uturn_180').getAttribute('data-prohibited')).toBe('true');

    await act(async () => {
      estopBtn().click();
      btn('uturn-left').click();
      btn('uturn-right').click();
    });
    expect(onEmergencyStop).toHaveBeenCalledTimes(1);
    expect(onRunUTurn.mock.calls).toEqual([
      ['left', 'U-Turn Left'],
      ['right', 'U-Turn Right'],
    ]);
  });

  it('enables only the 3 reverse escapes on forward stall and prohibits the other 4 including U-turns', async () => {
    const onRunRecovery = vi.fn();
    await act(async () => {
      root.render(
        <NextMoveConsole
          {...makeProps({ stallDirection: 'forward', canRunRecoveryManeuver: true, onRunRecovery })}
        />,
      );
    });

    expect(estopBtn().disabled).toBe(false);
    for (const enabledId of ['reverse_left_90', 'reverse_uturn_180', 'reverse_right_90']) {
      expect(btn(enabledId).disabled).toBe(false);
      expect(btn(enabledId).getAttribute('data-prohibited')).toBe('false');
    }
    for (const disabledId of ['uturn-left', 'forward_left_90', 'forward_right_90', 'uturn-right']) {
      expect(btn(disabledId).disabled).toBe(true);
      expect(btn(disabledId).getAttribute('data-prohibited')).toBe('true');
    }

    await act(async () => {
      btn('reverse_left_90').click();
      btn('reverse_uturn_180').click();
      btn('reverse_right_90').click();
    });
    expect(onRunRecovery.mock.calls).toEqual([
      ['reverse_left_90', 'Rev + Left 90°'],
      ['reverse_uturn_180', 'Rev + 180°'],
      ['reverse_right_90', 'Rev + Right 90°'],
    ]);
  });

  it('enables only the 2 forward pull-outs on reverse stall and prohibits the other 5', async () => {
    const onRunRecovery = vi.fn();
    await act(async () => {
      root.render(
        <NextMoveConsole {...makeProps({ stallDirection: 'reverse', onRunRecovery })} />,
      );
    });

    expect(estopBtn().disabled).toBe(false);
    expect(btn('forward_left_90').disabled).toBe(false);
    expect(btn('forward_right_90').disabled).toBe(false);
    for (const disabledId of [
      'uturn-left',
      'reverse_left_90',
      'reverse_uturn_180',
      'reverse_right_90',
      'uturn-right',
    ]) {
      expect(btn(disabledId).disabled).toBe(true);
      expect(btn(disabledId).getAttribute('data-prohibited')).toBe('true');
    }

    await act(async () => {
      btn('forward_left_90').click();
      btn('forward_right_90').click();
    });
    expect(onRunRecovery.mock.calls).toEqual([
      ['forward_left_90', 'Fwd Left 90°'],
      ['forward_right_90', 'Fwd Right 90°'],
    ]);
  });

  it('disables all 7 maneuver icons while driving, braking, or maneuvering while keeping E-STOP enabled when connected', async () => {
    await act(async () => {
      root.render(
        <NextMoveConsole
          {...makeProps({ isManeuverActive: true, activeManeuverLabel: 'Rev + Right 90°' })}
        />,
      );
    });
    expect(container.querySelector('[data-testid="next-move-active"]')?.textContent).toContain(
      'Rev + Right 90°',
    );
    expect(btn('reverse_right_90').getAttribute('data-active')).toBe('true');
    expect(estopBtn().disabled).toBe(false);
    for (const id of ALL_IDS) {
      expect(btn(id).disabled).toBe(true);
    }

    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ driverState: 'DRIVING' })} />);
    });
    expect(container.querySelector('[data-testid="next-move-idle"]')).not.toBeNull();
    expect(estopBtn().disabled).toBe(false);
    for (const id of ALL_IDS) {
      expect(btn(id).disabled).toBe(true);
      expect(btn(id).getAttribute('data-prohibited')).toBe('true');
    }

    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ driverState: 'READY', isBraking: true })} />);
    });
    expect(estopBtn().disabled).toBe(false);
    for (const id of ALL_IDS) {
      expect(btn(id).disabled).toBe(true);
    }

    await act(async () => {
      root.render(<NextMoveConsole {...makeProps({ canEmergencyStop: false })} />);
    });
    expect(estopBtn().disabled).toBe(true);
  });
});
