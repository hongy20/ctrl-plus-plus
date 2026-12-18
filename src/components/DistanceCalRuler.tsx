import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  DISTANCE_CAL_RULER_HALF_SPAN_METERS,
  DISTANCE_CAL_RULER_STEP_METERS,
  DISTANCE_CAL_TARGET_METERS,
} from '../core/constants.ts';

export interface DistanceCalRulerProps {
  valueMeters: number;
  theoreticalMeters?: number;
  disabled?: boolean;
  onChange: (nextMeters: number) => void;
}

const MIN_METERS = Number(
  (DISTANCE_CAL_TARGET_METERS - DISTANCE_CAL_RULER_HALF_SPAN_METERS).toFixed(2),
);
const MAX_METERS = Number(
  (DISTANCE_CAL_TARGET_METERS + DISTANCE_CAL_RULER_HALF_SPAN_METERS).toFixed(2),
);
const SPAN_METERS = MAX_METERS - MIN_METERS;
const MAJOR_TICKS_CM = [80, 90, 100, 110, 120] as const;

const clampTrackMeters = (meters: number): number =>
  Math.max(MIN_METERS, Math.min(MAX_METERS, meters));

const quantizeMeters = (meters: number): number => {
  const stepped =
    Math.round(meters / DISTANCE_CAL_RULER_STEP_METERS) * DISTANCE_CAL_RULER_STEP_METERS;
  return Math.max(DISTANCE_CAL_RULER_STEP_METERS, Number(stepped.toFixed(2)));
};

export function DistanceCalRuler({
  valueMeters,
  theoreticalMeters = DISTANCE_CAL_TARGET_METERS,
  disabled = false,
  onChange,
}: DistanceCalRulerProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const safeValue =
    Number.isFinite(valueMeters) && valueMeters > 0 ? valueMeters : DISTANCE_CAL_TARGET_METERS;
  const clampedValue = clampTrackMeters(safeValue);
  const finishPercent = ((DISTANCE_CAL_TARGET_METERS - MIN_METERS) / SPAN_METERS) * 100;
  const thumbPercent = ((clampedValue - MIN_METERS) / SPAN_METERS) * 100;

  const safeTheoretical =
    Number.isFinite(theoreticalMeters) && theoreticalMeters > 0
      ? theoreticalMeters
      : DISTANCE_CAL_TARGET_METERS;
  const previewKCal = safeValue / safeTheoretical;
  const deltaCm = Math.round((safeValue - DISTANCE_CAL_TARGET_METERS) * 100);
  const deltaLabel =
    deltaCm === 0 ? '±0 cm (exact 1.00 m)' : `${deltaCm > 0 ? '+' : ''}${deltaCm} cm vs 1.00 m`;

  const updateFromClientX = (clientX: number) => {
    const track = trackRef.current;
    if (!track || disabled) {
      return;
    }
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onChange(quantizeMeters(MIN_METERS + ratio * SPAN_METERS));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) {
      return;
    }
    updateFromClientX(event.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      onChange(quantizeMeters(safeValue - DISTANCE_CAL_RULER_STEP_METERS));
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      onChange(quantizeMeters(safeValue + DISTANCE_CAL_RULER_STEP_METERS));
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange(MIN_METERS);
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange(MAX_METERS);
    }
  };

  return (
    <div
      data-testid="distance-cal-ruler"
      className="rounded-lg border border-slate-700/70 bg-slate-900/70 p-3 text-slate-100"
    >
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Measured Floor Distance
          </div>
          <div
            data-testid="distance-cal-readout"
            className="font-mono text-lg font-semibold text-white"
          >
            {safeValue.toFixed(2)} m{' '}
            <span className="text-xs font-normal text-slate-400">({deltaLabel})</span>
          </div>
        </div>
        <div
          data-testid="distance-cal-k-preview"
          className="font-mono text-xs text-amber-300"
          title="Distance correction factor saved on Save Distance Cal"
        >
          Distance correction: {previewKCal.toFixed(3)}
        </div>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="1-meter distance calibration measured floor distance"
        aria-valuemin={MIN_METERS}
        aria-valuemax={MAX_METERS}
        aria-valuenow={Number(clampedValue.toFixed(2))}
        aria-disabled={disabled}
        data-testid="distance-cal-track"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={`relative my-3 h-12 select-none rounded-md border border-slate-700 bg-slate-950/90 ${
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-ew-resize'
        }`}
      >
        <div
          aria-hidden="true"
          style={{ left: `${finishPercent}%` }}
          className="absolute bottom-0 top-0 w-0.5 -translate-x-1/2 bg-emerald-400/90"
        />

        {MAJOR_TICKS_CM.map((cm) => {
          const pct = ((cm / 100 - MIN_METERS) / SPAN_METERS) * 100;
          return (
            <div
              key={cm}
              style={{ left: `${pct}%` }}
              className="pointer-events-none absolute top-1 -translate-x-1/2 font-mono text-[10px] text-slate-400"
            >
              {(cm / 100).toFixed(2)}m
            </div>
          );
        })}

        <div
          aria-hidden="true"
          style={{ left: `${thumbPercent}%` }}
          className="pointer-events-none absolute bottom-1.5 top-5 w-3 -translate-x-1/2 rounded-sm bg-sky-400 shadow"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            data-testid="distance-cal-step-down"
            onClick={() => onChange(quantizeMeters(safeValue - DISTANCE_CAL_RULER_STEP_METERS))}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 font-mono hover:bg-slate-700 disabled:opacity-40"
          >
            -1 cm
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="distance-cal-reset-1m"
            onClick={() => onChange(DISTANCE_CAL_TARGET_METERS)}
            className="rounded border border-emerald-700/70 bg-emerald-950/60 px-2 py-1 font-mono text-emerald-300 hover:bg-emerald-900/60 disabled:opacity-40"
          >
            1.00 m
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="distance-cal-step-up"
            onClick={() => onChange(quantizeMeters(safeValue + DISTANCE_CAL_RULER_STEP_METERS))}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 font-mono hover:bg-slate-700 disabled:opacity-40"
          >
            +1 cm
          </button>
        </div>
        <span className="text-slate-400">Drag ruler or nudge by 1 cm beyond limits</span>
      </div>
    </div>
  );
}
