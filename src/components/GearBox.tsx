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

const TBAR_VIEW_H = 210;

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

const HGATE_POCKETS = [
  { id: '1', label: '1', xPct: 20, yPct: 22, color: '#34d399' },
  { id: '2', label: '2', xPct: 20, yPct: 78, color: '#34d399' },
  { id: '3', label: '3', xPct: 50, yPct: 22, color: '#34d399' },
  { id: '4', label: '4', xPct: 50, yPct: 78, color: '#34d399' },
  { id: '5', label: '5', xPct: 80, yPct: 22, color: '#34d399' },
  { id: 'R', label: 'R', xPct: 80, yPct: 78, color: '#fbbf24' },
  { id: 'N', label: 'N', xPct: 50, yPct: 50, color: '#94a3b8' },
] as const;

function slotFromTbarNormY(normY: number): ShifterSlot {
  if (normY < 1 / 7) return '5';
  if (normY < 2 / 7) return '4';
  if (normY < 3 / 7) return '3';
  if (normY < 4 / 7) return '2';
  if (normY < 5 / 7) return '1';
  if (normY < 6 / 7) return 'N';
  return 'R';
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
 * Dual-style reusable speed-holding gear shifter with tap & pointer-drag support
 * across 5 forward gears (1–5), Reverse (R), and Neutral (N -> smooth stop).
 * - Option A (`tbar`): Machined metallic SVG sequential T-bar slot shifter
 * - Option B (`hgate`): 3-column manual H-pattern gate with spherical shift knob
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
    const activeMeta = TBAR_SLOTS.find((s) => s.id === activeSlot) ?? TBAR_SLOTS[5];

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
          className="relative mx-auto h-48 w-full max-w-40 touch-none"
        >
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
              y="8"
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
              y="16"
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
                transform: `translateY(${activeMeta.y}px)`,
                transition: 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1)',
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

          {/* Accessible transparent click hit targets aligned over each slot row */}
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
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => commitSlot(slot.id)}
                style={{ top: `${yPct.toFixed(2)}%` }}
                className="absolute right-0 left-0 h-6 -translate-y-1/2 rounded opacity-0 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sky-400"
              />
            );
          })}
        </div>
      </div>
    );
  }

  // Option B: 3-column Manual 5-Speed + Reverse H-Pattern Shifter Gate
  const activePocket = HGATE_POCKETS.find((p) => p.id === activeSlot) ?? HGATE_POCKETS[6];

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
        className="relative mx-auto h-40 w-full max-w-44 touch-none rounded-xl border-2 border-slate-500/80 bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 p-2 shadow-inner"
      >
        {/* Corner plate bolts */}
        <span aria-hidden="true" className="absolute top-1.5 left-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="absolute bottom-1.5 left-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />
        <span aria-hidden="true" className="absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full bg-slate-400/70" />

        {/* Recessed 3-column H-pattern tracks */}
        <svg viewBox="0 0 100 100" className="pointer-events-none h-full w-full" aria-hidden="true">
          <g stroke="#0b1120" strokeWidth="9" strokeLinecap="round" fill="none">
            <line x1="20" y1="22" x2="20" y2="78" />
            <line x1="50" y1="22" x2="50" y2="78" />
            <line x1="80" y1="22" x2="80" y2="78" />
            <line x1="20" y1="50" x2="80" y2="50" />
          </g>
          <g stroke="#334155" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity="0.55">
            <line x1="20" y1="22" x2="20" y2="78" />
            <line x1="50" y1="22" x2="50" y2="78" />
            <line x1="80" y1="22" x2="80" y2="78" />
            <line x1="20" y1="50" x2="80" y2="50" />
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
              aria-label={isNeutral ? 'Neutral' : `Gear ${pocket.label}`}
              aria-pressed={isActive}
              disabled={disabled}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => commitSlot(pocket.id)}
              style={{ left: `${pocket.xPct}%`, top: `${pocket.yPct}%` }}
              className={`absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 font-mono font-black transition-all disabled:opacity-40 ${
                isNeutral ? 'h-6 w-6 text-[9px]' : 'h-8 w-8 text-xs'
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
            boxShadow: `0 0 11px ${activePocket.color}`,
          }}
          className="pointer-events-none absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-gradient-to-br from-slate-200 via-slate-500 to-slate-900 font-mono text-sm font-black text-slate-950 transition-all duration-150"
        >
          {activePocket.label}
        </div>
      </div>
    </div>
  );
}
