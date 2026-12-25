import { useRef } from 'react';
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

type ShifterSlot = DriveGear | 'N';

const TBAR_SLOTS = [
  { id: '3', label: '3', yPct: 14, colorClass: 'text-emerald-300', barColor: '#34d399' },
  { id: '2', label: '2', yPct: 32, colorClass: 'text-emerald-300', barColor: '#34d399' },
  { id: '1', label: '1', yPct: 50, colorClass: 'text-emerald-300', barColor: '#34d399' },
  { id: 'N', label: 'N', yPct: 68, colorClass: 'text-slate-300', barColor: '#94a3b8' },
  { id: 'R', label: 'R', yPct: 86, colorClass: 'text-amber-300', barColor: '#fbbf24' },
] as const;

const HGATE_POCKETS = [
  { id: '1', label: '1', xPct: 24, yPct: 22, color: '#34d399' },
  { id: '2', label: '2', xPct: 24, yPct: 78, color: '#34d399' },
  { id: '3', label: '3', xPct: 76, yPct: 22, color: '#34d399' },
  { id: 'R', label: 'R', xPct: 76, yPct: 78, color: '#fbbf24' },
  { id: 'N', label: 'N', xPct: 50, yPct: 50, color: '#94a3b8' },
] as const;

function slotFromTbarNormY(normY: number): ShifterSlot {
  if (normY < 0.23) return '3';
  if (normY < 0.41) return '2';
  if (normY < 0.59) return '1';
  if (normY < 0.77) return 'N';
  return 'R';
}

function slotFromHgateNormXY(normX: number, normY: number): ShifterSlot {
  if (normY >= 0.36 && normY <= 0.64) return 'N';
  if (normX < 0.5) {
    return normY < 0.5 ? '1' : '2';
  }
  return normY < 0.5 ? '3' : 'R';
}

/**
 * Dual-style reusable speed-holding gear shifter with tap & pointer-drag support plus N (Neutral).
 * - Option A (`tbar`): Vertical sequential T-bar slot lever
 * - Option B (`hgate`): Manual machined H-pattern gate with spherical shift knob
 */
