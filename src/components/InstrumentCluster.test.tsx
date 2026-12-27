// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { InstrumentCluster, type InstrumentClusterProps } from './InstrumentCluster.tsx';

function makeProps(overrides: Partial<InstrumentClusterProps> = {}): InstrumentClusterProps {
  return {
    connected: true,
    ledColor: 'cyan',
    batteryPct: 82,
    voltageMv: 8400,
    tempDeciC: 285,
    speedMps: 0.45,
    maxSpeedMps: 0.9,
    activeGear: '3',
    steerPct: 25,
    isCentered: false,
    isInverted: false,
    isBraking: false,
    isHeadingHoldActive: true,
    stallDirection: null,
    isManeuverActive: false,
    ...overrides,
  };
}

describe('InstrumentCluster (src/components/InstrumentCluster.tsx)', () => {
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

  it('renders a pure read-only 3-pod cluster with zero buttons and no vehicle stage', async () => {
    await act(async () => {
      root.render(<InstrumentCluster {...makeProps()} />);
    });

    const cluster = container.querySelector('[data-testid="instrument-cluster"]') as HTMLElement;
    expect(cluster).not.toBeNull();
    expect(cluster.querySelectorAll('button')).toHaveLength(0);
    expect(cluster.querySelector('[data-testid="vehicle-stage"]')).toBeNull();
    expect(cluster.querySelector('[data-testid="cluster-pod-left"]')).not.toBeNull();
    expect(cluster.querySelector('[data-testid="cluster-pod-center"]')).not.toBeNull();
    expect(cluster.querySelector('[data-testid="cluster-pod-right"]')).not.toBeNull();

    expect(container.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('82%');
    expect(container.querySelector('[data-testid="cluster-voltage"]')?.textContent).toBe('8.4V');
    expect(container.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('28.5°C');
    expect(container.querySelector('[data-testid="cluster-speed-mps"]')?.textContent).toBe('+0.45');
    expect(container.querySelector('[data-testid="cluster-speed-pct"]')?.textContent).toBe('+50%');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('3');
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('R 25%');

    const wheel = container.querySelector('[data-testid="cluster-steering-wheel"]') as SVGGElement;
    expect(wheel.getAttribute('transform')).toContain('rotate(22.5)');

    const needle = container.querySelector('[data-testid="cluster-speed-needle"]') as SVGGElement;
    expect(needle.getAttribute('transform')).toContain('rotate(270.0)');
  });

  it('updates all 6 telltales, stall directions, steering wheel rotation, and flip suppression', async () => {
    const active = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`)?.getAttribute('data-active');

    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            connected: true,
            isHeadingHoldActive: true,
            isBraking: true,
            stallDirection: 'forward',
            isManeuverActive: true,
            isInverted: false,
            steerPct: -60,
            activeGear: 'R',
            speedMps: -0.45,
          })}
        />,
      );
    });

    expect(active('telltale-hub')).toBe('true');
    expect(active('telltale-hold')).toBe('true');
    expect(active('telltale-brake')).toBe('true');
    expect(active('telltale-stall')).toBe('true');
    expect(container.querySelector('[data-testid="telltale-stall"]')?.textContent).toContain('FWD');
    expect(active('telltale-auto')).toBe('true');
    expect(active('telltale-flip')).toBe('false');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('R');
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('L 60%');
    expect(
      container.querySelector('[data-testid="cluster-steering-wheel"]')?.getAttribute('transform'),
    ).toContain('rotate(-54.0)');

    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            connected: false,
            isHeadingHoldActive: true,
            isBraking: false,
            stallDirection: 'reverse',
            isManeuverActive: false,
            isInverted: true,
            steerPct: 80,
          })}
        />,
      );
    });

    expect(active('telltale-hub')).toBe('false');
    expect(active('telltale-hold')).toBe('false');
    expect(active('telltale-brake')).toBe('false');
    expect(active('telltale-stall')).toBe('true');
    expect(container.querySelector('[data-testid="telltale-stall"]')?.textContent).toContain('REV');
    expect(active('telltale-auto')).toBe('false');
    expect(active('telltale-flip')).toBe('true');
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('0° FLIP');
    expect(
      container.querySelector('[data-testid="cluster-steering-wheel"]')?.getAttribute('transform'),
    ).toContain('rotate(0.0)');
  });

  it('renders null telemetry fallbacks, centered steering, and idle stall lamp label', async () => {
    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            batteryPct: null,
            voltageMv: null,
            tempDeciC: null,
            speedMps: 0,
            maxSpeedMps: 0,
            activeGear: null,
            steerPct: 0,
            isCentered: true,
            stallDirection: null,
          })}
        />,
      );
    });

    expect(container.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('--');
    expect(container.querySelector('[data-testid="cluster-voltage"]')?.textContent).toBe('--');
    expect(container.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('--');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('N');
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('0° CTR');
    expect(container.querySelector('[data-testid="telltale-stall"]')?.textContent).toContain('STL');
    expect(
      container.querySelector('[data-testid="telltale-stall"]')?.getAttribute('data-active'),
    ).toBe('false');
  });

  it('renders low-battery and high-temperature warning color states', async () => {
    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            batteryPct: 8,
            tempDeciC: 550,
          })}
        />,
      );
    });
    expect(container.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('8%');
    expect(container.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('55.0°C');

    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            batteryPct: 22,
            tempDeciC: 440,
          })}
        />,
      );
    });
    expect(container.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('22%');
    expect(container.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('44.0°C');
  });
});
