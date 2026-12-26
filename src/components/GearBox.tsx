import { useEffect, useRef, useState } from 'react';
import {
  DRIVE_GEAR_META,
  type DriveGear,
  type GearBoxVariant,
} from '../core/motion-gesture.ts';

export interface GearBoxProps {
  activeGear: DriveGear | null;
  onSelectGear: (gear: DriveGear) => void;
  onSelectNeutral?: () => void;
  variant?: GearBoxVariant;
  disabled?: boolean;
}

export interface GatePoint {
  xPct: number;
  yPct: number;
}

type ShifterSlot = DriveGear | 'N';

const TBAR_VIEW_H = 206;

const TBAR_STEP_ORDER = ['R', 'N', '1', '2', '3', '4', '5'] as const;

const TBAR_SLOTS = [
  { id: '5', label: '5', y: 22, color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)', stroke: '#34d399' },
  { id: '4', label: '4', y: 49, color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)', stroke: '#34d399' },
  { id: '3', label: '3', y: 76, color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)', stroke: '#34d399' },
  { id: '2', label: '2', y: 103, color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)', stroke: '#34d399' },
  { id: '1', label: '1', y: 130, color: '#34d399', bg: 'rgba(16, 185, 129, 0.16)', stroke: '#34d399' },
  { id: 'N', label: 'N', y: 157, color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.15)', stroke: '#64748b' },
  { id: 'R', label: 'R', y: 184, color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.16)', stroke: '#f59e0b' },
] as const;

const TBAR_SUB_TICKS = [35.5, 62.5, 89.5, 116.5, 143.5, 170.5] as const;

const HGATE_NEUTRAL_Y = 50;
const HGATE_DRAG_THRESHOLD_PX = 4;

const HGATE_POCKETS = [
  { id: '1', label: '1', xPct: 22, yPct: 28, labelXPct: 22, labelYPct: 10, color: '#34d399' },
  { id: '2', label: '2', xPct: 22, yPct: 72, labelXPct: 22, labelYPct: 90, color: '#34d399' },
  { id: '3', label: '3', xPct: 50, yPct: 28, labelXPct: 50, labelYPct: 10, color: '#34d399' },
  { id: '4', label: '4', xPct: 50, yPct: 72, labelXPct: 50, labelYPct: 90, color: '#34d399' },
  { id: '5', label: '5', xPct: 78, yPct: 28, labelXPct: 78, labelYPct: 10, color: '#34d399' },
  { id: 'R', label: 'R', xPct: 78, yPct: 72, labelXPct: 78, labelYPct: 90, color: '#fbbf24' },
  { id: 'N', label: 'N', xPct: 50, yPct: 50, labelXPct: 8, labelYPct: 50, color: '#94a3b8' },
] as const;

/**
 * Computes the orthogonal polyline waypoints connecting two H-gate positions
 * strictly along the vertical gear channels and the `y = 50` Neutral crossbar.
 */
export function computeHgateTrackPath(from: GatePoint, to: GatePoint): GatePoint[] {
  const path: GatePoint[] = [{ xPct: from.xPct, yPct: from.yPct }];
  const pushPoint = (xPct: number, yPct: number) => {
    const last = path[path.length - 1];
    if (Math.hypot(xPct - last.xPct, yPct - last.yPct) > 0.01) {
      path.push({ xPct, yPct });
    }
  };

  if (Math.abs(from.xPct - to.xPct) <= 0.01) {
    pushPoint(to.xPct, to.yPct);
  } else {
    pushPoint(from.xPct, HGATE_NEUTRAL_Y);
    pushPoint(to.xPct, HGATE_NEUTRAL_Y);
    pushPoint(to.xPct, to.yPct);
  }
  return path;
}

function samplePolylineAtDistance(
  waypoints: readonly GatePoint[],
  segLengths: readonly number[],
  distance: number,
): GatePoint {
  let remaining = distance;
  for (let i = 0; i < segLengths.length; i += 1) {
    const len = segLengths[i];
    if (remaining <= len || i === segLengths.length - 1) {
      const t = len <= 0.001 ? 1 : Math.min(1, Math.max(0, remaining / len));
      const a = waypoints[i];
      const b = waypoints[i + 1];
      return {
        xPct: a.xPct + (b.xPct - a.xPct) * t,
        yPct: a.yPct + (b.yPct - a.yPct) * t,
      };
    }
    remaining -= len;
  }
  return waypoints[waypoints.length - 1];
}