export function GearBox({
  activeGear,
  onSelectGear,
  onSelectNeutral,
  variant = 'hgate',
  disabled = false,
}: GearBoxProps) {
  const draggingRef = useRef(false);
  const lastDragSlotRef = useRef<ShifterSlot | null>(null);

  const activeSlot: ShifterSlot = activeGear ?? 'N';

  const commitSlot = (slot: ShifterSlot) => {
    if (disabled) return;
    if (slot === 'N') {
      onSelectNeutral?.();
    } else {
      onSelectGear(slot);
    }
  };

  const handleTbarPointer = (el: HTMLElement, clientY: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    const normY = (clientY - rect.top) / rect.height;
    const slot = slotFromTbarNormY(normY);
    if (slot !== lastDragSlotRef.current) {
      lastDragSlotRef.current = slot;
      commitSlot(slot);
    }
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
    const activeMeta = TBAR_SLOTS.find((s) => s.id === activeSlot) ?? TBAR_SLOTS[3];

    return (
      <div
        data-testid="gear-box"
        data-variant="tbar"
        role="group"
        aria-label="Gear Shifter (T-Bar)"
        className="flex h-full min-h-52 flex-col justify-between rounded-xl border border-slate-700 bg-slate-950/80 p-2.5 select-none"
      >
        <div className="text-center text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
          Sequential T-Bar
        </div>

        <div
          data-testid="tbar-track"
          onPointerDown={(e) => {
            if (disabled) return;
            draggingRef.current = true;
            lastDragSlotRef.current = null;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            handleTbarPointer(e.currentTarget, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current || disabled) return;
            handleTbarPointer(e.currentTarget, e.clientY);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
            lastDragSlotRef.current = null;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
            lastDragSlotRef.current = null;
          }}
          className="relative mx-auto h-44 w-full max-w-36 touch-none"
        >
          {/* Recessed vertical metallic slot track */}
          <div className="pointer-events-none absolute top-2 bottom-2 left-8 w-8 -translate-x-1/2 rounded-full border-2 border-slate-500 bg-gradient-to-b from-slate-700 via-slate-900 to-slate-800 p-1 shadow-inner">
            <div className="h-full w-full rounded-full bg-slate-950" />
          </div>

          {/* Wide ergonomic T-bar handle positioned at active gear */}
          <div
            data-testid="tbar-handle"
            style={{ top: `${activeMeta.yPct}%` }}
            className="pointer-events-none absolute left-8 flex h-8 w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-lg border-2 border-slate-400 bg-gradient-to-b from-slate-500 via-slate-800 to-slate-950 shadow-lg transition-[top] duration-150"
          >
            <span
              style={{ backgroundColor: activeMeta.barColor, boxShadow: `0 0 8px ${activeMeta.barColor}` }}
              className="h-1.5 w-10 rounded-full"
            />
          </div>

          {/* Detent ticks & clickable gear buttons aligned on the right */}
          {TBAR_SLOTS.map((slot) => {
            const isActive = activeSlot === slot.id;
            const speedHint =
              slot.id === 'N'
                ? '0%'
                : `${DRIVE_GEAR_META[slot.id].speedPct > 0 ? '+' : ''}${DRIVE_GEAR_META[slot.id].speedPct}%`;
            return (
              <button
                key={slot.id}
                type="button"
                data-testid={`gear-btn-${slot.id}`}
                aria-pressed={isActive}
                disabled={disabled}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => commitSlot(slot.id)}
                style={{ top: `${slot.yPct}%` }}
                className={`absolute right-0 left-14 flex h-7 -translate-y-1/2 items-center gap-1.5 rounded px-1.5 text-left transition-colors disabled:opacity-40 ${
                  isActive ? 'bg-slate-800/90 ring-1 ring-slate-500' : 'hover:bg-slate-900/70'
                }`}
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: isActive ? slot.barColor : '#475569' }}
                  className="h-0.5 w-3 shrink-0 rounded-full"
                />
                <span className={`font-mono text-sm font-black ${isActive ? slot.colorClass : 'text-slate-400'}`}>
                  {slot.label}
                </span>
                <span className="ml-auto font-mono text-[9px] text-slate-400">{speedHint}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Option B: Manual H-Pattern Shifter Gate
  const activePocket = HGATE_POCKETS.find((p) => p.id === activeSlot) ?? HGATE_POCKETS[4];

  return (
    <div
      data-testid="gear-box"
      data-variant="hgate"
      role="group"
      aria-label="Gear Shifter (H-Pattern Gate)"
      className="flex h-full min-h-52 flex-col justify-between rounded-xl border border-slate-700 bg-slate-950/80 p-2.5 select-none"
    >
      <div className="text-center text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
        H-Pattern Gate
      </div>

      <div
        data-testid="hgate-plate"
        onPointerDown={(e) => {
          if (disabled) return;
          draggingRef.current = true;
          lastDragSlotRef.current = null;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          handleHgatePointer(e.currentTarget, e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current || disabled) return;
          handleHgatePointer(e.currentTarget, e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
          lastDragSlotRef.current = null;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          lastDragSlotRef.current = null;
        }}
        className="relative mx-auto h-40 w-full max-w-40 touch-none rounded-xl border-2 border-slate-500/80 bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 p-2 shadow-inner"
      >
        {/* Corner plate bolts */}
        <span aria-hidden="true" className="absolute top-1.5 left-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="absolute bottom-1.5 left-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />

        {/* Recessed H-pattern tracks */}
        <svg viewBox="0 0 100 100" className="pointer-events-none h-full w-full" aria-hidden="true">
          <g stroke="#0b1120" strokeWidth="10" strokeLinecap="round" fill="none">
            <line x1="24" y1="22" x2="24" y2="78" />
            <line x1="76" y1="22" x2="76" y2="78" />
            <line x1="24" y1="50" x2="76" y2="50" />
          </g>
          <g stroke="#334155" strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.55">
            <line x1="24" y1="22" x2="24" y2="78" />
            <line x1="76" y1="22" x2="76" y2="78" />
            <line x1="24" y1="50" x2="76" y2="50" />
          </g>
        </svg>

        {/* Circular gear pocket buttons */}
        {HGATE_POCKETS.map((pocket) => {
          const isActive = activeSlot === pocket.id;
          const isNeutral = pocket.id === 'N';
          return (
            <button
              key={pocket.id}
              type="button"
              data-testid={`gear-btn-${pocket.id}`}
              aria-pressed={isActive}
              disabled={disabled}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => commitSlot(pocket.id)}
              style={{ left: `${pocket.xPct}%`, top: `${pocket.yPct}%` }}
              className={`absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 font-mono font-black transition-all disabled:opacity-40 ${
                isNeutral ? 'h-7 w-7 text-[10px]' : 'h-10 w-10 text-sm'
              } ${
                isActive
                  ? 'border-transparent bg-transparent text-transparent'
                  : pocket.id === 'R'
                    ? 'border-slate-600 bg-slate-950 text-amber-400'
                    : 'border-slate-600 bg-slate-950 text-slate-300'
              }`}
            >
              {pocket.label}
            </button>
          );
        })}

        {/* Brushed-metal spherical shift knob seated in active pocket */}
        <div
          data-testid="hgate-knob"
          style={{
            left: `${activePocket.xPct}%`,
            top: `${activePocket.yPct}%`,
            borderColor: activePocket.color,
            boxShadow: `0 0 12px ${activePocket.color}`,
          }}
          className="pointer-events-none absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-gradient-to-br from-slate-200 via-slate-500 to-slate-900 font-mono text-base font-black text-slate-950 transition-all duration-150"
        >
          {activePocket.label}
        </div>
      </div>
    </div>
  );
}
