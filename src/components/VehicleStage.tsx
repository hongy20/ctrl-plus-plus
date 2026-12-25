import {
  MOTION_FLOOR_TILE_PX,
  MOTION_WHEEL_TREAD_PITCH_PX,
} from '../core/constants.ts';
import { DRIVE_GEAR_META, type DriveGear } from '../core/motion-gesture.ts';

export interface VehicleStageProps {
  activeGear: DriveGear | null;
  speedPct: number;
  steerPct: number;
  isCentered: boolean;
  isInverted: boolean;
  isBraking: boolean;
  floorX: number;
  floorY: number;
  floorHeadingDeg: number;
  wheelTreadOffsetPx: number;
}

const MAX_WHEEL_VISUAL_DEG = 32;
const TREAD_OFFSETS = [-30, -20, -10, 0, 10, 20, 30] as const;

function formatSteerText(steerPct: number, isCentered: boolean): string {
  if (isCentered || steerPct === 0) return 'CENTERED · 0%';
  if (steerPct < 0) return `LEFT ${Math.abs(steerPct)}%`;
  return `RIGHT ${steerPct}%`;
}

interface WheelTreadGroupProps {
  testId: string;
  strokeColor: string;
  offsetPx: number;
  width: number;
  height: number;
  clipId: string;
}

function TireWithTreads({
  testId,
  strokeColor,
  offsetPx,
  width,
  height,
  clipId,
}: WheelTreadGroupProps) {
  const halfW = width / 2;
  const halfH = height / 2;

  return (
    <>
      <rect
        x={-halfW}
        y={-halfH}
        width={width}
        height={height}
        rx="4"
        fill="#0b1120"
        stroke={strokeColor}
        strokeWidth="2"
      />
      <g clipPath={`url(#${clipId})`}>
        <g
          data-testid={testId}
          transform={`translate(0 ${(offsetPx % MOTION_WHEEL_TREAD_PITCH_PX).toFixed(2)})`}
        >
          {TREAD_OFFSETS.map((y) => (
            <path
              key={y}
              d={`M ${-halfW + 1} ${y} L -1 ${y - 2} L 1 ${y - 2} L ${halfW - 1} ${y} M ${-halfW + 1} ${y + 4.5} L ${halfW - 1} ${y + 4.5}`}
              stroke="#475569"
              strokeWidth="2"
              strokeLinecap="round"
              fill="none"
            />
          ))}
        </g>
      </g>
      {/* Subtle tire shoulder highlight */}
      <rect
        x={-halfW + 2}
        y={-halfH + 2}
        width="2"
        height={height - 4}
        rx="1"
        fill="#94a3b8"
        opacity="0.18"
      />
    </>
  );
}

/**
 * Option B bird's-eye virtual off-road buggy stage with 2D rotating/scrolling
 * textured floor, animated treads on all 4 wheels, curved steering trajectory path,
 * dashed max-angle front-wheel guides, centered 0% cue, stop hand badge, and 3-column HUD.
 */