function easeInOutQuad(u: number): number {
  return u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
}

function slotFromHgateNormXY(normX: number, normY: number): ShifterSlot {
  if (normY >= 0.37 && normY <= 0.63) return 'N';
  if (normX < 1 / 3) {
    return normY < 0.5 ? '1' : '2';
  }
  if (normX < 2 / 3) {
    return normY < 0.5 ? '3' : '4';
  }
  return normY < 0.5 ? '5' : 'R';
}

/**
 * Dual-style reusable speed-holding gear shifter with tap & drag support
 * across 5 forward gears (1–5), Reverse (R), and Neutral (N -> smooth stop).
 * - Option A (`tbar`): Machined metallic SVG sequential T-bar driven by a direct vertical slider track
 * - Option B (`hgate`): 3-column manual H-pattern gate with outside labels and orthogonal track animation
 */
export function GearBox({
  activeGear,
  onSelectGear,
  onSelectNeutral,
  variant = 'hgate',
  disabled = false,
}: GearBoxProps) {
  const dragStateRef = useRef<{
    active: boolean;
    startedOnButton: boolean;
    captured: boolean;
    originX: number;
    originY: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const lastDragSlotRef = useRef<ShifterSlot | null>(null);
  const [tbarDragY, setTbarDragY] = useState<number | null>(null);
  const tbarPointerIdRef = useRef<number | null>(null);
  const tbarTouchActiveRef = useRef(false);
  const lastTbarSlotRef = useRef<ShifterSlot | null>(null);

  const activeSlot: ShifterSlot = activeGear ?? 'N';
  const activePocket = HGATE_POCKETS.find((p) => p.id === activeSlot) ?? HGATE_POCKETS[6];

  const [knobPos, setKnobPos] = useState<GatePoint>({
    xPct: activePocket.xPct,
    yPct: activePocket.yPct,
  });
  const knobPosRef = useRef<GatePoint>({
    xPct: activePocket.xPct,
    yPct: activePocket.yPct,
  });
  const prevVariantRef = useRef<GearBoxVariant>(variant);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const target: GatePoint = { xPct: activePocket.xPct, yPct: activePocket.yPct };

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (variant !== 'hgate') {
      prevVariantRef.current = variant;
      knobPosRef.current = target;
      setKnobPos(target);
      return;
    }

    if (prevVariantRef.current !== 'hgate') {
      prevVariantRef.current = variant;
      knobPosRef.current = target;
      setKnobPos(target);
      return;
    }
    prevVariantRef.current = variant;

    const waypoints = computeHgateTrackPath(knobPosRef.current, target);
    const segLengths: number[] = [];
    let totalLength = 0;
    for (let i = 0; i < waypoints.length - 1; i += 1) {
      const len = Math.hypot(
        waypoints[i + 1].xPct - waypoints[i].xPct,
        waypoints[i + 1].yPct - waypoints[i].yPct,
      );
      segLengths.push(len);
      totalLength += len;
    }

    if (totalLength <= 0.01) {
      knobPosRef.current = target;
      setKnobPos(target);
      return;
    }

    const durationMs = Math.min(240, Math.max(120, totalLength * 2.2));
    const startAt = Date.now();

    const tick = () => {
      const u = Math.min(1, Math.max(0, (Date.now() - startAt) / durationMs));
      const next =
        u >= 1
          ? target
          : samplePolylineAtDistance(waypoints, segLengths, totalLength * easeInOutQuad(u));
      knobPosRef.current = next;
      setKnobPos(next);
      if (u < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [variant, activePocket.xPct, activePocket.yPct]);

  useEffect(() => {
    if (variant !== 'tbar' || disabled) {
      tbarPointerIdRef.current = null;
      tbarTouchActiveRef.current = false;
      lastTbarSlotRef.current = null;
      setTbarDragY(null);
    }
  }, [variant, disabled]);

  const commitSlot = (slot: ShifterSlot) => {
    if (disabled) return;
    if (slot === 'N') {
      onSelectNeutral?.();
    } else {
      onSelectGear(slot);
    }
  };

  const updateTbarFromClientY = (el: HTMLElement, clientY: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    const rawSvgY = ((clientY - rect.top) / rect.height) * TBAR_VIEW_H;
    const clampedY = Math.min(184, Math.max(22, rawSvgY));
    setTbarDragY(clampedY);
    const slotIdx = Math.min(
      TBAR_SLOTS.length - 1,
      Math.max(0, Math.round((clampedY - 22) / 27)),
    );
    const nextSlot = TBAR_SLOTS[slotIdx].id;
    if (nextSlot !== lastTbarSlotRef.current) {
      lastTbarSlotRef.current = nextSlot;
      commitSlot(nextSlot);
    }
  };

  const endTbarDrag = () => {
    tbarPointerIdRef.current = null;
    tbarTouchActiveRef.current = false;
    lastTbarSlotRef.current = null;
    setTbarDragY(null);
  };

  const handleHgatePointer = (el: HTMLElement, clientX: number, clientY: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;
    const slot = slotFromHgateNormXY(normX, normY);
    if (slot !== lastDragSlotRef.current) {
      lastDragSlotRef.current = slot;
      commitSlot(slot);
    }
  };

  if (variant === 'tbar') {
    const activeMeta = TBAR_SLOTS.find((s) => s.id === activeSlot) ?? TBAR_SLOTS[5];
    const stepIndex = Math.max(0, TBAR_STEP_ORDER.indexOf(activeSlot));
    const handleY = tbarDragY ?? activeMeta.y;

    return (
      <div
        data-testid="gear-box"
        data-variant="tbar"
        role="group"
        aria-label="Gear Shifter (T-Bar)"
        className="flex h-full min-h-52 flex-col justify-between rounded-xl border border-slate-700 bg-slate-950/80 p-2 select-none"
      >
        <div className="text-center text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
          Sequential T-Bar
        </div>

        <div className="relative mx-auto h-48 w-full max-w-40">
          <svg
            viewBox={`0 0 156 ${TBAR_VIEW_H}`}
            className="pointer-events-none h-full w-full"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="tbar-bezel-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#334155" />
                <stop offset="30%" stopColor="#94a3b8" />
                <stop offset="50%" stopColor="#64748b" />
                <stop offset="78%" stopColor="#475569" />
                <stop offset="100%" stopColor="#1e293b" />
              </linearGradient>
              <linearGradient id="tbar-grip-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#64748b" />
                <stop offset="28%" stopColor="#334155" />
                <stop offset="72%" stopColor="#0f172a" />
                <stop offset="100%" stopColor="#1e293b" />
              </linearGradient>
              <linearGradient id="tbar-cap-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#cbd5e1" />
                <stop offset="45%" stopColor="#64748b" />
                <stop offset="100%" stopColor="#1e293b" />
              </linearGradient>
              <linearGradient id="tbar-stalk-grad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#0f172a" />
                <stop offset="45%" stopColor="#475569" />
                <stop offset="100%" stopColor="#0f172a" />
              </linearGradient>
            </defs>

            {/* Brushed-steel vertical pill slot bezel */}
            <rect
              x="34"
              y="6"
              width="32"
              height="194"
              rx="16"
              fill="url(#tbar-bezel-grad)"
              stroke="#475569"
              strokeWidth="1.5"
            />
            {/* Deep dark inner slot channel */}
            <rect
              x="43"
              y="14"
              width="14"
              height="178"
              rx="7"
              fill="#050a14"
              stroke="#1e293b"
              strokeWidth="1.5"
            />

            {/* Intermediate sub-ticks */}
            {TBAR_SUB_TICKS.map((ty) => (
              <line
                key={ty}
                x1="82"
                y1={ty}
                x2="89"
                y2={ty}
                stroke="#475569"
                strokeWidth="1.2"
                strokeLinecap="round"
                opacity="0.7"
              />
            ))}

            {/* Main detent ticks & gear numerals */}
            {TBAR_SLOTS.map((slot) => {
              const isActive = activeSlot === slot.id;
              const speedHint =
                slot.id === 'N'
                  ? '0%'
                  : `${DRIVE_GEAR_META[slot.id].speedPct > 0 ? '+' : ''}${DRIVE_GEAR_META[slot.id].speedPct}%`;
              return (
                <g key={slot.id}>
                  {isActive && (
                    <rect
                      x="92"
                      y={slot.y - 12}
                      width="58"
                      height="24"
                      rx="6"
                      fill={slot.bg}
                      stroke={slot.stroke}
                      strokeWidth="1.2"
                    />
                  )}
                  <line
                    x1="76"
                    y1={slot.y}
                    x2="90"
                    y2={slot.y}
                    stroke={isActive ? slot.color : slot.id === 'R' ? '#f59e0b' : '#64748b'}
                    strokeWidth={isActive ? '2.4' : slot.id === 'R' ? '2' : '1.6'}
                    strokeLinecap="round"
                  />
                  <text
                    x="108"
                    y={slot.y + 5}
                    textAnchor="middle"
                    fontSize={isActive ? '16' : '14'}
                    fontWeight="800"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill={isActive ? slot.color : slot.id === 'R' ? '#f59e0b' : '#cbd5e1'}
                  >
                    {slot.label}
                  </text>
                  <text
                    x="145"
                    y={slot.y + 3.5}
                    textAnchor="end"
                    fontSize="7.5"
                    fontWeight="600"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill={isActive ? '#e2e8f0' : '#64748b'}
                  >
                    {speedHint}
                  </text>
                </g>
              );
            })}

            {/* Sculpted 3D T-bar handle + vertical stem + silver end-caps + glowing LED strip */}
            <g
              data-testid="tbar-handle"
              style={{
                transform: `translateY(${handleY.toFixed(2)}px)`,
                transition:
                  tbarDragY !== null ? 'none' : 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {/* Stem entering slot */}
              <rect
                x="44"
                y="4"
                width="12"
                height="20"
                rx="5"
                fill="url(#tbar-stalk-grad)"
                stroke="#1e293b"
                strokeWidth="1"
              />
              {/* Drop shadow behind grip */}
              <rect x="14" y="-8" width="72" height="23" rx="9" fill="#000000" opacity="0.45" />
              {/* Main anodized curved T-bar grip */}
              <rect
                x="14"
                y="-12"
                width="72"
                height="22"
                rx="8"
                fill="url(#tbar-grip-grad)"
                stroke="#64748b"
                strokeWidth="1.2"
              />
              {/* Chamfered metallic silver left & right end-caps */}
              <rect x="11" y="-9" width="7" height="16" rx="3" fill="url(#tbar-cap-grad)" stroke="#94a3b8" strokeWidth="0.6" />
              <rect x="82" y="-9" width="7" height="16" rx="3" fill="url(#tbar-cap-grad)" stroke="#94a3b8" strokeWidth="0.6" />
              {/* Recessed top LED glow strip */}
              <rect
                x="28"
                y="-8"
                width="44"
                height="4.5"
                rx="2.2"
                fill={activeMeta.color}
                style={{ filter: `drop-shadow(0 0 4px ${activeMeta.color})` }}
              />
              <rect x="31" y="-7.2" width="38" height="1.4" rx="0.7" fill="#ffffff" opacity="0.55" />
            </g>
          </svg>

          {/* Left slot column: direct vertical pointer/touch/keyboard slider with zero overlapping buttons */}
          <div
            data-testid="tbar-track"
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label="Sequential T-Bar Gear Slider"
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={6}
            aria-valuenow={stepIndex}
            aria-valuetext={activeSlot === 'N' ? 'Neutral' : `Gear ${activeSlot}`}
            aria-disabled={disabled}
            onPointerDown={(e) => {
              if (disabled) return;
              if (e.cancelable) e.preventDefault();
              tbarPointerIdRef.current = e.pointerId;
              lastTbarSlotRef.current = null;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              updateTbarFromClientY(e.currentTarget, e.clientY);
            }}
            onPointerMove={(e) => {
              if (disabled || tbarPointerIdRef.current !== e.pointerId) return;
              updateTbarFromClientY(e.currentTarget, e.clientY);
            }}
            onPointerUp={(e) => {
              if (tbarPointerIdRef.current !== e.pointerId) return;
              endTbarDrag();
            }}
            onPointerCancel={(e) => {
              if (tbarPointerIdRef.current !== e.pointerId) return;
              endTbarDrag();
            }}
            onLostPointerCapture={() => {
              if (tbarPointerIdRef.current !== null) endTbarDrag();
            }}
            onTouchStart={(e) => {
              if (disabled || tbarPointerIdRef.current !== null) return;
              const t = e.touches[0];
              if (!t) return;
              tbarTouchActiveRef.current = true;
              lastTbarSlotRef.current = null;
              updateTbarFromClientY(e.currentTarget, t.clientY);
            }}
            onTouchMove={(e) => {
              if (disabled || !tbarTouchActiveRef.current || tbarPointerIdRef.current !== null) {
                return;
              }
              const t = e.touches[0];
              if (!t) return;
              if (e.cancelable) e.preventDefault();
              updateTbarFromClientY(e.currentTarget, t.clientY);
            }}
            onTouchEnd={() => {
              if (tbarTouchActiveRef.current) endTbarDrag();
            }}
            onTouchCancel={() => {
              if (tbarTouchActiveRef.current) endTbarDrag();
            }}
            onKeyDown={(e) => {
              if (disabled) return;
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                commitSlot(TBAR_STEP_ORDER[Math.min(6, stepIndex + 1)]);
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                commitSlot(TBAR_STEP_ORDER[Math.max(0, stepIndex - 1)]);
              } else if (e.key === 'Home') {
                e.preventDefault();
                commitSlot('R');
              } else if (e.key === 'End') {
                e.preventDefault();
                commitSlot('5');
              }
            }}
            style={{ touchAction: 'none' }}
            className={`absolute top-0 bottom-0 left-0 w-[59%] touch-none rounded-lg select-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
            }`}
          />

          {/* Right label column: accessible click targets strictly outside the slider column */}
          {TBAR_SLOTS.map((slot) => {
            const isActive = activeSlot === slot.id;
            const yPct = (slot.y / TBAR_VIEW_H) * 100;
            return (
              <button
                key={slot.id}
                type="button"
                data-testid={`gear-btn-${slot.id}`}
                aria-label={slot.id === 'N' ? 'Neutral' : `Gear ${slot.label}`}
                aria-pressed={isActive}
                disabled={disabled}
                onClick={() => commitSlot(slot.id)}
                style={{ top: `${yPct.toFixed(2)}%` }}
                className="absolute right-0 left-[60%] h-6 -translate-y-1/2 rounded opacity-0 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sky-400"
              />
            );
          })}
        </div>
      </div>
    );
  }

  // Option B: 3-column Manual 5-Speed + Reverse H-Pattern Shifter Gate
  return (
    <div
      data-testid="gear-box"
      data-variant="hgate"
      role="group"
      aria-label="Gear Shifter (H-Pattern Gate)"
      className="flex h-full min-h-52 flex-col justify-between rounded-xl border border-slate-700 bg-slate-950/80 p-2.5 select-none"
    >
      <div className="text-center text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
        5-Speed H-Gate
      </div>

      <div
        data-testid="hgate-plate"
        onPointerDown={(e) => {
          if (disabled) return;
          const startedOnButton = (e.target as HTMLElement | null)?.closest?.('button') != null;
          suppressClickRef.current = false;
          lastDragSlotRef.current = null;
          dragStateRef.current = {
            active: true,
            startedOnButton,
            captured: !startedOnButton,
            originX: e.clientX,
            originY: e.clientY,
          };
          if (!startedOnButton) {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            handleHgatePointer(e.currentTarget, e.clientX, e.clientY);
          }
        }}
        onPointerMove={(e) => {
          const drag = dragStateRef.current;
          if (!drag?.active || disabled) return;
          if (!drag.captured) {
            const dist = Math.hypot(e.clientX - drag.originX, e.clientY - drag.originY);
            if (dist <= HGATE_DRAG_THRESHOLD_PX) return;
            drag.captured = true;
            suppressClickRef.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }
          handleHgatePointer(e.currentTarget, e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          dragStateRef.current = null;
          lastDragSlotRef.current = null;
        }}
        onPointerCancel={() => {
          dragStateRef.current = null;
          lastDragSlotRef.current = null;
        }}
        className="relative mx-auto h-44 w-full max-w-44 touch-none rounded-xl border-2 border-slate-500/80 bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 shadow-inner"
      >
        {/* Corner plate bolts */}
        <span aria-hidden="true" className="pointer-events-none absolute top-1.5 left-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="pointer-events-none absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 left-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="pointer-events-none absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />

        {/* Recessed 3-column H-pattern tracks and clean circular end-pockets */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          <g stroke="#334155" strokeWidth="11.5" strokeLinecap="round" fill="none">
            <line x1="22" y1="28" x2="22" y2="72" />
            <line x1="50" y1="28" x2="50" y2="72" />
            <line x1="78" y1="28" x2="78" y2="72" />
            <line x1="22" y1="50" x2="78" y2="50" />
          </g>
          <g stroke="#090f1d" strokeWidth="8.5" strokeLinecap="round" fill="none">
            <line x1="22" y1="28" x2="22" y2="72" />
            <line x1="50" y1="28" x2="50" y2="72" />
            <line x1="78" y1="28" x2="78" y2="72" />
            <line x1="22" y1="50" x2="78" y2="50" />
          </g>
          {HGATE_POCKETS.filter((p) => p.id !== 'N').map((pocket) => (
            <circle
              key={pocket.id}
              cx={pocket.xPct}
              cy={pocket.yPct}
              r="7.2"
              fill="#090f1d"
              stroke="#334155"
              strokeWidth="1.8"
            />
          ))}
          <circle cx="50" cy="50" r="4.2" fill="#090f1d" stroke="#475569" strokeWidth="1.2" />
        </svg>

        {/* Engraved gear labels positioned strictly outside the H tracks */}
        {HGATE_POCKETS.map((pocket) => {
          const isActive = activeSlot === pocket.id;
          return (
            <span
              key={pocket.id}
              data-testid={`hgate-label-${pocket.id}`}
              aria-hidden="true"
              style={{
                left: `${pocket.labelXPct}%`,
                top: `${pocket.labelYPct}%`,
                color: isActive ? pocket.color : pocket.id === 'R' ? '#f59e0b' : '#cbd5e1',
                textShadow: isActive ? `0 0 8px ${pocket.color}` : undefined,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 font-mono text-xs font-black"
            >
              {pocket.label}
            </span>
          );
        })}

        {/* Clean circular accessible hit targets seated on each pocket (no interior text) */}
        {HGATE_POCKETS.map((pocket) => {
          const isActive = activeSlot === pocket.id;
          const isNeutral = pocket.id === 'N';
          return (
            <button
              key={pocket.id}
              type="button"
              data-testid={`gear-btn-${pocket.id}`}
              aria-label={isNeutral ? 'Neutral' : `Gear ${pocket.label}`}
              aria-pressed={isActive}
              disabled={disabled}
              onClick={() => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                commitSlot(pocket.id);
              }}
              style={{ left: `${pocket.xPct}%`, top: `${pocket.yPct}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sky-400 disabled:pointer-events-none ${
                isNeutral ? 'h-7 w-7' : 'h-9 w-9'
              }`}
            />
          );
        })}

        {/* Clean 3D metallic spherical shift knob animating strictly along the H tracks */}
        <div
          data-testid="hgate-knob"
          data-x={knobPos.xPct.toFixed(2)}
          data-y={knobPos.yPct.toFixed(2)}
          style={{
            left: `${knobPos.xPct}%`,
            top: `${knobPos.yPct}%`,
            borderColor: activePocket.color,
            boxShadow: `0 0 10px ${activePocket.color}`,
            background:
              'radial-gradient(circle at 32% 30%, #f1f5f9 0%, #94a3b8 28%, #475569 65%, #0f172a 100%)',
          }}
          className="pointer-events-none absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
        >
          <span
            aria-hidden="true"
            className="absolute top-1 left-1.5 h-1.5 w-1.5 rounded-full bg-white/75"
          />
        </div>
      </div>
    </div>
  );
}
