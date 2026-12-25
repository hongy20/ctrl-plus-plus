import { DRIVE_GEAR_META, type DriveGear } from '../core/motion-gesture.ts';
import { MOTION_FLOOR_TILE_PX } from '../core/constants.ts';

export interface VehicleStageProps {
  activeGear: DriveGear | null;
  speedPct: number;
  steerPct: number;
  isCentered: boolean;
  isInverted: boolean;
  isBraking: boolean;
  floorOffsetPx: number;
}

const MAX_WHEEL_VISUAL_DEG = 35;

function formatSteerText(steerPct: number, isCentered: boolean): string {
  if (isCentered || steerPct === 0) return 'CENTERED · 0%';
  if (steerPct < 0) return `LEFT ${Math.abs(steerPct)}%`;
  return `RIGHT ${steerPct}%`;
}

/**
 * Reusable bird's-eye virtual vehicle stage with a scrolling textured floor,
 * dashed max-steering-angle front wheel guides, explicit centered 0% indicator,
 * hand stop overlay, and compact speed/gear/steering dashboard.
 */
export function VehicleStage({
  activeGear,
  speedPct,
  steerPct,
  isCentered,
  isInverted,
  isBraking,
  floorOffsetPx,
}: VehicleStageProps) {
  const roundedSpeed = Math.round(speedPct);
  const isStopped = roundedSpeed === 0;
  const wheelAngleDeg = (steerPct / 100) * MAX_WHEEL_VISUAL_DEG;
  const gearDisplay = activeGear ? DRIVE_GEAR_META[activeGear].shortLabel : 'STOP';
  const speedDisplay = roundedSpeed > 0 ? `+${roundedSpeed}%` : `${roundedSpeed}%`;
  const steerDisplay = formatSteerText(steerPct, isCentered);
  const speedFillPct = Math.abs(speedPct) / 2;
  const wheelColor = isCentered ? '#34d399' : '#38bdf8';

  return (
    <div
      data-testid="vehicle-stage"
      className="space-y-3 rounded-xl border border-slate-700 bg-slate-900/80 p-3"
    >
      <div className="relative mx-auto h-64 w-full max-w-sm overflow-hidden rounded-xl border border-slate-600 bg-slate-950">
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
              patternTransform={`translate(0 ${floorOffsetPx.toFixed(2)})`}
            >
              <rect width={MOTION_FLOOR_TILE_PX} height={MOTION_FLOOR_TILE_PX} fill="#0f172a" />
              <path
                d={`M 0 0 H ${MOTION_FLOOR_TILE_PX} M 0 0 V ${MOTION_FLOOR_TILE_PX}`}
                stroke="#1e293b"
                strokeWidth="1.5"
              />
              <circle cx="14" cy="18" r="1.5" fill="#334155" />
              <circle cx="48" cy="12" r="1.2" fill="#334155" />
              <circle cx="30" cy="44" r="1.8" fill="#334155" />
              <circle cx="52" cy="52" r="1.2" fill="#334155" />
              <circle cx="10" cy="54" r="1.2" fill="#334155" />
              <line x1="0" y1="32" x2="64" y2="32" stroke="#1e293b" strokeWidth="1" strokeDasharray="4 6" />
            </pattern>
          </defs>

          {/* Scrolling textured floor */}
          <rect x="0" y="0" width="240" height="260" fill="url(#motion-floor-tile)" />

          {/* Subtle center lane stripe */}
          <line
            x1="120"
            y1="0"
            x2="120"
            y2="260"
            stroke="#334155"
            strokeWidth="2"
            strokeDasharray="10 10"
            opacity="0.7"
          />

          {/* Straight center guide highlighted when homed/centered at 0% */}
          <line
            data-testid="steer-center-guide"
            x1="120"
            y1="26"
            x2="120"
            y2="92"
            stroke={isCentered ? '#34d399' : '#475569'}
            strokeWidth={isCentered ? '3' : '1.5'}
            strokeDasharray={isCentered ? undefined : '3 5'}
          />

          {/* Front wheel steering guides: dashed max angles (-35° and +35°) */}
          <g transform="translate(86, 86)">
            <line
              data-testid="steer-max-guide-left"
              x1="0"
              y1="0"
              x2="0"
              y2="-36"
              stroke="#64748b"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              transform={`rotate(${-MAX_WHEEL_VISUAL_DEG})`}
            />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="-36"
              stroke="#64748b"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              transform={`rotate(${MAX_WHEEL_VISUAL_DEG})`}
            />
            <g data-testid="front-wheel-left" transform={`rotate(${wheelAngleDeg.toFixed(1)})`}>
              <rect
                x="-8"
                y="-19"
                width="16"
                height="38"
                rx="4"
                fill="#020617"
                stroke={wheelColor}
                strokeWidth="2.5"
              />
              <line x1="-5" y1="-8" x2="5" y2="-8" stroke={wheelColor} strokeWidth="1.5" />
              <line x1="-5" y1="8" x2="5" y2="8" stroke={wheelColor} strokeWidth="1.5" />
            </g>
          </g>

          <g transform="translate(154, 86)">
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="-36"
              stroke="#64748b"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              transform={`rotate(${-MAX_WHEEL_VISUAL_DEG})`}
            />
            <line
              data-testid="steer-max-guide-right"
              x1="0"
              y1="0"
              x2="0"
              y2="-36"
              stroke="#64748b"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              transform={`rotate(${MAX_WHEEL_VISUAL_DEG})`}
            />
            <g data-testid="front-wheel-right" transform={`rotate(${wheelAngleDeg.toFixed(1)})`}>
              <rect
                x="-8"
                y="-19"
                width="16"
                height="38"
                rx="4"
                fill="#020617"
                stroke={wheelColor}
                strokeWidth="2.5"
              />
              <line x1="-5" y1="-8" x2="5" y2="-8" stroke={wheelColor} strokeWidth="1.5" />
              <line x1="-5" y1="8" x2="5" y2="8" stroke={wheelColor} strokeWidth="1.5" />
            </g>
          </g>

          {/* Rear wheels */}
          <rect
            x="77"
            y="162"
            width="18"
            height="42"
            rx="4"
            fill="#020617"
            stroke="#64748b"
            strokeWidth="2"
          />
          <rect
            x="145"
            y="162"
            width="18"
            height="42"
            rx="4"
            fill="#020617"
            stroke="#64748b"
            strokeWidth="2"
          />

          {/* Chassis */}
          <rect
            x="93"
            y="64"
            width="54"
            height="148"
            rx="16"
            fill="#1e293b"
            stroke={isCentered ? '#34d399' : '#38bdf8'}
            strokeWidth="2.5"
          />
          {/* Front windshield / canopy */}
          <path
            d="M 101 112 L 139 112 L 134 134 L 106 134 Z"
            fill="#0f172a"
            stroke="#64748b"
            strokeWidth="1.5"
          />
          {/* Rear window */}
          <path
            d="M 106 164 L 134 164 L 137 182 L 103 182 Z"
            fill="#0f172a"
            stroke="#475569"
            strokeWidth="1.2"
          />
          {/* Headlights */}
          <rect x="99" y="67" width="12" height="5" rx="2" fill="#fde68a" />
          <rect x="129" y="67" width="12" height="5" rx="2" fill="#fde68a" />
          {/* Brake / tail lights */}
          <rect
            data-testid="vehicle-taillights"
            x="99"
            y="204"
            width="12"
            height="5"
            rx="2"
            fill={isBraking || isStopped ? '#f43f5e' : '#7f1d1d'}
          />
          <rect
            x="129"
            y="204"
            width="12"
            height="5"
            rx="2"
            fill={isBraking || isStopped ? '#f43f5e' : '#7f1d1d'}
          />
        </svg>

        {/* Explicit centered 0% pill */}
        <div
          data-testid="steer-center-indicator"
          data-centered={isCentered ? 'true' : 'false'}
          className={`pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-full border px-3 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap ${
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

      {/* Dashboard readout */}
      <div data-testid="vehicle-dashboard" className="space-y-2 rounded-lg bg-slate-950/80 p-2.5">
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Gear</div>
            <div data-testid="dashboard-gear" className="font-mono text-sm font-bold text-white">
              {gearDisplay}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Speed</div>
            <div data-testid="dashboard-speed" className="font-mono text-sm font-bold text-white">
              {speedDisplay}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase">Steering</div>
            <div
              data-testid="dashboard-steer"
              className={`font-mono text-xs font-bold ${
                isCentered ? 'text-emerald-300' : 'text-sky-300'
              }`}
            >
              {steerDisplay}
            </div>
          </div>
        </div>

        <div className="relative h-2.5 overflow-hidden rounded-full border border-slate-700 bg-slate-900">
          <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-slate-500" />
          <div
            style={{
              left: speedPct >= 0 ? '50%' : `${50 - speedFillPct}%`,
              width: `${speedFillPct}%`,
            }}
            className={`absolute top-0 bottom-0 ${
              isBraking
                ? 'bg-rose-500'
                : speedPct >= 0
                  ? 'bg-emerald-500'
                  : 'bg-amber-500'
            }`}
          />
        </div>
      </div>
    </div>
  );
}
