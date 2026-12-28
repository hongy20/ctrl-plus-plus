import { useCallback, useEffect, useRef, useState } from 'react';
import { BRAKE_TAP_MAX_MS, MOTION_BRAKE_STEP_PCT } from '../core/constants.ts';
import { DRIVE_GEAR_META, type DriveGear } from '../core/motion-gesture.ts';

export interface BrakePedalProps {
  onBrakeStep: () => void;
  onBrakeStop: () => void;
  speedPct?: number;
  activeGear?: DriveGear | null;
  disabled?: boolean;
  isBraking?: boolean;
  compact?: boolean;
}

const ARC_SEGMENTS = [
  { startDeg: -145, endDeg: -115 },
  { startDeg: -108, endDeg: -78 },
  { startDeg: -71, endDeg: -41 },
  { startDeg: -34, endDeg: -4 },
  { startDeg: 3, endDeg: 33 },
] as const;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArcSegment(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${r} ${r} 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

function computeActiveSegments(
  holdTriggered: boolean,
  isBraking: boolean,
  activeGear: DriveGear | null | undefined,
  speedPct: number | undefined,
): number {
  if (holdTriggered) return 5;
  if (activeGear && typeof speedPct === 'number') {
    const baseMag = Math.abs(DRIVE_GEAR_META[activeGear].speedPct);
    const reduced = Math.max(0, baseMag - Math.abs(speedPct));
    const steps = Math.round(reduced / MOTION_BRAKE_STEP_PCT);
    return Math.min(5, Math.max(isBraking ? 1 : 0, steps));
  }
  return isBraking ? 2 : 0;
}

/**
 * Reusable tap-vs-hold progressive ribbed rubber brake pedal with compressing coil spring
 * and 5-segment radial force arc.
 */
export function BrakePedal({
  onBrakeStep,
  onBrakeStop,
  speedPct = 0,
  activeGear = null,
  disabled = false,
  isBraking = false,
  compact = false,
}: BrakePedalProps) {
  const [pressing, setPressing] = useState(false);
  const [holdTriggered, setHoldTriggered] = useState(false);

  const activeRef = useRef(false);
  const holdFiredRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const touchActiveRef = useRef(false);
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
    touchActiveRef.current = false;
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
    touchActiveRef.current = false;
    holdFiredRef.current = false;
    clearHoldTimer();
    setPressing(false);
    setHoldTriggered(false);
  };

  const activeSegments = computeActiveSegments(holdTriggered, isBraking, activeGear, speedPct);
  const pedalShiftY = holdTriggered ? 10 : pressing ? 5 : 0;

  return (
    <button
      type="button"
      data-testid="brake-pedal"
      data-pressing={pressing ? 'true' : 'false'}
      data-hold-triggered={holdTriggered ? 'true' : 'false'}
      aria-label={`Brake pedal: tap minus ${MOTION_BRAKE_STEP_PCT} percent, hold to stop`}
      disabled={disabled}
      style={{
        WebkitTouchCallout: 'none',
        ...(holdTriggered || pressing || isBraking
          ? undefined
          : {
              backgroundColor: 'var(--theme-surface, #071c26)',
              borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
            }),
      }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (disabled) return;
        if (e.cancelable) e.preventDefault();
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
      onPointerCancel={(e) => {
        if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
          return;
        }
        cancelPress();
      }}
      onTouchStart={(e) => {
        if (disabled || activePointerIdRef.current !== null) return;
        if (e.cancelable) e.preventDefault();
        touchActiveRef.current = true;
        beginPress();
      }}
      onTouchEnd={() => {
        if (!touchActiveRef.current) return;
        touchActiveRef.current = false;
        endPress();
      }}
      onTouchCancel={() => {
        if (!touchActiveRef.current) return;
        touchActiveRef.current = false;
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
      className={`flex ${compact ? 'min-h-0 flex-1 p-1.5' : 'min-h-52 p-2'} h-full w-full touch-none flex-col items-center justify-between rounded-xl border select-none transition-colors disabled:opacity-40 ${
        holdTriggered
          ? 'border-rose-400 bg-rose-950/70'
          : pressing || isBraking
            ? 'border-rose-500/80 bg-slate-900'
            : ''
      }`}
    >
      <div
        style={{ color: 'var(--theme-text-muted, #94becb)' }}
        className={`${compact ? 'text-xs' : 'text-[10px]'} font-semibold tracking-wider uppercase whitespace-nowrap`}
      >
        Tap -{MOTION_BRAKE_STEP_PCT}% · Hold{compact ? '' : ' Stop'}
      </div>

      <svg
        viewBox="0 0 156 176"
        className={compact ? 'min-h-0 flex-1 w-full' : 'h-44 w-full'}
        aria-hidden="true"
      >
        {/* 5-segment radial brake force arc */}
        {ARC_SEGMENTS.map((seg, idx) => {
          const lit = idx < activeSegments;
          return (
            <path
              key={idx}
              d={describeArcSegment(78, 86, 62, seg.startDeg - 5, seg.endDeg - 5)}
              fill="none"
              stroke={lit ? '#f43f5e' : '#334155'}
              strokeWidth="12"
              strokeLinecap="butt"
              opacity={lit ? '0.95' : '0.45'}
            />
          );
        })}

        {/* Bolted pedal spring housing */}
        <rect
          x="44"
          y="50"
          width="68"
          height="84"
          rx="10"
          fill="#1e293b"
          stroke="#64748b"
          strokeWidth="2"
        />
        {/* Corner bolts */}
        <circle cx="52" cy="58" r="2.2" fill="#94a3b8" />
        <circle cx="104" cy="58" r="2.2" fill="#94a3b8" />
        <circle cx="52" cy="126" r="2.2" fill="#94a3b8" />
        <circle cx="104" cy="126" r="2.2" fill="#94a3b8" />

        {/* Compressing coil spring */}
        <path
          d={`M 66 ${58 + pedalShiftY * 0.4} L 90 ${62 + pedalShiftY * 0.45} L 66 ${66 + pedalShiftY * 0.5} L 90 ${70 + pedalShiftY * 0.55} L 66 ${74 + pedalShiftY * 0.6}`}
          fill="none"
          stroke="#94a3b8"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Sculpted matte-rubber foot pad with diagonal grip ribs */}
        <g transform={`translate(0 ${pedalShiftY * 0.6})`}>
          <rect
            x="51"
            y="72"
            width="54"
            height="52"
            rx="8"
            fill="#0b1120"
            stroke={holdTriggered ? '#fda4af' : pressing ? '#fb7185' : '#64748b'}
            strokeWidth="2"
          />
          <g stroke="#475569" strokeWidth="3.5" strokeLinecap="round">
            <line x1="59" y1="86" x2="72" y2="78" />
            <line x1="59" y1="100" x2="86" y2="78" />
            <line x1="59" y1="114" x2="97" y2="83" />
            <line x1="72" y1="118" x2="97" y2="97" />
            <line x1="86" y1="118" x2="97" y2="109" />
          </g>
        </g>

        {/* FULL STOP badge */}
        <rect
          x="38"
          y="144"
          width="80"
          height="22"
          rx="11"
          fill={holdTriggered ? '#e11d48' : '#1f0b14'}
          stroke="#fb7185"
          strokeWidth={holdTriggered ? '2' : '1.4'}
        />
        <text
          x="78"
          y="158"
          textAnchor="middle"
          fontSize="9"
          fontWeight="800"
          letterSpacing="0.8"
          fill={holdTriggered ? '#ffffff' : '#fda4af'}
        >
          FULL STOP
        </text>
      </svg>
    </button>
  );
}
