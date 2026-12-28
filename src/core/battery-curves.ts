import { HUB_BATTERY_CELL_COUNT } from './constants.ts';
import type { BatteryType } from './contracts.ts';

/** Per-cell `[millivolts, percent]` breakpoints, sorted ascending by voltage. */
export type BatteryCurvePoint = readonly [number, number];

/**
 * Per-cell discharge lookup tables.
 * - alkaline: Energizer E91 AA, 50 mA intermittent load; 0% at 0.90 V/cell.
 * - nimh: Energizer NH15-2300 AA, 0.1C load; 0% at 1.00 V/cell.
 */
export const BATTERY_CURVES: Record<BatteryType, readonly BatteryCurvePoint[]> = {
  alkaline: [
    [900, 0],
    [989, 5],
    [1051, 10],
    [1100, 15],
    [1147, 20],
    [1184, 25],
    [1208, 30],
    [1226, 35],
    [1241, 40],
    [1256, 45],
    [1271, 50],
    [1286, 55],
    [1303, 60],
    [1321, 65],
    [1340, 70],
    [1360, 75],
    [1382, 80],
    [1406, 85],
    [1435, 90],
    [1467, 95],
    [1500, 100],
  ],
  nimh: [
    [1000, 0],
    [1154, 5],
    [1191, 10],
    [1215, 15],
    [1232, 20],
    [1244, 25],
    [1253, 30],
    [1260, 35],
    [1265, 40],
    [1268, 45],
    [1271, 50],
    [1273, 60],
    [1275, 75],
    [1279, 80],
    [1290, 85],
    [1309, 90],
    [1336, 95],
    [1440, 100],
  ],
};

/** Estimate pack percentage (clamped integer 0..100) from pack millivolts. */
export function estimateBatteryPctFromVoltage(
  voltageMv: number,
  batteryType: BatteryType,
  cellCount: number = HUB_BATTERY_CELL_COUNT,
): number {
  const curve = BATTERY_CURVES[batteryType];
  const perCellMv = voltageMv / cellCount;
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (!first || !last || !Number.isFinite(perCellMv) || perCellMv <= first[0]) {
    return 0;
  }
  if (perCellMv >= last[0]) {
    return 100;
  }
  for (let i = 1; i < curve.length; i += 1) {
    const hi = curve[i];
    const lo = curve[i - 1];
    if (hi && lo && perCellMv <= hi[0]) {
      const ratio = (perCellMv - lo[0]) / (hi[0] - lo[0]);
      return Math.round(lo[1] + ratio * (hi[1] - lo[1]));
    }
  }
  return 100;
}

/** 5-stop battery color bands from low (red) through orange, amber, and lime to full (green). */
export const BATTERY_COLOR_BANDS = [
  { startPct: 0, endPct: 15, color: '#ef4444' },
  { startPct: 15, endPct: 35, color: '#f97316' },
  { startPct: 35, endPct: 55, color: '#eab308' },
  { startPct: 55, endPct: 80, color: '#84cc16' },
  { startPct: 80, endPct: 100, color: '#22c55e' },
] as const;

/** Maps battery percentage (0..100) to a 5-stop red -> orange -> amber -> lime -> green hex color. */
export function getBatteryBarColor(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  if (clamped < 15) return '#ef4444';
  if (clamped < 35) return '#f97316';
  if (clamped < 55) return '#eab308';
  if (clamped < 80) return '#84cc16';
  return '#22c55e';
}
