import { describe, expect, it } from 'vitest';
import { BATTERY_CURVES, estimateBatteryPctFromVoltage } from './battery-curves.ts';

describe('battery curves', () => {
  it('maps spec anchor voltages for alkaline', () => {
    expect(estimateBatteryPctFromVoltage(9000, 'alkaline')).toBe(100);
    expect(estimateBatteryPctFromVoltage(7626, 'alkaline')).toBe(50);
    expect(estimateBatteryPctFromVoltage(6306, 'alkaline')).toBe(10);
    expect(estimateBatteryPctFromVoltage(5400, 'alkaline')).toBe(0);
  });

  it('maps spec anchor voltages for nimh', () => {
    expect(estimateBatteryPctFromVoltage(8640, 'nimh')).toBe(100);
    expect(estimateBatteryPctFromVoltage(7626, 'nimh')).toBe(50);
    expect(estimateBatteryPctFromVoltage(7146, 'nimh')).toBe(10);
    expect(estimateBatteryPctFromVoltage(6000, 'nimh')).toBe(0);
  });

  it('hits every breakpoint exactly', () => {
    for (const type of ['alkaline', 'nimh'] as const) {
      for (const [mv, pct] of BATTERY_CURVES[type]) {
        expect(estimateBatteryPctFromVoltage(mv * 6, type)).toBe(pct);
      }
    }
  });

  it('interpolates linearly and rounds between breakpoints', () => {
    // Midway between 1051 (10%) and 1100 (15%) per cell => 12.5 -> 13
    expect(estimateBatteryPctFromVoltage(((1051 + 1100) / 2) * 6, 'alkaline')).toBe(13);
    // 6.80 V pack = 1133.3 mV/cell
    expect(estimateBatteryPctFromVoltage(6800, 'alkaline')).toBe(19);
    expect(estimateBatteryPctFromVoltage(6800, 'nimh')).toBe(4);
  });

  it('clamps outside the curve and handles invalid input', () => {
    expect(estimateBatteryPctFromVoltage(12000, 'alkaline')).toBe(100);
    expect(estimateBatteryPctFromVoltage(3000, 'nimh')).toBe(0);
    expect(estimateBatteryPctFromVoltage(Number.NaN, 'nimh')).toBe(0);
  });

  it('honors a custom cell count', () => {
    expect(estimateBatteryPctFromVoltage(1271 * 4, 'alkaline', 4)).toBe(50);
  });

  it('has strictly ascending tables', () => {
    for (const curve of Object.values(BATTERY_CURVES)) {
      for (let i = 1; i < curve.length; i += 1) {
        expect(curve[i]?.[0]).toBeGreaterThan(curve[i - 1]?.[0] ?? 0);
        expect(curve[i]?.[1]).toBeGreaterThan(curve[i - 1]?.[1] ?? 0);
      }
    }
  });

  it('maps battery percentage to 5-band red-to-green colors', async () => {
    const { BATTERY_COLOR_BANDS, getBatteryBarColor } = await import('./battery-curves.ts');
    expect(BATTERY_COLOR_BANDS).toHaveLength(5);
    expect(getBatteryBarColor(-5)).toBe('#ef4444');
    expect(getBatteryBarColor(0)).toBe('#ef4444');
    expect(getBatteryBarColor(10)).toBe('#ef4444');
    expect(getBatteryBarColor(25)).toBe('#f97316');
    expect(getBatteryBarColor(45)).toBe('#eab308');
    expect(getBatteryBarColor(65)).toBe('#84cc16');
    expect(getBatteryBarColor(85)).toBe('#22c55e');
    expect(getBatteryBarColor(100)).toBe('#22c55e');
    expect(getBatteryBarColor(120)).toBe('#22c55e');
  });
});
