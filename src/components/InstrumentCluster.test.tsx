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
    tempDeciC: 285,
    speedMps: 0.45,
    targetSpeedMps: 0.675,
    maxSpeedMps: 0.9,
    activeGear: '3',
    steerPct: 25,
    tiltDeg: 19.5,
    isCentered: false,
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

  it('renders battery/temp left without voltage, semi-transparent racing yoke + colored tilt zones center, and clean speedometer right without speed/% overlays', async () => {
    await act(async () => {
      root.render(<InstrumentCluster {...makeProps()} />);
    });

    const cluster = container.querySelector('[data-testid="instrument-cluster"]') as HTMLElement;
    expect(cluster).not.toBeNull();
    expect(cluster.querySelectorAll('button')).toHaveLength(0);
    expect(cluster.querySelector('[data-testid="vehicle-stage"]')).toBeNull();
    expect(cluster.querySelector('[data-testid="telltale-flip"]')).toBeNull();

    // Removed voltage & speed/% overlays
    expect(cluster.querySelector('[data-testid="cluster-voltage"]')).toBeNull();
    expect(cluster.querySelector('[data-testid="cluster-speed-mps"]')).toBeNull();
    expect(cluster.querySelector('[data-testid="cluster-speed-pct"]')).toBeNull();

    // Left pod: battery + temperature with green full battery bar
    const leftPod = container.querySelector('[data-testid="cluster-pod-left"]') as SVGGElement;
    expect(leftPod.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('82%');
    expect(leftPod.querySelector('[data-testid="cluster-battery-bar"]')?.getAttribute('stroke')).toBe('#22c55e');
    expect(leftPod.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('28.5°C');

    // Center pod: semi-transparent backdrop, 5 colored tilt zones (-12°..+12° straight), raw tilt needle, enlarged non-round racing yoke
    const centerPod = container.querySelector('[data-testid="cluster-pod-center"]') as SVGGElement;
    expect(centerPod.querySelector('[data-testid="cluster-steering-backdrop"]')).not.toBeNull();
    expect(centerPod.querySelector('[data-testid="tilt-zone-left-max"]')).not.toBeNull();
    expect(centerPod.querySelector('[data-testid="tilt-zone-left"]')).not.toBeNull();
    expect(centerPod.querySelector('[data-testid="tilt-zone-center"]')).not.toBeNull();
    expect(centerPod.querySelector('[data-testid="tilt-zone-right"]')).not.toBeNull();
    expect(centerPod.querySelector('[data-testid="tilt-zone-right-max"]')).not.toBeNull();
    expect(centerPod.textContent).toContain('12°');

    const tiltNeedle = centerPod.querySelector('[data-testid="cluster-tilt-needle"]') as SVGGElement;
    // 19.5 * 1.5 = 29.25 -> 29.3°
    expect(tiltNeedle.getAttribute('transform')).toContain('rotate(29.3)');
    expect(centerPod.querySelector('[data-testid="cluster-tilt-deg"]')?.textContent).toBe(
      'TILT +19.5°',
    );

    const wheel = centerPod.querySelector('[data-testid="cluster-steering-wheel"]') as SVGGElement;
    expect(wheel.getAttribute('data-yoke-width')).toBe('124');
    expect(wheel.querySelector('circle[r="30"]')).toBeNull();
    expect(wheel.querySelector('path')).not.toBeNull();
    expect(wheel.getAttribute('transform')).toContain('rotate(22.5)');
    expect(centerPod.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('R 25%');

    // Right pod: speedometer + gear window
    const rightPod = container.querySelector('[data-testid="cluster-pod-right"]') as SVGGElement;
    expect(rightPod.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('3');
    // Measured speed 0.45 / 0.90 = 50% -> 150 + 120 = 270°
    const needle = rightPod.querySelector('[data-testid="cluster-speed-needle"]') as SVGGElement;
    expect(needle.getAttribute('transform')).toContain('rotate(270.0)');
    expect(needle.querySelector('polygon')?.getAttribute('fill')).toBe('#ef4444');
    // Target speed 0.675 / 0.90 = 75% -> 150 + 180 = 330°
    expect(rightPod.querySelector('[data-testid="cluster-target-highlight"]')).not.toBeNull();
    const targetMarker = rightPod.querySelector(
      '[data-testid="cluster-target-marker"]',
    ) as SVGGElement;
    expect(targetMarker.getAttribute('transform')).toContain('rotate(330.0)');

    // Once current speed matches target speed, red hand aligns exactly with blue target marker
    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ speedMps: 0.675, targetSpeedMps: 0.675 })} />);
    });
    expect(
      (container.querySelector('[data-testid="cluster-speed-needle"]') as SVGGElement).getAttribute(
        'transform',
      ),
    ).toBe(
      (container.querySelector('[data-testid="cluster-target-marker"]') as SVGGElement).getAttribute(
        'transform',
      ),
    );
  });

  it('tracks raw phone tilt independently inside deadzone while racing yoke syncs to live vehicle steering', async () => {
    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            tiltDeg: 5,
            isCentered: true,
            steerPct: -60,
          })}
        />,
      );
    });

    const tiltNeedle = container.querySelector('[data-testid="cluster-tilt-needle"]') as SVGGElement;
    expect(tiltNeedle.getAttribute('transform')).toContain('rotate(7.5)');
    expect(container.querySelector('[data-testid="cluster-tilt-deg"]')?.textContent).toBe(
      'TILT +5.0°',
    );
    const wheel = container.querySelector('[data-testid="cluster-steering-wheel"]') as SVGGElement;
    expect(wheel.getAttribute('transform')).toContain('rotate(-54.0)');
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('L 60%');
  });

  it('updates all 5 telltales, stall directions, and steering wheel rotation without flip', async () => {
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
            steerPct: -60,
            tiltDeg: -35,
            activeGear: 'R',
            speedMps: -0.45,
            targetSpeedMps: -0.45,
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
    expect(container.querySelector('[data-testid="telltale-flip"]')).toBeNull();
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('R');
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('L 60%');
    expect(
      container.querySelector('[data-testid="cluster-steering-wheel"]')?.getAttribute('transform'),
    ).toContain('rotate(-54.0)');
    // -35 * 1.5 = -52.5°
    expect(
      container.querySelector('[data-testid="cluster-tilt-needle"]')?.getAttribute('transform'),
    ).toContain('rotate(-52.5)');

    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            connected: false,
            isHeadingHoldActive: false,
            isBraking: false,
            stallDirection: 'reverse',
            isManeuverActive: false,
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
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('R 80%');
    expect(
      container.querySelector('[data-testid="cluster-steering-wheel"]')?.getAttribute('transform'),
    ).toContain('rotate(72.0)');
  });

  it('renders null telemetry fallbacks, hides target highlight at 0 target, and shows idle stall label', async () => {
    await act(async () => {
      root.render(
        <InstrumentCluster
          {...makeProps({
            batteryPct: null,
            tempDeciC: null,
            speedMps: 0,
            targetSpeedMps: 0,
            maxSpeedMps: 0,
            activeGear: null,
            steerPct: 0,
            tiltDeg: 0,
            isCentered: true,
            stallDirection: null,
          })}
        />,
      );
    });

    expect(container.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('--');
    expect(container.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('--');
    expect(container.querySelector('[data-testid="cluster-gear"]')?.textContent).toBe('N');
    expect(container.querySelector('[data-testid="cluster-steer"]')?.textContent).toBe('0° CTR');
    expect(container.querySelector('[data-testid="cluster-target-highlight"]')).toBeNull();
    expect(container.querySelector('[data-testid="cluster-target-marker"]')).toBeNull();
    expect(container.querySelector('[data-testid="telltale-stall"]')?.textContent).toContain('STL');
    expect(
      container.querySelector('[data-testid="telltale-stall"]')?.getAttribute('data-active'),
    ).toBe('false');
  });

  it('renders 5-band color-coded battery bar and high-temperature warning states', async () => {
    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ batteryPct: 8, tempDeciC: 550 })} />);
    });
    expect(container.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('8%');
    expect(container.querySelector('[data-testid="cluster-battery-bar"]')?.getAttribute('stroke')).toBe('#ef4444');
    expect(container.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('55.0°C');

    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ batteryPct: 22, tempDeciC: 440 })} />);
    });
    expect(container.querySelector('[data-testid="cluster-battery"]')?.textContent).toBe('22%');
    expect(container.querySelector('[data-testid="cluster-battery-bar"]')?.getAttribute('stroke')).toBe('#f97316');
    expect(container.querySelector('[data-testid="cluster-temp"]')?.textContent).toBe('44.0°C');

    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ batteryPct: 45 })} />);
    });
    expect(container.querySelector('[data-testid="cluster-battery-bar"]')?.getAttribute('stroke')).toBe('#eab308');

    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ batteryPct: 68 })} />);
    });
    expect(container.querySelector('[data-testid="cluster-battery-bar"]')?.getAttribute('stroke')).toBe('#84cc16');

    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ batteryPct: 82 })} />);
    });
    expect(container.querySelector('[data-testid="cluster-battery-bar"]')?.getAttribute('stroke')).toBe('#22c55e');
  });

  it('dims tilt indicator to TILT OFF and zeros needle when tiltDisabled is true', async () => {
    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ tiltDeg: 20 })} />);
    });
    expect(
      container.querySelector('[data-testid="cluster-tilt-indicator"]')?.getAttribute('data-disabled'),
    ).toBe('false');

    await act(async () => {
      root.render(<InstrumentCluster {...makeProps({ tiltDeg: 20, tiltDisabled: true })} />);
    });
    expect(
      container.querySelector('[data-testid="cluster-tilt-indicator"]')?.getAttribute('data-disabled'),
    ).toBe('true');
    expect(container.querySelector('[data-testid="cluster-tilt-deg"]')?.textContent).toBe('TILT OFF');
    expect(
      container.querySelector('[data-testid="cluster-tilt-needle"]')?.getAttribute('transform'),
    ).toContain('rotate(0.0)');
  });
});
