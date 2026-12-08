import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  SPEED_CAL_RULER_HALF_SPAN_METERS,
  SPEED_CAL_RULER_STEP_METERS,
  SPEED_CAL_TARGET_METERS,
} from '../core/constants.ts';

export interface SpeedCalRulerProps {
  valueMeters: number;
  theoreticalMeters: number;
  disabled?: boolean;
  onChange: (meters: number) => void;
}

const MIN_METERS = Number(
  (SPEED_CAL_TARGET_METERS - SPEED_CAL_RULER_HALF_SPAN_METERS).toFixed(2),
);
const MAX_METERS = Number(
  (SPEED_CAL_TARGET_METERS + SPEED_CAL_RULER_HALF_SPAN_METERS).toFixed(2),
);
const SPAN_METERS = MAX_METERS - MIN_METERS;
const TICK_VALUES = [
  MIN_METERS,
  Number((MIN_METERS + 0.1).toFixed(2)),
  SPEED_CAL_TARGET_METERS,
  Number((MAX_METERS - 0.1).toFixed(2)),
  MAX_METERS,
] as const;

function quantizeMeters(meters: number): number {
  const stepped = Math.round(meters / SPEED_CAL_RULER_STEP_METERS) * SPEED_CAL_RULER_STEP_METERS;
  return Math.max(SPEED_CAL_RULER_STEP_METERS, Number(stepped.toFixed(2)));
}

/** Pointer-captured 1m speed calibration distance ruler shared across UI views. */
export function SpeedCalRuler({
  valueMeters,
  theoreticalMeters,
  disabled = false,
  onChange,
}: SpeedCalRulerProps) {
  const activePointerIdRef = useRef<number | null>(null);
  const [draft, setDraft] = useState<string | null>(null);

  const safeValue =
    Number.isFinite(valueMeters) && valueMeters > 0 ? valueMeters : SPEED_CAL_TARGET_METERS;
  const finishPercent = ((SPEED_CAL_TARGET_METERS - MIN_METERS) / SPAN_METERS) * 100;
  const rawMarkerPercent = ((safeValue - MIN_METERS) / SPAN_METERS) * 100;
  const markerPercent = Math.max(0, Math.min(100, rawMarkerPercent));

  const kCalPreview =
    Number.isFinite(valueMeters) &&
    valueMeters > 0 &&
    Number.isFinite(theoreticalMeters) &&
    theoreticalMeters > 0
      ? (valueMeters / theoreticalMeters).toFixed(3)
      : '--';

  const emitFromClientX = (clientX: number, target: HTMLDivElement) => {
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const rawMeters = MIN_METERS + ratio * SPAN_METERS;
    setDraft(null);
    onChange(quantizeMeters(rawMeters));
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    emitFromClientX(e.clientX, e.currentTarget);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerIdRef.current !== e.pointerId) {
      return;
    }
    emitFromClientX(e.clientX, e.currentTarget);
  };

  const handlePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) {
      return;
    }
    if (!e.currentTarget.hasPointerCapture || e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
    activePointerIdRef.current = null;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setDraft(null);
      onChange(quantizeMeters(safeValue - SPEED_CAL_RULER_STEP_METERS));
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setDraft(null);
      onChange(quantizeMeters(safeValue + SPEED_CAL_RULER_STEP_METERS));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setDraft(null);
      onChange(MIN_METERS);
    } else if (e.key === 'End') {
      e.preventDefault();
      setDraft(null);
      onChange(MAX_METERS);
    }
  };

  return (
    <div className="space-y-2 rounded border border-slate-700 bg-slate-900/70 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
        <span>Measured: {safeValue.toFixed(2)} m</span>
        <span data-testid="speed-cal-kcal-preview" className="font-mono text-emerald-300">
          kCal: {kCalPreview}
        </span>
      </div>

      <div
        data-testid="speed-cal-ruler-track"
        role="slider"
        aria-label="Measured distance (m)"
        aria-valuemin={MIN_METERS}
        aria-valuemax={MAX_METERS}
        aria-valuenow={safeValue}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleKeyDown}
        className={`relative h-8 rounded border border-slate-600 bg-slate-800 touch-none select-none ${
          disabled ? 'cursor-not-allowed opacity-40' : 'cursor-ew-resize'
        }`}
      >
        <div
          data-testid="speed-cal-ruler-finish"
          aria-hidden="true"
          style={{ left: `${finishPercent}%` }}
          className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-amber-400"
        />
        <div
          data-testid="speed-cal-ruler-marker"
          aria-hidden="true"
          style={{ left: `${markerPercent}%` }}
          className="absolute top-1 bottom-1 w-3 -translate-x-1/2 rounded bg-emerald-400 shadow"
        />
      </div>

      <div className="flex justify-between text-[10px] font-mono text-slate-400">
        {TICK_VALUES.map((tick) => (
          <span key={tick}>{tick.toFixed(2)} m</span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setDraft(null);
            onChange(quantizeMeters(safeValue - SPEED_CAL_RULER_STEP_METERS));
          }}
          className="rounded bg-slate-700 px-2 py-1 text-xs disabled:opacity-40"
        >
          -1 cm
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setDraft(null);
            onChange(SPEED_CAL_TARGET_METERS);
          }}
          className="rounded bg-slate-700 px-2 py-1 text-xs disabled:opacity-40"
        >
          1.00 m
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setDraft(null);
            onChange(quantizeMeters(safeValue + SPEED_CAL_RULER_STEP_METERS));
          }}
          className="rounded bg-slate-700 px-2 py-1 text-xs disabled:opacity-40"
        >
          +1 cm
        </button>
        <label htmlFor="measured-meters" className="ml-auto text-xs text-slate-300">
          Exact (m):
        </label>
        <input
          id="measured-meters"
          aria-label="Measured distance (m)"
          type="number"
          step="0.01"
          min="0.01"
          disabled={disabled}
          value={disabled ? safeValue.toFixed(2) : (draft ?? safeValue.toFixed(2))}
          onChange={(e) => {
            if (disabled) {
              return;
            }
            const next = e.target.value;
            setDraft(next);
            const parsed = Number.parseFloat(next);
            if (Number.isFinite(parsed) && parsed > 0) {
              onChange(parsed);
            }
          }}
          onBlur={() => setDraft(null)}
          className="w-20 rounded border border-slate-600 bg-slate-950 px-2 py-1 text-xs disabled:opacity-40"
        />
      </div>
    </div>
  );
}
