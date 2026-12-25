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

  it('shows hand stop badge, centered 0% indicator, and dashed max-angle guides when stopped and straight', async () => {
    await act(async () => {
      root.render(
        <VehicleStage
          activeGear={null}
          speedPct={0}
          steerPct={0}
          isCentered
          isInverted={false}
          isBraking={false}
          floorOffsetPx={0}
        />,
      );
    });

    expect(container.querySelector('[data-testid="vehicle-stop-badge"]')?.textContent).toContain('✋');
    expect(container.querySelector('[data-testid="steer-center-indicator"]')?.getAttribute('data-centered')).toBe('true');
    expect(container.querySelector('[data-testid="steer-center-indicator"]')?.textContent).toBe('CENTERED · 0%');
    expect(container.querySelector('[data-testid="steer-max-guide-left"]')?.getAttribute('stroke-dasharray')).toBe('4 4');
    expect(container.querySelector('[data-testid="steer-max-guide-right"]')?.getAttribute('stroke-dasharray')).toBe('4 4');
    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('STOP');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('0%');
    expect(container.querySelector('[data-testid="front-wheel-left"]')?.getAttribute('transform')).toBe('rotate(0.0)');
  });

  it('hides stop badge when moving, shifts floor pattern offset, pivots front wheels, and renders screen-down badge', async () => {
    await act(async () => {
      root.render(
        <VehicleStage
          activeGear="2"
          speedPct={65}
          steerPct={100}
          isCentered={false}
          isInverted
          isBraking
          floorOffsetPx={24.5}
        />,
      );
    });

    expect(container.querySelector('[data-testid="vehicle-stop-badge"]')).toBeNull();
    expect(container.querySelector('[data-testid="vehicle-inverted-badge"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="vehicle-floor-pattern"]')?.getAttribute('patternTransform')).toBe('translate(0 24.50)');
    expect(container.querySelector('[data-testid="front-wheel-left"]')?.getAttribute('transform')).toBe('rotate(35.0)');
    expect(container.querySelector('[data-testid="front-wheel-right"]')?.getAttribute('transform')).toBe('rotate(35.0)');
    expect(container.querySelector('[data-testid="steer-center-indicator"]')?.textContent).toBe('RIGHT 100%');
    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('2nd');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('+65%');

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
          floorOffsetPx={40}
        />,
      );
    });

    expect(container.querySelector('[data-testid="dashboard-gear"]')?.textContent).toBe('R');
    expect(container.querySelector('[data-testid="dashboard-speed"]')?.textContent).toBe('-50%');
    expect(container.querySelector('[data-testid="steer-center-indicator"]')?.textContent).toBe('LEFT 50%');
    expect(container.querySelector('[data-testid="front-wheel-left"]')?.getAttribute('transform')).toBe('rotate(-17.5)');
  });
});
