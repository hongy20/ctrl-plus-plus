import { BATTERY_CURVES, estimateBatteryPctFromVoltage } from '../core/battery-curves.ts';
import { HUB_BATTERY_CELL_COUNT, LOW_BATTERY_CUTOFF_PCT } from '../core/constants.ts';
import { BATTERY_TYPES, type BatteryType } from '../core/contracts.ts';

export interface BatteryCurvePreviewProps {
  selected: BatteryType;
  /** Live pack voltage; the marker is hidden while null. */
  voltageMv: number | null;
  /** Curved battery estimate for the marker; estimated from `voltageMv` when null. */
  batteryPct: number | null;
}

const WIDTH = 300;
const HEIGHT = 160;
const PAD_LEFT = 30;
const PAD_RIGHT = 8;
const PAD_TOP = 8;
const PAD_BOTTOM = 22;
const MIN_V = 5.0;
const MAX_V = 9.6;
const X_TICKS_V = [5, 6, 7, 8, 9];
const Y_TICKS_PCT = [0, 50, 100];

const CURVE_COLORS: Record<BatteryType, string> = {
  alkaline: '#38bdf8',
  nimh: '#34d399',
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function xForVolts(volts: number): number {
  const ratio = (clamp(volts, MIN_V, MAX_V) - MIN_V) / (MAX_V - MIN_V);
  return PAD_LEFT + ratio * (WIDTH - PAD_LEFT - PAD_RIGHT);
}

function yForPct(pct: number): number {
  const ratio = clamp(pct, 0, 100) / 100;
  return HEIGHT - PAD_BOTTOM - ratio * (HEIGHT - PAD_TOP - PAD_BOTTOM);
}

function curvePoints(type: BatteryType): string {
  return BATTERY_CURVES[type]
    .map(([cellMv, pct]) => {
      const volts = (cellMv * HUB_BATTERY_CELL_COUNT) / 1000;
      return `${xForVolts(volts).toFixed(1)},${yForPct(pct).toFixed(1)}`;
    })
    .join(' ');
}

/** Inline SVG discharge curve (6× AA pack voltage → battery %) for both chemistries. */
export function BatteryCurvePreview({ selected, voltageMv, batteryPct }: BatteryCurvePreviewProps) {
  const markerPct =
    voltageMv === null ? null : (batteryPct ?? estimateBatteryPctFromVoltage(voltageMv, selected));
  const drawOrder = BATTERY_TYPES.filter((t) => t !== selected).concat(selected);

  return (
    <svg
      data-testid="battery-curve-svg"
      role="img"
      aria-label={`Battery discharge curve (${selected})`}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full max-w-sm rounded bg-slate-950"
    >
      {X_TICKS_V.map((v) => (
        <text
          key={`x-${v}`}
          x={xForVolts(v)}
          y={HEIGHT - 6}
          textAnchor="middle"
          className="fill-slate-400 text-[9px]"
        >
          {v}V
        </text>
      ))}
      {Y_TICKS_PCT.map((pct) => (
        <text
          key={`y-${pct}`}
          x={PAD_LEFT - 4}
          y={yForPct(pct) + 3}
          textAnchor="end"
          className="fill-slate-400 text-[9px]"
        >
          {pct}%
        </text>
      ))}
      <line
        data-testid="battery-curve-cutoff"
        x1={PAD_LEFT}
        x2={WIDTH - PAD_RIGHT}
        y1={yForPct(LOW_BATTERY_CUTOFF_PCT)}
        y2={yForPct(LOW_BATTERY_CUTOFF_PCT)}
        stroke="#f87171"
        strokeDasharray="4 3"
        strokeWidth={1}
      />
      {drawOrder.map((type) => (
        <polyline
          key={type}
          data-testid={`battery-curve-${type}`}
          data-selected={type === selected ? 'true' : 'false'}
          points={curvePoints(type)}
          fill="none"
          stroke={CURVE_COLORS[type]}
          strokeWidth={type === selected ? 2.5 : 1}
          strokeOpacity={type === selected ? 1 : 0.3}
        />
      ))}
      {voltageMv !== null && markerPct !== null && (
        <circle
          data-testid="battery-curve-marker"
          cx={xForVolts(voltageMv / 1000)}
          cy={yForPct(markerPct)}
          r={4}
          fill="#facc15"
          stroke="#0f172a"
          strokeWidth={1}
        />
      )}
    </svg>
  );
}
