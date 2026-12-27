import type { HubLedColor, StallDirection } from '../core/contracts.ts';
import type { DriveGear } from '../core/motion-gesture.ts';

export interface InstrumentClusterProps {
  connected: boolean;
  ledColor: HubLedColor;
  batteryPct: number | null;
  voltageMv: number | null;
  tempDeciC: number | null;
  speedMps: number;
  targetSpeedMps?: number;
  maxSpeedMps: number;
  activeGear: DriveGear | null;
  steerPct: number;
  isCentered: boolean;
  isBraking: boolean;
  isHeadingHoldActive: boolean;
  stallDirection: StallDirection | null;
  isManeuverActive: boolean;
}

const LED_HEX = {
  pink: '#f472b6',
  purple: '#a855f7',
  blue: '#3b82f6',
  'light-blue': '#7dd3fc',
  cyan: '#22d3ee',
  green: '#22c55e',
  yellow: '#facc15',
  orange: '#fb923c',
  red: '#ef4444',
  white: '#f8fafc',
} as const satisfies Record<HubLedColor, string>;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  sweepFlag: 0 | 1,
): string {
  const span = Math.abs(endDeg - startDeg);
  if (span < 0.05) return '';
  const largeArc = span > 180 ? 1 : 0;
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} ${sweepFlag} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

/**
 * Pure read-only 3-pod sports car instrument cluster inside a curved binnacle hood.
 * Shows blue-ish target speed highlight + red current-speed hand aligned at target.
 * Contains zero buttons, zero interactive controls, zero flip lamp, and no virtual VehicleStage.
 */
