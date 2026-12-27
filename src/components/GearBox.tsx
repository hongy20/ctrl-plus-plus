import { useEffect, useRef, useState } from 'react';
import { DRIVE_GEAR_META, type DriveGear } from '../core/motion-gesture.ts';

export interface GearBoxProps {
  activeGear: DriveGear | null;
  onSelectGear: (gear: DriveGear) => void;
  onSelectNeutral?: () => void;
  disabled?: boolean;
  compact?: boolean;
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

function toPct(y: number): number {
  return (y / TBAR_VIEW_H) * 100;
}

/**
 * Vertically responsive machined metallic sequential T-bar speed-holding gear shifter
 * supporting direct vertical drag (pointer, touch, keyboard) and right-side label taps
 * across 5 forward gears (1–5), Neutral (N -> smooth stop), and Reverse (R).
 * Uses CSS percentage positioning so the slot, detents, labels, and handle span 100%
 * of any vertical height without distortion or hit-target drift.
 */
export function GearBox({
  activeGear,
  onSelectGear,
  onSelectNeutral,
  disabled = false,
  compact = false,
}: GearBoxProps) {
  const [tbarDragY, setTbarDragY] = useState<number | null>(null);
  const tbarPointerIdRef = useRef<number | null>(null);
  const tbarTouchActiveRef = useRef(false);
  const lastTbarSlotRef = useRef<ShifterSlot | null>(null);

  useEffect(() => {
    if (disabled) {
      tbarPointerIdRef.current = null;
      tbarTouchActiveRef.current = false;
      lastTbarSlotRef.current = null;
      setTbarDragY(null);
    }
  }, [disabled]);

  const activeSlot: ShifterSlot = activeGear ?? 'N';
  const activeMeta = TBAR_SLOTS.find((s) => s.id === activeSlot) ?? TBAR_SLOTS[5];
  const stepIndex = Math.max(0, TBAR_STEP_ORDER.indexOf(activeSlot));
  const handleY = tbarDragY ?? activeMeta.y;
  const handlePct = toPct(handleY);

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

  return (
    <div
      data-testid="gear-box"
      data-disabled={disabled ? 'true' : 'false'}
      role="group"
      aria-label="Gear Shifter (T-Bar)"
      className={`flex h-full w-full ${compact ? 'min-h-0 p-1.5' : 'min-h-52 p-2'} flex-col justify-between gap-1 rounded-xl border border-slate-700 bg-slate-950/80 select-none ${
        disabled ? 'opacity-80' : ''
      }`}
    >
      <div
        className={`shrink-0 text-center ${compact ? 'text-xs' : 'text-[10px]'} font-semibold tracking-wider text-slate-300 uppercase`}
      >
        {compact ? 'Gearbox' : 'Sequential T-Bar'}
      </div>

      <div
        className={`relative mx-auto w-full max-w-40 flex-1 ${compact ? 'min-h-0' : 'min-h-48'}`}
      >
        {/* Brushed-steel vertical pill slot bezel stretching 100% of available height */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[3%] bottom-[3%] left-[21.8%] w-[20.5%] rounded-full border border-slate-600 shadow-inner"
          style={{
            background:
              'linear-gradient(90deg, #334155 0%, #94a3b8 30%, #64748b 50%, #475569 78%, #1e293b 100%)',
          }}
        >
          <div className="absolute inset-x-[22%] inset-y-[4%] rounded-full border border-slate-800 bg-[#050a14]" />
        </div>

        {/* Intermediate sub-ticks */}
        {TBAR_SUB_TICKS.map((ty) => (
          <div
            key={ty}
            aria-hidden="true"
            style={{ top: `${toPct(ty).toFixed(2)}%` }}
            className="pointer-events-none absolute left-[52.5%] h-[1.5px] w-[4.5%] -translate-y-1/2 rounded-full bg-slate-600/70"
          />
        ))}

        {/* Main detent ticks, active pill highlight, and gear numerals */}
        {TBAR_SLOTS.map((slot) => {
          const isActive = activeSlot === slot.id;
          const yPct = toPct(slot.y);
          const speedHint =
            slot.id === 'N'
              ? '0%'
              : `${DRIVE_GEAR_META[slot.id].speedPct > 0 ? '+' : ''}${DRIVE_GEAR_META[slot.id].speedPct}%`;
          return (
            <div
              key={slot.id}
              aria-hidden="true"
              style={{ top: `${yPct.toFixed(2)}%` }}
              className="pointer-events-none absolute right-0 left-[48.7%] flex -translate-y-1/2 items-center"
            >
              <span
                className="h-[2px] w-[15%] shrink-0 rounded-full"
                style={{
                  backgroundColor: isActive
                    ? slot.color
                    : slot.id === 'R'
                      ? '#f59e0b'
                      : '#64748b',
                }}
              />
              <span
                className="ml-1 flex flex-1 items-center justify-between rounded-md border px-1.5 py-0.5 font-mono leading-none"
                style={{
                  backgroundColor: isActive ? slot.bg : 'transparent',
                  borderColor: isActive ? slot.stroke : 'transparent',
                }}
              >
                <span
                  className={isActive ? 'text-sm font-black' : 'text-xs font-extrabold'}
                  style={{
                    color: isActive ? slot.color : slot.id === 'R' ? '#f59e0b' : '#cbd5e1',
                  }}
                >
                  {slot.label}
                </span>
                <span
                  className="text-[9px] font-semibold"
                  style={{ color: isActive ? '#e2e8f0' : '#64748b' }}
                >
                  {speedHint}
                </span>
              </span>
            </div>
          );
        })}

        {/* Sculpted unstretched 3D T-bar handle positioned by CSS percentage */}
        <div
          data-testid="tbar-handle"
          aria-hidden="true"
          style={{
            top: `${handlePct.toFixed(2)}%`,
            transition:
              tbarDragY !== null ? 'none' : 'top 150ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-none absolute left-[4%] z-10 w-[55%] -translate-y-1/2"
        >
          <svg viewBox="0 0 88 30" className="h-auto w-full overflow-visible">
            <defs>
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
            </defs>
            <rect x="8" y="8" width="72" height="22" rx="9" fill="#000000" opacity="0.45" />
            <rect
              x="8"
              y="4"
              width="72"
              height="22"
              rx="8"
              fill="url(#tbar-grip-grad)"
              stroke="#64748b"
              strokeWidth="1.2"
            />
            <rect
              x="5"
              y="7"
              width="7"
              height="16"
              rx="3"
              fill="url(#tbar-cap-grad)"
              stroke="#94a3b8"
              strokeWidth="0.6"
            />
            <rect
              x="76"
              y="7"
              width="7"
              height="16"
              rx="3"
              fill="url(#tbar-cap-grad)"
              stroke="#94a3b8"
              strokeWidth="0.6"
            />
            <rect
              x="22"
              y="8"
              width="44"
              height="4.5"
              rx="2.2"
              fill={activeMeta.color}
              style={{ filter: `drop-shadow(0 0 4px ${activeMeta.color})` }}
            />
            <rect x="25" y="8.8" width="38" height="1.4" rx="0.7" fill="#ffffff" opacity="0.55" />
          </svg>
        </div>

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
          className={`absolute top-0 bottom-0 left-0 z-20 w-[59%] touch-none rounded-lg select-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
            disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
          }`}
        />

        {/* Right label column: accessible click targets strictly outside the slider column */}
        {TBAR_SLOTS.map((slot) => {
          const isActive = activeSlot === slot.id;
          const yPct = toPct(slot.y);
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
              className="absolute right-0 left-[60%] z-20 h-[12%] min-h-5 -translate-y-1/2 rounded opacity-0 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sky-400"
            />
          );
        })}
      </div>
    </div>
  );
}