export function VehicleStage({
  activeGear,
  speedPct,
  steerPct,
  isCentered,
  isInverted,
  isBraking,
  floorX,
  floorY,
  floorHeadingDeg,
  wheelTreadOffsetPx,
}: VehicleStageProps) {
  const roundedSpeed = Math.round(speedPct);
  const isStopped = roundedSpeed === 0;
  const wheelAngleDeg = (steerPct / 100) * MAX_WHEEL_VISUAL_DEG;
  const gearDisplay = activeGear ? DRIVE_GEAR_META[activeGear].shortLabel : 'STOP';
  const gearNumber = activeGear ? activeGear : 'N';
  const speedDisplay = roundedSpeed > 0 ? `+${roundedSpeed}%` : `${roundedSpeed}%`;
  const steerDisplay = formatSteerText(steerPct, isCentered);
  const speedFillPct = Math.abs(speedPct) / 2;
  const frontWheelStroke = isCentered ? '#34d399' : '#38bdf8';
  const curveShiftX = (steerPct / 100) * 68;
  const floorTransform = `translate(120 150) rotate(${(-floorHeadingDeg).toFixed(2)}) translate(${(-floorX).toFixed(2)} ${(-floorY).toFixed(2)})`;
  const statusText = isBraking ? 'BRAKING' : isStopped ? 'STOPPED' : 'ACTIVE';
  const statusDotClass = isBraking
    ? 'bg-rose-400'
    : isStopped
      ? 'bg-slate-400'
      : activeGear === 'R'
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  const activeChevrons = Math.round((Math.abs(steerPct) / 100) * 5);

  return (
    <div
      data-testid="vehicle-stage"
      className="space-y-2.5 rounded-xl border border-slate-700/90 bg-slate-900/90 p-2.5 shadow-inner"
    >
      <div className="relative mx-auto h-64 w-full max-w-sm overflow-hidden rounded-xl border border-slate-600/80 bg-slate-950">
        <svg
          data-testid="vehicle-svg"
          viewBox="0 0 240 260"
          className="h-full w-full"
          role="img"
          aria-label={`Bird's-eye vehicle view: ${gearDisplay}, speed ${speedDisplay}, steering ${steerDisplay}`}
        >
          <defs>
            <pattern
              id="motion-floor-tile"
              data-testid="vehicle-floor-pattern"
              width={MOTION_FLOOR_TILE_PX}
              height={MOTION_FLOOR_TILE_PX}
              patternUnits="userSpaceOnUse"
              patternTransform={floorTransform}
            >
              <rect width={MOTION_FLOOR_TILE_PX} height={MOTION_FLOOR_TILE_PX} fill="#0c1322" />
              <path
                d={`M 0 0 H ${MOTION_FLOOR_TILE_PX} M 0 0 V ${MOTION_FLOOR_TILE_PX}`}
                stroke="#1e293b"
                strokeWidth="1.5"
              />
              <line
                x1="32"
                y1="0"
                x2="32"
                y2={MOTION_FLOOR_TILE_PX}
                stroke="#334155"
                strokeWidth="1.2"
                strokeDasharray="8 8"
                opacity="0.65"
              />
              <circle cx="12" cy="14" r="1.4" fill="#334155" />
              <circle cx="50" cy="10" r="1.1" fill="#334155" />
              <circle cx="20" cy="46" r="1.6" fill="#334155" />
              <circle cx="54" cy="50" r="1.2" fill="#334155" />
              <circle cx="40" cy="28" r="1.0" fill="#475569" />
            </pattern>

            <clipPath id="clip-wheel-front">
              <rect x="-8" y="-19" width="16" height="38" rx="4" />
            </clipPath>
            <clipPath id="clip-wheel-rear">
              <rect x="-9" y="-21" width="18" height="42" rx="4" />
            </clipPath>

            <linearGradient id="buggy-body-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="50%" stopColor="#475569" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>

            <linearGradient id="trajectory-glow" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.05" />
            </linearGradient>
          </defs>

          {/* 2D Translating + Rotating Textured Asphalt Floor */}
          <rect x="0" y="0" width="240" height="260" fill="url(#motion-floor-tile)" />

          {/* Soft vignette to blend floor edges */}
          <rect
            x="0"
            y="0"
            width="240"
            height="260"
            fill="none"
            stroke="#020617"
            strokeWidth="12"
            opacity="0.55"
          />

          {/* Straight center guide highlighted in emerald when homed/centered at 0% */}
          <line
            data-testid="steer-center-guide"
            x1="120"
            y1="14"
            x2="120"
            y2="246"
            stroke={isCentered ? '#34d399' : '#475569'}
            strokeWidth={isCentered ? '2.5' : '1.4'}
            strokeDasharray={isCentered ? '6 4' : '4 8'}
            opacity={isCentered ? '0.95' : '0.45'}
          />

          {/* Curved steering trajectory ribbon when turning */}
          {!isCentered && (
            <g data-testid="steer-trajectory-arc" fill="none">
              <path
                d={`M 105 90 Q 105 44 ${105 + curveShiftX} 12`}
                stroke="url(#trajectory-glow)"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d={`M 135 90 Q 135 44 ${135 + curveShiftX} 12`}
                stroke="url(#trajectory-glow)"
                strokeWidth="7"
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Front & rear wishbone suspension arms + coil shocks */}
          <g stroke="#64748b" strokeWidth="3.5" strokeLinecap="round">
            <line x1="104" y1="80" x2="80" y2="86" />
            <line x1="104" y1="92" x2="80" y2="86" />
            <line x1="136" y1="80" x2="160" y2="86" />
            <line x1="136" y1="92" x2="160" y2="86" />
            <line x1="104" y1="176" x2="78" y2="180" />
            <line x1="104" y1="188" x2="78" y2="180" />
            <line x1="136" y1="176" x2="162" y2="180" />
            <line x1="136" y1="188" x2="162" y2="180" />
          </g>
          <g stroke="#f43f5e" strokeWidth="2" strokeDasharray="2 2">
            <line x1="106" y1="86" x2="90" y2="86" />
            <line x1="134" y1="86" x2="150" y2="86" />
            <line x1="106" y1="180" x2="90" y2="180" />
            <line x1="134" y1="180" x2="150" y2="180" />
          </g>

          {/* Front left wheel + dashed max-angle guides */}
          <g transform="translate(80, 86)">
            <line
              data-testid="steer-max-guide-left"
              x1="0"
              y1="0"
              x2="0"
              y2="-40"
              stroke="#94a3b8"
              strokeWidth="1.3"
              strokeDasharray="4 4"
              opacity="0.7"
              transform={`rotate(${-MAX_WHEEL_VISUAL_DEG})`}
            />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="-40"
              stroke="#94a3b8"
              strokeWidth="1.3"
              strokeDasharray="4 4"
              opacity="0.7"
              transform={`rotate(${MAX_WHEEL_VISUAL_DEG})`}
            />
            <path
              d="M -20 -31 A 36 36 0 0 1 20 -31"
              fill="none"
              stroke="#64748b"
              strokeWidth="1"
              opacity="0.55"
            />
            <g data-testid="front-wheel-left" transform={`rotate(${wheelAngleDeg.toFixed(1)})`}>
              <TireWithTreads
                testId="wheel-tread-fl"
                strokeColor={frontWheelStroke}
                offsetPx={wheelTreadOffsetPx}
                width={16}
                height={38}
                clipId="clip-wheel-front"
              />
            </g>
          </g>

          {/* Front right wheel + dashed max-angle guides */}
          <g transform="translate(160, 86)">
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="-40"
              stroke="#94a3b8"
              strokeWidth="1.3"
              strokeDasharray="4 4"
              opacity="0.7"
              transform={`rotate(${-MAX_WHEEL_VISUAL_DEG})`}
            />
            <line
              data-testid="steer-max-guide-right"
              x1="0"
              y1="0"
              x2="0"
              y2="-40"
              stroke="#94a3b8"
              strokeWidth="1.3"
              strokeDasharray="4 4"
              opacity="0.7"
              transform={`rotate(${MAX_WHEEL_VISUAL_DEG})`}
            />
            <path
              d="M -20 -31 A 36 36 0 0 1 20 -31"
              fill="none"
              stroke="#64748b"
              strokeWidth="1"
              opacity="0.55"
            />
            <g data-testid="front-wheel-right" transform={`rotate(${wheelAngleDeg.toFixed(1)})`}>
              <TireWithTreads
                testId="wheel-tread-fr"
                strokeColor={frontWheelStroke}
                offsetPx={wheelTreadOffsetPx}
                width={16}
                height={38}
                clipId="clip-wheel-front"
              />
            </g>
          </g>

          {/* Rear wheels with animated treads */}
          <g data-testid="rear-wheel-left" transform="translate(78, 180)">
            <TireWithTreads
              testId="wheel-tread-rl"
              strokeColor="#64748b"
              offsetPx={wheelTreadOffsetPx}
              width={18}
              height={42}
              clipId="clip-wheel-rear"
            />
          </g>
          <g data-testid="rear-wheel-right" transform="translate(162, 180)">
            <TireWithTreads
              testId="wheel-tread-rr"
              strokeColor="#64748b"
              offsetPx={wheelTreadOffsetPx}
              width={18}
              height={42}
              clipId="clip-wheel-rear"
            />
          </g>

          {/* Option B Tubular Off-Road Buggy Body */}
          {/* Front bull bar */}
          <path
            d="M 103 66 L 111 56 L 129 56 L 137 66"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {/* Main chassis tub */}
          <path
            d="M 105 68 L 135 68 L 143 108 L 144 176 L 136 206 L 104 206 L 96 176 L 97 108 Z"
            fill="url(#buggy-body-grad)"
            stroke={isCentered ? '#34d399' : '#38bdf8'}
            strokeWidth="2"
          />
          {/* Hood panel */}
          <path
            d="M 108 72 L 132 72 L 136 105 L 104 105 Z"
            fill="#1e293b"
            stroke="#64748b"
            strokeWidth="1.2"
          />
          {/* Cockpit cavity & twin seats */}
          <rect x="103" y="109" width="34" height="48" rx="6" fill="#0b1120" stroke="#475569" strokeWidth="1" />
          <rect x="106" y="122" width="12" height="22" rx="3" fill="#1e293b" stroke="#475569" strokeWidth="1" />
          <rect x="122" y="122" width="12" height="22" rx="3" fill="#1e293b" stroke="#475569" strokeWidth="1" />
          {/* Steering wheel */}
          <circle cx="112" cy="117" r="4" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          {/* Rear mounted spare tire */}
          <circle cx="120" cy="182" r="17" fill="#0b1120" stroke="#475569" strokeWidth="3.5" />
          <circle cx="120" cy="182" r="8" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
          <circle cx="120" cy="182" r="2.2" fill="#0f172a" />

          {/* Tubular roll-cage X-frame */}
          <g stroke="#94a3b8" strokeWidth="2.4" strokeLinecap="round" fill="none">
            <path d="M 105 106 L 105 162 L 135 162 L 135 106 Z" />
            <line x1="105" y1="106" x2="135" y2="162" strokeWidth="1.8" />
            <line x1="135" y1="106" x2="105" y2="162" strokeWidth="1.8" />
            <line x1="105" y1="106" x2="110" y2="74" strokeWidth="1.8" />
            <line x1="135" y1="106" x2="130" y2="74" strokeWidth="1.8" />
          </g>

          {/* Headlights */}
          <rect x="106" y="66" width="9" height="3.5" rx="1.5" fill="#fef08a" />
          <rect x="125" y="66" width="9" height="3.5" rx="1.5" fill="#fef08a" />

          {/* Brake / Tail lights */}
          <rect
            data-testid="vehicle-taillights"
            x="105"
            y="202"
            width="10"
            height="4"
            rx="1.5"
            fill={isBraking || isStopped ? '#f43f5e' : '#7f1d1d'}
          />
          <rect
            x="125"
            y="202"
            width="10"
            height="4"
            rx="1.5"
            fill={isBraking || isStopped ? '#f43f5e' : '#7f1d1d'}
          />
        </svg>

        {/* Explicit centered 0% pill */}
        <div
          data-testid="steer-center-indicator"
          data-centered={isCentered ? 'true' : 'false'}
          className={`pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-full border px-3 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap shadow ${
            isCentered
              ? 'border-emerald-400 bg-emerald-950/90 text-emerald-200'
              : 'border-sky-400 bg-slate-900/90 text-sky-200'
          }`}
        >
          {steerDisplay}
        </div>

        {/* Hand stop indicator shown when vehicle speed is 0% */}
        {isStopped && (
          <div
            data-testid="vehicle-stop-badge"
            className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1 rounded-full border border-rose-400/80 bg-rose-950/90 px-2.5 py-1 text-xs font-bold text-rose-100 shadow"
          >
            <span aria-hidden="true">✋</span>
            <span>STOP</span>
          </div>
        )}

        {/* Screen-down badge */}
        {isInverted && (
          <div
            data-testid="vehicle-inverted-badge"
            className="pointer-events-none absolute bottom-2 left-2 rounded-full border border-purple-400 bg-purple-950/90 px-2.5 py-1 text-[11px] font-semibold text-purple-100"
          >
            Screen Down — 0%
          </div>
        )}
      </div>

      {/* Option B 3-Column Motorsport Dashboard */}
      <div
        data-testid="vehicle-dashboard"
        className="grid grid-cols-3 divide-x divide-slate-700/80 rounded-xl border border-slate-700/80 bg-slate-950/90 py-2"
      >
        {/* Col 1: Gear + active dot */}
        <div className="flex flex-col items-center justify-center px-1.5 text-center">
          <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Gear
          </div>
          <div
            data-testid="dashboard-gear"
            className={`font-mono text-xl leading-tight font-black ${
              activeGear === 'R'
                ? 'text-amber-400'
                : activeGear
                  ? 'text-emerald-400'
                  : 'text-slate-300'
            }`}
          >
            {gearDisplay === 'STOP' ? 'STOP' : gearNumber}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[9px] font-bold tracking-wider text-slate-300 uppercase">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
            <span>{statusText}</span>
          </div>
        </div>

        {/* Col 2: Speed + bidirectional bar */}
        <div className="flex flex-col items-center justify-center gap-1 px-2 text-center">
          <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Speed
          </div>
          <div data-testid="dashboard-speed" className="font-mono text-lg leading-tight font-black text-white">
            {speedDisplay}
          </div>
          <div className="flex w-full items-center gap-1">
            <span aria-hidden="true" className="text-[9px] text-slate-500">
              ←
            </span>
            <div className="relative h-2 flex-1 overflow-hidden rounded-sm border border-slate-600 bg-slate-900">
              <div
                style={{
                  left: speedPct >= 0 ? '50%' : `${50 - speedFillPct}%`,
                  width: `${speedFillPct}%`,
                }}
                className={`absolute top-0 bottom-0 ${
                  isBraking
                    ? 'bg-rose-500'
                    : speedPct >= 0
                      ? 'bg-gradient-to-r from-emerald-500 to-sky-300'
                      : 'bg-amber-500'
                }`}
              />
              <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-white" />
            </div>
            <span aria-hidden="true" className="text-[9px] text-slate-500">
              →
            </span>
          </div>
        </div>

        {/* Col 3: Steering + segmented chevron bar */}
        <div className="flex flex-col items-center justify-center gap-1 px-2 text-center">
          <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Steering
          </div>
          <div
            data-testid="dashboard-steer"
            className={`font-mono text-xs leading-tight font-black ${
              isCentered ? 'text-emerald-300' : 'text-sky-300'
            }`}
          >
            {steerDisplay}
          </div>
          <div className="flex w-full justify-center gap-0.5" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((idx) => (
              <span
                key={idx}
                className={`h-1.5 flex-1 rounded-xs ${
                  isCentered
                    ? 'bg-emerald-500/40'
                    : idx < activeChevrons
                      ? 'bg-sky-400'
                      : 'bg-slate-800'
                }`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
