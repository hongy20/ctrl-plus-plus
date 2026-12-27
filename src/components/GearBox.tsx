import { useEffect, useRef, useState } from 'react';
import type { DriveGear } from '../core/motion-gesture.ts';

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
  { id: 'N', label: 'N', y: 157, color: '#cbd5e1', bg: 'rgba(148, 163, 184, 0.15)', stroke: '#64748b' },
  { id: 'R', label: 'R', y: 184, color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.16)', stroke: '#f59e0b' },
] as const;

const TBAR_SUB_TICKS = [35.5, 62.5, 89.5, 116.5, 143.5, 170.5] as const;

function toPct(y: number): number {
  return (y / TBAR_VIEW_H) * 100;
}

/**
 * Vertically responsive flat sequential T-bar speed-holding gear shifter
 * supporting direct vertical drag (pointer, touch, keyboard) and right-side label taps
 * across 5 forward gears (1–5), Neutral (N -> smooth stop), and Reverse (R).
 * Renders a flat rail, centered handle grip icon, and gear labels only (no percentages).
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
      data-style="flat"
      data-disabled={disabled ? 'true' : 'false'}
      role="group"
      aria-label="Gear Shifter (T-Bar)"
      style={{
        backgroundColor: 'var(--theme-surface, #071c26)',
        borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
      }}
      className={`flex h-full w-full ${compact ? 'min-h-0 p-1.5' : 'min-h-52 p-2'} flex-col justify-between gap-1 rounded-xl border select-none ${
        disabled ? 'opacity-80' : ''
      }`}
    >
      <div
        style={{ color: 'var(--theme-text-muted, #94becb)' }}
        className={`shrink-0 text-center ${compact ? 'text-xs' : 'text-[10px]'} font-semibold tracking-wider uppercase`}
      >
        {compact ? 'Gearbox' : 'Sequential T-Bar'}
      </div>

      <div
        className={`relative mx-auto w-full max-w-40 flex-1 ${compact ? 'min-h-0' : 'min-h-48'}`}
      >
        {/* Flat vertical track rail stretching 100% of available height */}
        <div
          aria-hidden="true"
          style={{
            backgroundColor: 'var(--theme-track, #05151e)',
            borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
          }}
          className="pointer-events-none absolute top-[4%] bottom-[4%] left-[25%] w-[14%] rounded-full border"
        >
          <div
            style={{ backgroundColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.28))' }}
            className="absolute inset-x-[42%] inset-y-[6%] rounded-full opacity-55"
          />
        </div>

        {/* Intermediate sub-ticks */}
        {TBAR_SUB_TICKS.map((ty) => (
          <div
            key={ty}
            aria-hidden="true"
            style={{
              top: `${toPct(ty).toFixed(2)}%`,
              backgroundColor: 'var(--theme-border-subtle, rgba(148, 163, 184, 0.35))',
            }}
            className="pointer-events-none absolute left-[49%] h-[1.5px] w-[5%] -translate-y-1/2 rounded-full"
          />
        ))}

        {/* Main detent ticks, flat active pill highlight, and gear labels only (no %) */}
        {TBAR_SLOTS.map((slot) => {
          const isActive = activeSlot === slot.id;
          const yPct = toPct(slot.y);
          return (
            <div
              key={slot.id}
              aria-hidden="true"
              style={{ top: `${yPct.toFixed(2)}%` }}
              className="pointer-events-none absolute right-0 left-[46%] flex -translate-y-1/2 items-center gap-1.5"
            >
              <span
                className="h-[2px] w-[18%] shrink-0 rounded-full"
                style={{
                  backgroundColor: isActive
                    ? slot.color
                    : slot.id === 'R'
                      ? '#f59e0b'
                      : 'var(--theme-text-muted, #64748b)',
                  opacity: isActive ? 1 : 0.65,
                }}
              />
              <span
                className="flex flex-1 items-center justify-center rounded-md border px-2 py-0.5 font-mono leading-none"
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
              </span>
            </div>
          );
        })}

        {/* Flat T-bar handle with vertically centered symmetric grip icon */}
        <div
          data-testid="tbar-handle"
          aria-hidden="true"
          style={{
            top: `${handlePct.toFixed(2)}%`,
            backgroundColor: 'var(--theme-surface-elevated, #0c2836)',
            borderColor: activeMeta.stroke,
            transition:
              tbarDragY !== null ? 'none' : 'top 150ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-none absolute left-[6%] z-10 flex h-7 w-[52%] -translate-y-1/2 items-center justify-center rounded-lg border-2"
        >
          <svg
            viewBox="0 0 36 16"
            data-testid="tbar-handle-icon"
            aria-hidden="true"
            className="h-4 w-8"
          >
            <line
              x1="6"
              y1="4"
              x2="30"
              y2="4"
              stroke={activeMeta.color}
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.7"
            />
            <line
              x1="4"
              y1="8"
              x2="32"
              y2="8"
              stroke={activeMeta.color}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <line
              x1="6"
              y1="12"
              x2="30"
              y2="12"
              stroke={activeMeta.color}
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.7"
            />
          </svg>
        </div>

        {/* Left slot column: direct vertical pointer/touch/keyboard slider */}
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
