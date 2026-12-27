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

/**
 * Reusable machined metallic sequential vertical T-bar speed-holding gear shifter
 * supporting direct vertical drag (pointer, touch, keyboard) and right-side label taps
 * across 5 forward gears (1–5), Neutral (N -> smooth stop), and Reverse (R).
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
      role="group"
      aria-label="Gear Shifter (T-Bar)"
      className={`flex h-full ${compact ? 'min-h-0 p-1.5' : 'min-h-52 p-2'} flex-col justify-between rounded-xl border border-slate-700 bg-slate-950/80 select-none`}
    >
      <div className={`text-center ${compact ? 'text-xs' : 'text-[10px]'} font-semibold tracking-wider text-slate-300 uppercase`}>
        {compact ? 'Gearbox' : 'Sequential T-Bar'}
      </div>

      <div
        className={`relative mx-auto w-full max-w-40 ${compact ? 'min-h-0 flex-1' : 'h-48'}`}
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
