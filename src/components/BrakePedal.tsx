import { useCallback, useEffect, useRef, useState } from 'react';
import { BRAKE_TAP_MAX_MS, MOTION_BRAKE_STEP_PCT } from '../core/constants.ts';

export interface BrakePedalProps {
  onBrakeStep: () => void;
  onBrakeStop: () => void;
  disabled?: boolean;
  isBraking?: boolean;
}

/**
 * Reusable tap-vs-hold progressive brake pedal.
 * Short tap (< BRAKE_TAP_MAX_MS) triggers onBrakeStep (-20%);
 * long hold (>= BRAKE_TAP_MAX_MS) triggers onBrakeStop (full stop) immediately at threshold.
 */
export function BrakePedal({
  onBrakeStep,
  onBrakeStop,
  disabled = false,
  isBraking = false,
}: BrakePedalProps) {
  const [pressing, setPressing] = useState(false);
  const [holdTriggered, setHoldTriggered] = useState(false);

  const activeRef = useRef(false);
  const holdFiredRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onBrakeStepRef = useRef(onBrakeStep);
  const onBrakeStopRef = useRef(onBrakeStop);

  useEffect(() => {
    onBrakeStepRef.current = onBrakeStep;
    onBrakeStopRef.current = onBrakeStop;
  }, [onBrakeStep, onBrakeStop]);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearHoldTimer();
    };
  }, [clearHoldTimer]);

  const beginPress = () => {
    if (disabled || activeRef.current) return;
    activeRef.current = true;
    holdFiredRef.current = false;
    setPressing(true);
    setHoldTriggered(false);

    clearHoldTimer();
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      if (!activeRef.current) return;
      holdFiredRef.current = true;
      setHoldTriggered(true);
      onBrakeStopRef.current();
    }, BRAKE_TAP_MAX_MS);
  };

  const endPress = () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    activePointerIdRef.current = null;
    clearHoldTimer();

    const firedHold = holdFiredRef.current;
    holdFiredRef.current = false;
    setPressing(false);
    setHoldTriggered(false);

    if (!firedHold && !disabled) {
      onBrakeStepRef.current();
    }
  };

  const cancelPress = () => {
    activeRef.current = false;
    activePointerIdRef.current = null;
    holdFiredRef.current = false;
    clearHoldTimer();
    setPressing(false);
    setHoldTriggered(false);
  };

  return (
    <button
      type="button"
      data-testid="brake-pedal"
      data-pressing={pressing ? 'true' : 'false'}
      data-hold-triggered={holdTriggered ? 'true' : 'false'}
      disabled={disabled}
      onPointerDown={(e) => {
        if (disabled) return;
        activePointerIdRef.current = e.pointerId;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        beginPress();
      }}
      onPointerUp={(e) => {
        if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
          return;
        }
        endPress();
      }}
      onPointerCancel={() => {
        cancelPress();
      }}
      onKeyDown={(e) => {
        if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        beginPress();
      }}
      onKeyUp={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        endPress();
      }}
      className={`flex h-full min-h-48 w-full touch-none flex-col items-center justify-center gap-2 rounded-xl border-2 px-4 py-6 select-none transition-all disabled:opacity-40 ${
        holdTriggered
          ? 'border-rose-300 bg-rose-600 text-white shadow-lg shadow-rose-900/60'
          : pressing || isBraking
            ? 'border-rose-400 bg-rose-700/90 text-white'
            : 'border-rose-500/70 bg-rose-950/70 text-rose-100'
      }`}
    >
      <span className="text-xl font-black tracking-widest uppercase">Brake</span>
      <span className="rounded bg-slate-950/50 px-2 py-1 text-[11px] font-medium text-rose-100/90">
        Tap -{MOTION_BRAKE_STEP_PCT}% · Hold Stop
      </span>
      <span className="mt-1 flex w-full max-w-28 flex-col gap-1.5 opacity-60" aria-hidden="true">
        <span className="h-1.5 rounded-full bg-current" />
        <span className="h-1.5 rounded-full bg-current" />
        <span className="h-1.5 rounded-full bg-current" />
      </span>
    </button>
  );
}