export function InstrumentCluster({
  connected,
  ledColor,
  batteryPct,
  voltageMv,
  tempDeciC,
  speedMps,
  targetSpeedMps = 0,
  maxSpeedMps,
  activeGear,
  steerPct,
  isCentered,
  isBraking,
  isHeadingHoldActive,
  stallDirection,
  isManeuverActive,
}: InstrumentClusterProps) {
  const ledHex = LED_HEX[ledColor];
  const safeMax = maxSpeedMps > 0 ? maxSpeedMps : 1;
  const speedRatio = clamp(Math.abs(speedMps) / safeMax, 0, 1);
  const targetRatio = clamp(Math.abs(targetSpeedMps) / safeMax, 0, 1);
  const signedPct = Math.round((speedMps / safeMax) * 100);
  const speedPctText = `${signedPct > 0 ? '+' : ''}${signedPct}%`;
  const speedSignStr = speedMps > 0.005 ? '+' : '';
  const battSafe = batteryPct !== null ? clamp(Math.round(batteryPct), 0, 100) : 0;
  const battText = batteryPct !== null ? `${battSafe}%` : '--';
  const voltageText = voltageMv !== null ? `${(voltageMv / 1000).toFixed(1)}V` : '--';
  const tempC = tempDeciC !== null ? tempDeciC / 10 : null;
  const tempText = tempC !== null ? `${tempC.toFixed(1)}°C` : '--';
  const tempRatio = tempC !== null ? clamp((tempC - 15) / 50, 0, 1) : 0;

  const steerCentered = isCentered || steerPct === 0;
  const steerColor = steerCentered ? '#34d399' : '#38bdf8';
  const steerReadout = steerCentered
    ? '0° CTR'
    : steerPct < 0
      ? `L ${Math.abs(steerPct)}%`
      : `R ${steerPct}%`;

  const gearLabel = activeGear ?? 'N';
  const gearColor = activeGear === 'R' ? '#fbbf24' : activeGear ? '#34d399' : '#cbd5e1';
  const gearBorder = activeGear === 'R' ? '#f59e0b' : activeGear ? '#10b981' : '#475569';

  const lamps = [
    {
      testId: 'telltale-hub',
      x: 76,
      label: 'HUB',
      active: connected,
      color: ledHex,
      hasDot: true,
    },
    {
      testId: 'telltale-hold',
      x: 157,
      label: 'HOLD',
      active: isHeadingHoldActive,
      color: '#34d399',
      hasDot: false,
    },
    {
      testId: 'telltale-brake',
      x: 238,
      label: '(!)',
      active: isBraking,
      color: '#fb7185',
      hasDot: false,
    },
    {
      testId: 'telltale-stall',
      x: 319,
      label:
        stallDirection === 'forward'
          ? '⚠ FWD'
          : stallDirection === 'reverse'
            ? '⚠ REV'
            : '⚠ STL',
      active: stallDirection !== null,
      color: '#fbbf24',
      hasDot: false,
    },
    {
      testId: 'telltale-auto',
      x: 400,
      label: '↻ AUTO',
      active: isManeuverActive,
      color: '#38bdf8',
      hasDot: false,
    },
  ] as const;

  const lcx = 108;
  const lcy = 148;
  const lArcR = 56;
  const battEndDeg = 140 + (battSafe / 100) * 80;
  const battColor = battSafe < 10 ? '#f43f5e' : battSafe < 30 ? '#fbbf24' : '#34d399';
  const battMarker = polarToCartesian(lcx, lcy, lArcR, battEndDeg);

  const tempEndDeg = 40 - tempRatio * 80;
  const tempColor =
    tempC !== null && tempC >= 52 ? '#f43f5e' : tempC !== null && tempC >= 40 ? '#fbbf24' : '#38bdf8';
  const tempMarker = polarToCartesian(lcx, lcy, lArcR, tempEndDeg);

  const ccx = 270;
  const ccy = 142;
  const cArcR = 76;
  const targetDeg = 150 + targetRatio * 240;
  const needleDeg = 150 + speedRatio * 240;
  const targetArcPath =
    targetRatio > 0.005 ? describeArc(ccx, ccy, cArcR, 150, targetDeg, 1) : '';
  const targetActive = targetRatio > 0.005;

  const rcx = 432;
  const rcy = 148;
  const rArcR = 56;
  const steerEndDeg = 270 + (steerPct / 100) * 60;
  const steerArcPath =
    steerPct === 0
      ? ''
      : describeArc(rcx, rcy, rArcR, 270, steerEndDeg, steerPct < 0 ? 0 : 1);

  const scaleMarks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const ang = 150 + frac * 240;
    const pt = polarToCartesian(ccx, ccy, 55, ang);
    return {
      x: pt.x.toFixed(1),
      y: (pt.y + 4).toFixed(1),
      label: (frac * safeMax).toFixed(frac === 0 ? 0 : 1),
    };
  });

  return (
    <div
      data-testid="instrument-cluster"
      className="pointer-events-none flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl border border-slate-800/80 bg-slate-950/80 select-none"
    >
      <svg
        viewBox="0 0 540 246"
        className="h-full w-full"
        role="img"
        aria-label={`Instrument cluster: Gear ${gearLabel}, speed ${speedSignStr}${speedMps.toFixed(2)} m/s, target ${targetSpeedMps.toFixed(2)} m/s, battery ${battText}, temperature ${tempText}, steering ${steerReadout}`}
      >
        <defs>
          <linearGradient id="binnacle-hood" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="18%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#090d16" />
          </linearGradient>
          <linearGradient id="bezel-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#94a3b8" />
            <stop offset="35%" stopColor="#334155" />
            <stop offset="70%" stopColor="#64748b" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
          <radialGradient id="dial-glass" cx="50%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#111c33" />
            <stop offset="65%" stopColor="#070c17" />
            <stop offset="100%" stopColor="#02050c" />
          </radialGradient>
          <linearGradient id="target-arc-grad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#0ea5e9" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <linearGradient id="gear-win-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#020617" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
        </defs>

        <path
          d="M 10 234 L 24 44 Q 30 14 68 11 L 270 5 L 472 11 Q 510 14 516 44 L 530 234 Q 530 241 520 241 L 20 241 Q 10 241 10 234 Z"
          fill="url(#binnacle-hood)"
          stroke="#475569"
          strokeWidth="2"
        />
        <path
          d="M 19 230 L 31 48 Q 36 22 70 18 L 270 12 L 470 18 Q 504 22 509 48 L 521 230 Q 521 235 513 235 L 27 235 Q 19 235 19 230 Z"
          fill="#030712"
          stroke="#1e293b"
          strokeWidth="1.5"
        />
        <path
          d="M 86 13 Q 270 6 454 13"
          fill="none"
          stroke={ledHex}
          strokeWidth="2.5"
          opacity={connected ? 0.65 : 0.15}
          strokeLinecap="round"
        />

        {lamps.map((lamp) => {
          const cx = lamp.x + 32;
          return (
            <g
              key={lamp.testId}
              data-testid={lamp.testId}
              data-active={lamp.active ? 'true' : 'false'}
              opacity={lamp.active ? 1 : 0.26}
              style={lamp.active ? { filter: `drop-shadow(0 0 5px ${lamp.color})` } : undefined}
            >
              <rect
                x={lamp.x}
                y={19}
                width={64}
                height={20}
                rx={4}
                fill={lamp.active ? 'rgba(15,23,42,0.92)' : 'rgba(15,23,42,0.5)'}
                stroke={lamp.active ? lamp.color : '#475569'}
                strokeWidth="1.2"
              />
              {lamp.hasDot && (
                <circle cx={lamp.x + 11} cy={29} r={3.5} fill={lamp.active ? lamp.color : '#64748b'} />
              )}
              <text
                x={lamp.hasDot ? cx + 5 : cx}
                y={33}
                textAnchor="middle"
                fontSize="12"
                fontWeight="800"
                fontFamily="ui-monospace, monospace"
                fill={lamp.active ? lamp.color : '#94a3b8'}
              >
                {lamp.label}
              </text>
            </g>
          );
        })}

        {/* Left wing pod: E-F battery and C-H temperature */}
        <g data-testid="cluster-pod-left">
          <circle cx={lcx} cy={lcy} r={74} fill="url(#bezel-ring)" />
          <circle cx={lcx} cy={lcy} r={68} fill="url(#dial-glass)" stroke="#0f172a" strokeWidth="2" />
          <path d={describeArc(lcx, lcy, lArcR, 140, 220, 1)} fill="none" stroke="#1e293b" strokeWidth="7" strokeLinecap="round" />
          <path d={describeArc(lcx, lcy, lArcR, 140, 148, 1)} fill="none" stroke="#f43f5e" strokeWidth="7" opacity="0.8" />
          {battSafe > 0 && (
            <path d={describeArc(lcx, lcy, lArcR, 140, battEndDeg, 1)} fill="none" stroke={battColor} strokeWidth="7" strokeLinecap="round" />
          )}
          {[0, 25, 50, 75, 100].map((pct) => {
            const a = 140 + (pct / 100) * 80;
            const p1 = polarToCartesian(lcx, lcy, lArcR - 6, a);
            const p2 = polarToCartesian(lcx, lcy, lArcR + 5, a);
            return (
              <line key={pct} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={pct === 0 ? '#f43f5e' : '#64748b'} strokeWidth={pct % 50 === 0 ? 2 : 1.2} />
            );
          })}
          {batteryPct !== null && (
            <circle cx={battMarker.x} cy={battMarker.y} r={4} fill="#f8fafc" stroke={battColor} strokeWidth="1.8" />
          )}
          <text x={72} y={102} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#cbd5e1">F</text>
          <text x={72} y={202} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#f87171">E</text>

          <path d={describeArc(lcx, lcy, lArcR, 40, -40, 0)} fill="none" stroke="#1e293b" strokeWidth="7" strokeLinecap="round" />
          <path d={describeArc(lcx, lcy, lArcR, -28, -40, 0)} fill="none" stroke="#f43f5e" strokeWidth="7" opacity="0.8" />
          {tempRatio > 0 && (
            <path d={describeArc(lcx, lcy, lArcR, 40, tempEndDeg, 0)} fill="none" stroke={tempColor} strokeWidth="7" strokeLinecap="round" />
          )}
          {[0, 25, 50, 75, 100].map((pct) => {
            const a = 40 - (pct / 100) * 80;
            const p1 = polarToCartesian(lcx, lcy, lArcR - 6, a);
            const p2 = polarToCartesian(lcx, lcy, lArcR + 5, a);
            return (
              <line key={pct} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={pct === 100 ? '#f43f5e' : '#64748b'} strokeWidth={pct % 50 === 0 ? 2 : 1.2} />
            );
          })}
          {tempC !== null && (
            <circle cx={tempMarker.x} cy={tempMarker.y} r={4} fill="#f8fafc" stroke={tempColor} strokeWidth="1.8" />
          )}
          <text x={144} y={102} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#f87171">H</text>
          <text x={144} y={202} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#7dd3fc">C</text>

          <text data-testid="cluster-battery" x={lcx} y={132} textAnchor="middle" fontSize="16" fontWeight="900" fontFamily="ui-monospace, monospace" fill={batteryPct !== null && battSafe < 10 ? '#fda4af' : '#f8fafc'}>
            {battText}
          </text>
          <text data-testid="cluster-voltage" x={lcx} y={148} textAnchor="middle" fontSize="12" fontWeight="600" fontFamily="ui-monospace, monospace" fill="#94a3b8">
            {voltageText}
          </text>
          <line x1={78} y1={157} x2={138} y2={157} stroke="#334155" strokeWidth="1" />
          <text data-testid="cluster-temp" x={lcx} y={175} textAnchor="middle" fontSize="13" fontWeight="800" fontFamily="ui-monospace, monospace" fill={tempColor}>
            {tempText}
          </text>
        </g>

        {/* Right wing pod: steering angle arc and rotating sport steering wheel */}
        <g data-testid="cluster-pod-right">
          <circle cx={rcx} cy={rcy} r={74} fill="url(#bezel-ring)" />
          <circle cx={rcx} cy={rcy} r={68} fill="url(#dial-glass)" stroke="#0f172a" strokeWidth="2" />
          <path d={describeArc(rcx, rcy, rArcR, 210, 330, 1)} fill="none" stroke="#1e293b" strokeWidth="7" strokeLinecap="round" />
          {steerArcPath && (
            <path d={steerArcPath} fill="none" stroke={steerColor} strokeWidth="7" strokeLinecap="round" />
          )}
          {[-100, -50, 0, 50, 100].map((pct) => {
            const a = 270 + (pct / 100) * 60;
            const p1 = polarToCartesian(rcx, rcy, rArcR - 6, a);
            const p2 = polarToCartesian(rcx, rcy, rArcR + 5, a);
            return (
              <line key={pct} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={pct === 0 ? '#34d399' : '#64748b'} strokeWidth={pct === 0 ? 2.6 : 1.4} />
            );
          })}
          <text x={383} y={106} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#94a3b8">L</text>
          <text x={rcx} y={88} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill={steerCentered ? '#34d399' : '#94a3b8'}>0°</text>
          <text x={481} y={106} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#94a3b8">R</text>

          <g
            data-testid="cluster-steering-wheel"
            transform={`translate(${rcx} 146) rotate(${(steerPct * 0.9).toFixed(1)})`}
          >
            <circle cx={0} cy={0} r={30} fill="none" stroke="#475569" strokeWidth="7" />
            <circle cx={0} cy={0} r={30} fill="none" stroke="#0f172a" strokeWidth="4" />
            <line x1={0} y1={-33} x2={0} y2={-27} stroke={steerColor} strokeWidth="4.5" strokeLinecap="round" />
            <line x1={-28} y1={2} x2={-9} y2={2} stroke="#94a3b8" strokeWidth="5" strokeLinecap="round" />
            <line x1={9} y1={2} x2={28} y2={2} stroke="#94a3b8" strokeWidth="5" strokeLinecap="round" />
            <line x1={0} y1={9} x2={0} y2={28} stroke="#94a3b8" strokeWidth="5" strokeLinecap="round" />
            <circle cx={0} cy={0} r={10} fill="#1e293b" stroke="#94a3b8" strokeWidth="1.8" />
            <circle cx={0} cy={0} r={3.5} fill={steerColor} />
          </g>

          <text data-testid="cluster-steer" x={rcx} y={204} textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="ui-monospace, monospace" fill={steerColor}>
            {steerReadout}
          </text>
        </g>

        {/* Center primary pod: 240° radial speedometer with blue target highlight & red current hand */}
        <g data-testid="cluster-pod-center">
          <circle cx={ccx} cy={ccy} r={94} fill="#020617" opacity="0.7" />
          <circle cx={ccx} cy={ccy} r={92} fill="url(#bezel-ring)" />
          <circle cx={ccx} cy={ccy} r={85} fill="url(#dial-glass)" stroke="#0f172a" strokeWidth="2" />
          <circle cx={ccx} cy={ccy} r={81} fill="none" stroke="#1e293b" strokeWidth="1" />

          <path d={describeArc(ccx, ccy, cArcR, 150, 390, 1)} fill="none" stroke="#1e293b" strokeWidth="8" strokeLinecap="round" />
          {targetArcPath && (
            <path
              data-testid="cluster-target-highlight"
              d={targetArcPath}
              fill="none"
              stroke="url(#target-arc-grad)"
              strokeWidth="9"
              strokeLinecap="round"
              style={{ filter: 'drop-shadow(0 0 6px rgba(56, 189, 248, 0.7))' }}
            />
          )}
          {Array.from({ length: 17 }, (_, i) => {
            const ang = 150 + (i / 16) * 240;
            const isMaj = i % 4 === 0;
            const p1 = polarToCartesian(ccx, ccy, isMaj ? 67 : 71, ang);
            const p2 = polarToCartesian(ccx, ccy, 80, ang);
            const inTarget = ang <= targetDeg + 0.5 && targetActive;
            return (
              <line
                key={i}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={inTarget ? '#7dd3fc' : isMaj ? '#cbd5e1' : '#475569'}
                strokeWidth={isMaj ? 2.4 : 1.3}
                strokeLinecap="round"
              />
            );
          })}
          {scaleMarks.map((s) => (
            <text key={s.label} x={s.x} y={s.y} textAnchor="middle" fontSize="12" fontWeight="700" fontFamily="ui-monospace, monospace" fill="#94a3b8">
              {s.label}
            </text>
          ))}

          {/* Blue-ish target speed rim marker */}
          {targetActive && (
            <g
              data-testid="cluster-target-marker"
              transform={`translate(${ccx} ${ccy}) rotate(${targetDeg.toFixed(1)})`}
              style={{ transition: 'transform 90ms linear' }}
            >
              <polygon points="62,-4.5 82,0 62,4.5" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1" />
            </g>
          )}

          {/* Red current speed hand aligning with target highlight once wheel speed reaches target */}
          <g
            data-testid="cluster-speed-needle"
            transform={`translate(${ccx} ${ccy}) rotate(${needleDeg.toFixed(1)})`}
            style={{ transition: 'transform 90ms linear' }}
          >
            <polygon points="-14,-3 72,-1.3 78,0 72,1.3 -14,3" fill="#ef4444" opacity="0.96" />
            <circle cx={0} cy={0} r={8} fill="#1e293b" stroke="#94a3b8" strokeWidth="2" />
            <circle cx={0} cy={0} r={3.2} fill="#ef4444" />
          </g>

          <rect x={226} y={100} width={88} height={36} rx={7} fill="rgba(2,6,23,0.88)" stroke="#334155" strokeWidth="1" />
          <text data-testid="cluster-speed-mps" x={ccx} y={117} textAnchor="middle" fontSize="16" fontWeight="900" fontFamily="ui-monospace, monospace" fill="#f8fafc">
            {speedSignStr}
            {speedMps.toFixed(2)}
          </text>
          <text data-testid="cluster-speed-pct" x={ccx} y={131} textAnchor="middle" fontSize="12" fontWeight="600" fontFamily="ui-monospace, monospace" fill="#94a3b8">
            {speedPctText}
          </text>

          <rect x={242} y={176} width={56} height={38} rx={8} fill="url(#gear-win-grad)" stroke={gearBorder} strokeWidth="2" />
          <text data-testid="cluster-gear" x={ccx} y={203} textAnchor="middle" fontSize="24" fontWeight="900" fontFamily="ui-monospace, monospace" fill={gearColor}>
            {gearLabel}
          </text>
        </g>

        <path d="M 80 56 Q 270 30 460 56" fill="none" stroke="#ffffff" strokeWidth="2" opacity="0.06" strokeLinecap="round" />
      </svg>
    </div>
  );
}
