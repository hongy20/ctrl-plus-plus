// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { VehicleStage } from './VehicleStage.tsx';

describe('VehicleStage (src/components/VehicleStage.tsx)', () => {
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

  it('shows hand stop badge, centered 0% indicator, 4-wheel treads, and dashed guides when stopped and straight', async () => {
    await act(async () => {
      root.render(
        <VehicleStage
          activeGear={null}
          speedPct={0}
          steerPct={0}
          isCentered
          isInverted={false}
          isBraking={false}
          floorX={0}
          floorY={0}
          floorHeadingDeg={0}
          wheelTreadOffsetPx={0}
        />,
      );
    });

    expect(container.querySelector('[data-testid="vehicle-stop-badge"]')?.textContent).toContain('✋');
    expect(container.querySelector('[data-testid="steer-center-indicator"]')?.getAttribute('data-centered')).toBe('true');
    expect(container.querySelector('[data-testid="steer-center-indicator"]')?.textContent).toBe('CENTERED · 0%');
    expect(container.querySelector('[data-testid="steer-trajectory-arc"]')).toBeNull();
    expect(container.querySelector('[data-testid="steer-max-guide-left"]')?.getAttribute('stroke-dasharray')).toBe('4 4');
    expect(container.querySelector('[data-testid="steer-max-guide-right"]')?.getAttribute('stroke-dasharray')).toBe('4 4');

    // All 4 wheels render tread groups at 0 offset
    for (const id of ['wheel-tread-fl', 'wheel-tread-fr', 'wheel-tread-rl', 'wheel-tread-rr']) {
      expect(container.querySelector(`[data-testid="${id}"]`)?.getAttribute('transform')).toBe('translate(0 0.00)');
    }

    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('STOP');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('0%');
  });

  it('rotates and translates floor, animates all 4 wheel treads, and draws trajectory arc while turning in motion', async () => {
    await act(async () => {
      root.render(
        <VehicleStage
          activeGear="2"
          speedPct={65}
          steerPct={100}
          isCentered={false}
          isInverted
          isBraking
          floorX={12.5}
          floorY={24.5}
          floorHeadingDeg={18.25}
          wheelTreadOffsetPx={6.5}
        />,
      );
    });

    expect(container.querySelector('[data-testid="vehicle-stop-badge"]')).toBeNull();
    expect(container.querySelector('[data-testid="vehicle-inverted-badge"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="steer-trajectory-arc"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="vehicle-floor-pattern"]')?.getAttribute('patternTransform')).toBe(
      'translate(120 150) rotate(-18.25) translate(-12.50 -24.50)',
    );
    for (const id of ['wheel-tread-fl', 'wheel-tread-fr', 'wheel-tread-rl', 'wheel-tread-rr']) {
      expect(container.querySelector(`[data-testid="${id}"]`)?.getAttribute('transform')).toBe('translate(0 6.50)');
    }
    expect(container.querySelector('[data-testid="front-wheel-left"]')?.getAttribute('transform')).toBe('rotate(32.0)');
    expect(container.querySelector('[data-testid="front-wheel-right"]')?.getAttribute('transform')).toBe('rotate(32.0)');
    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('2');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('+65%');
    expect(container.querySelector('[data-testid="dashboard-steer"]')?.textContent).toBe('RIGHT 100%');

    // Left reverse state
    await act(async () => {
      root.render(
        <VehicleStage
          activeGear="R"
          speedPct={-50}
          steerPct={-50}
          isCentered={false}
          isInverted={false}
          isBraking={false}
          floorX={0}
          floorY={0}
          floorHeadingDeg={0}
          wheelTreadOffsetPx={3}
        />,
      );
    });

    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('R');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('-50%');
    expect(container.querySelector('[data-testid="dashboard-steer"]')?.textContent).toBe('LEFT 50%');
    expect(container.querySelector('[data-testid="front-wheel-left"]')?.getAttribute('transform')).toBe('rotate(-16.0)');
  });
});
