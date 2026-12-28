import { BATTERY_COLOR_BANDS, getBatteryBarColor } from '../core/battery-curves.ts';
import { TILT_DEADZONE_DEG, TILT_MAX_DEG } from '../core/constants.ts';
import type { HubLedColor, StallDirection } from '../core/contracts.ts';
import type { DriveGear } from '../core/motion-gesture.ts';

export interface InstrumentClusterProps {
  connected: boolean;
  ledColor: HubLedColor;
  batteryPct: number | null;
  tempDeciC: number | null;
  speedMps: number;
  targetSpeedMps?: number;
  maxSpeedMps: number;
  activeGear: DriveGear | null;
  steerPct: number;
  tiltDeg?: number;
  tiltDisabled?: boolean;
  isCentered?: boolean;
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

const TILT_SCALE_MAX_DEG = 40;
const TILT_ARC_DEG_PER_TILT_DEG = 1.5;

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
 * Pure read-only 3-section cockpit instrument cluster inside a flat binnacle hood:
 * - Left pod: E–F 5-band red-to-green battery gauge and C–H temperature gauge (no pack voltage).
 * - Center widget: semi-transparent HUD with an enlarged GT/Formula racing yoke synced to live
 *   vehicle steering (or commanded steering during autonomous maneuvers) and a raw phone-tilt
 *   needle across colored straight (-12°..+12°), turn-ramp, and max-lock (±32°) zones that dims
 *   to TILT OFF while tiltDisabled is true.
 * - Right pod: clean 240° radial speedometer (blue target highlight + red measured hand)
 *   and gear window with no numeric speed or percentage overlays.
 */
export function InstrumentCluster({
  connected,
  ledColor,
  batteryPct,
  tempDeciC,
  speedMps,
  targetSpeedMps = 0,
  maxSpeedMps,
  activeGear,
  steerPct,
  tiltDeg = 0,
  tiltDisabled = false,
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
  const speedSignStr = speedMps > 0.005 ? '+' : '';

  const battSafe = batteryPct !== null ? clamp(Math.round(batteryPct), 0, 100) : 0;
  const battText = batteryPct !== null ? `${battSafe}%` : '--';
  const battColor = getBatteryBarColor(battSafe);
  const tempC = tempDeciC !== null ? tempDeciC / 10 : null;
  const tempText = tempC !== null ? `${tempC.toFixed(1)}°C` : '--';
  const tempRatio = tempC !== null ? clamp((tempC - 15) / 50, 0, 1) : 0;

  const clampedSteerPct = clamp(steerPct, -100, 100);
  const vehicleSteerCentered = clampedSteerPct === 0;
  const steerColor = vehicleSteerCentered ? '#34d399' : '#38bdf8';
  const steerReadout = vehicleSteerCentered
    ? '0° CTR'
    : clampedSteerPct < 0
      ? `L ${Math.abs(clampedSteerPct)}%`
      : `R ${clampedSteerPct}%`;

  const clampedTiltDeg = clamp(tiltDeg, -TILT_SCALE_MAX_DEG, TILT_SCALE_MAX_DEG);
  const absTilt = Math.abs(tiltDeg);
  const inStraightZone =
    isCentered !== undefined ? isCentered && absTilt <= TILT_DEADZONE_DEG : absTilt <= TILT_DEADZONE_DEG;
  const inMaxZone = absTilt >= TILT_MAX_DEG;
  const tiltColor = tiltDisabled
    ? '#64748b'
    : inStraightZone
      ? '#34d399'
      : inMaxZone
        ? '#fb7185'
        : '#38bdf8';
  const tiltReadout = `${tiltDeg > 0.05 ? '+' : ''}${tiltDeg.toFixed(1)}°`;
  const tiltRotDeg = tiltDisabled ? 0 : clampedTiltDeg * TILT_ARC_DEG_PER_TILT_DEG;
  const wheelRotDeg = clampedSteerPct * 0.9;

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

  // Left pod: E–F 5-band color-coded battery & C–H temperature (no voltage)
  const lcx = 82;
  const lcy = 148;
  const lArcR = 50;
  const battEndDeg = 140 + (battSafe / 100) * 80;
  const battMarker = polarToCartesian(lcx, lcy, lArcR, battEndDeg);

  const tempEndDeg = 40 - tempRatio * 80;
  const tempColor =
    tempC !== null && tempC >= 52 ? '#f43f5e' : tempC !== null && tempC >= 40 ? '#fbbf24' : '#38bdf8';
  const tempMarker = polarToCartesian(lcx, lcy, lArcR, tempEndDeg);

  // Center widget: enlarged semi-transparent GT/Formula racing yoke + colored tilt zones
  const scx = 270;
  const scy = 149;
  const tiltArcR = 88;
  const tiltDegToArcAngle = (deg: number) => 270 + deg * TILT_ARC_DEG_PER_TILT_DEG;
  const leftMaxStart = tiltDegToArcAngle(-TILT_SCALE_MAX_DEG); // 210°
  const leftMaxEnd = tiltDegToArcAngle(-TILT_MAX_DEG); // 222°
  const deadLeft = tiltDegToArcAngle(-TILT_DEADZONE_DEG); // 252°
  const deadRight = tiltDegToArcAngle(TILT_DEADZONE_DEG); // 288°
  const rightMaxStart = tiltDegToArcAngle(TILT_MAX_DEG); // 318°
  const rightMaxEnd = tiltDegToArcAngle(TILT_SCALE_MAX_DEG); // 330°

  // Right pod: 240° radial speedometer (no numeric speed or % overlay)
  const rcx = 458;
  const rcy = 148;
  const rArcR = 52;
  const targetDeg = 150 + targetRatio * 240;
  const needleDeg = 150 + speedRatio * 240;
  const targetArcPath =
    targetRatio > 0.005 ? describeArc(rcx, rcy, rArcR, 150, targetDeg, 1) : '';
  const targetActive = targetRatio > 0.005;

  const tiltBoundaryTicks = [
    { deg: -TILT_MAX_DEG, label: 'MAX' },
    { deg: -TILT_DEADZONE_DEG, label: `${TILT_DEADZONE_DEG}°` },
    { deg: 0, label: '0°' },
    { deg: TILT_DEADZONE_DEG, label: `${TILT_DEADZONE_DEG}°` },
    { deg: TILT_MAX_DEG, label: 'MAX' },
  ] as const;

  return (
    <div
      data-testid="instrument-cluster"
      style={{
        backgroundColor: 'var(--theme-surface, #071c26)',
        borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
      }}
      className="pointer-events-none flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl border select-none"
    >
      <svg
        viewBox="0 0 540 246"
        className="h-full w-full"
        role="img"
        aria-label={`Instrument cluster: Gear ${gearLabel}, speed ${speedSignStr}${speedMps.toFixed(2)} m/s, battery ${battText}, temperature ${tempText}, vehicle steering ${steerReadout}, phone tilt ${tiltDisabled ? 'off' : tiltReadout}`}
      >
        <defs>
          <linearGradient id="target-arc-grad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#0ea5e9" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
        </defs>

        {/* Subtle flat binnacle frame */}
        <path
          d="M 10 234 L 24 44 Q 30 14 68 11 L 270 5 L 472 11 Q 510 14 516 44 L 530 234 Q 530 241 520 241 L 20 241 Q 10 241 10 234 Z"
          fill="var(--theme-bg, #031017)"
          fillOpacity="0.72"
          stroke="var(--theme-border-subtle, rgba(34, 211, 238, 0.26))"
          strokeWidth="1.5"
        />
        <path
          d="M 86 13 Q 270 6 454 13"
          fill="none"
          stroke={ledHex}
          strokeWidth="2.5"
          opacity={connected ? 0.72 : 0.16}
          strokeLinecap="round"
        />

        {/* Top 5 fixed warning telltale lamps */}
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
                fill={lamp.active ? 'rgba(15,23,42,0.92)' : 'rgba(15,23,42,0.45)'}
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

        {/* Left pod: E–F 5-band color-coded battery and C–H temperature (no voltage) */}
        <g data-testid="cluster-pod-left">
          <circle
            cx={lcx}
            cy={lcy}
            r={64}
            fill="var(--theme-track, #05151e)"
            stroke="var(--theme-border-subtle, rgba(34, 211, 238, 0.26))"
            strokeWidth="2"
          />
          {BATTERY_COLOR_BANDS.map((band) => (
            <path
              key={band.startPct}
              d={describeArc(
                lcx,
                lcy,
                lArcR,
                140 + (band.startPct / 100) * 80,
                140 + (band.endPct / 100) * 80,
                1,
              )}
              fill="none"
              stroke={band.color}
              strokeWidth="7"
              opacity="0.22"
            />
          ))}
          {battSafe > 0 && (
            <path
              data-testid="cluster-battery-bar"
              d={describeArc(lcx, lcy, lArcR, 140, battEndDeg, 1)}
              fill="none"
              stroke={battColor}
              strokeWidth="7"
              strokeLinecap="round"
            />
          )}
          {[0, 25, 50, 75, 100].map((pct) => {
            const a = 140 + (pct / 100) * 80;
            const p1 = polarToCartesian(lcx, lcy, lArcR - 6, a);
            const p2 = polarToCartesian(lcx, lcy, lArcR + 5, a);
            return (
              <line key={pct} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={pct === 0 ? '#ef4444' : '#64748b'} strokeWidth={pct % 50 === 0 ? 2 : 1.2} />
            );
          })}
          {batteryPct !== null && (
            <circle cx={battMarker.x} cy={battMarker.y} r={4} fill="#f8fafc" stroke={battColor} strokeWidth="1.8" />
          )}
          <text x={51} y={108} textAnchor="middle" fontSize="11" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#cbd5e1">F</text>
          <text x={51} y={194} textAnchor="middle" fontSize="11" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#f87171">E</text>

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
          <text x={113} y={108} textAnchor="middle" fontSize="11" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#f87171">H</text>
          <text x={113} y={194} textAnchor="middle" fontSize="11" fontWeight="800" fontFamily="ui-monospace, monospace" fill="#7dd3fc">C</text>

          <text data-testid="cluster-battery" x={lcx} y={140} textAnchor="middle" fontSize="17" fontWeight="900" fontFamily="ui-monospace, monospace" fill={batteryPct !== null && battSafe < 10 ? '#fda4af' : '#f8fafc'}>
            {battText}
          </text>
          <line x1={55} y1={150} x2={109} y2={150} stroke="#334155" strokeWidth="1" />
          <text data-testid="cluster-temp" x={lcx} y={171} textAnchor="middle" fontSize="13" fontWeight="800" fontFamily="ui-monospace, monospace" fill={tempColor}>
            {tempText}
          </text>
        </g>

        {/* Center semi-transparent steering widget: colored tilt zones + raw tilt needle + enlarged racing yoke */}
        <g data-testid="cluster-pod-center">
          <rect
            data-testid="cluster-steering-backdrop"
            x={158}
            y={44}
            width={224}
            height={188}
            rx={22}
            fill="rgba(15, 23, 42, 0.32)"
            stroke="var(--theme-border-subtle, rgba(148, 163, 184, 0.28))"
            strokeWidth="1.5"
          />

          <g
            data-testid="cluster-tilt-indicator"
            data-disabled={tiltDisabled ? 'true' : 'false'}
            opacity={tiltDisabled ? 0.28 : 1}
          >
            {/* 5 colored tilt zones: left max, left ramp, center straight (-12°..+12°), right ramp, right max */}
            <path
              data-testid="tilt-zone-left-max"
              d={describeArc(scx, scy, tiltArcR, leftMaxStart, leftMaxEnd, 1)}
              fill="none"
              stroke="#f43f5e"
              strokeWidth="10"
              opacity="0.58"
            />
            <path
              data-testid="tilt-zone-left"
              d={describeArc(scx, scy, tiltArcR, leftMaxEnd, deadLeft, 1)}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="10"
              opacity="0.44"
            />
            <path
              data-testid="tilt-zone-center"
              d={describeArc(scx, scy, tiltArcR, deadLeft, deadRight, 1)}
              fill="none"
              stroke="#34d399"
              strokeWidth="10"
              opacity="0.58"
            />
            <path
              data-testid="tilt-zone-right"
              d={describeArc(scx, scy, tiltArcR, deadRight, rightMaxStart, 1)}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="10"
              opacity="0.44"
            />
            <path
              data-testid="tilt-zone-right-max"
              d={describeArc(scx, scy, tiltArcR, rightMaxStart, rightMaxEnd, 1)}
              fill="none"
              stroke="#f43f5e"
              strokeWidth="10"
              opacity="0.58"
            />

            {/* Zone threshold ticks & labels */}
            {tiltBoundaryTicks.map((tick) => {
              const a = tiltDegToArcAngle(tick.deg);
              const p1 = polarToCartesian(scx, scy, tiltArcR - 7, a);
              const p2 = polarToCartesian(scx, scy, tiltArcR + 7, a);
              const lblPt = polarToCartesian(scx, scy, tiltArcR + 16, a);
              return (
                <g key={tick.deg}>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={tick.deg === 0 ? '#6ee7b7' : Math.abs(tick.deg) === TILT_MAX_DEG ? '#fda4af' : '#cbd5e1'}
                    strokeWidth={tick.deg === 0 ? 2.2 : 1.4}
                  />
                  <text
                    x={lblPt.x.toFixed(1)}
                    y={(lblPt.y + 3).toFixed(1)}
                    textAnchor="middle"
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="ui-monospace, monospace"
                    fill="#cbd5e1"
                    opacity="0.82"
                  >
                    {tick.label}
                  </text>
                </g>
              );
            })}

            {/* Raw phone tilt needle pointing across colored tilt zones */}
            <g
              data-testid="cluster-tilt-needle"
              transform={`translate(${scx} ${scy}) rotate(${tiltRotDeg.toFixed(1)})`}
              style={{ transition: 'transform 60ms linear' }}
            >
              <line
                x1={0}
                y1={-73}
                x2={0}
                y2={-96}
                stroke={tiltColor}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <polygon points="-5,-100 5,-100 0,-92" fill={tiltColor} stroke="#f8fafc" strokeWidth="0.9" />
            </g>
          </g>

          {/* Enlarged semi-transparent GT / Formula racing yoke (124x74) synced to live vehicle steering */}
          <g
            data-testid="cluster-steering-wheel"
            data-yoke-width="124"
            transform={`translate(${scx} 150) rotate(${wheelRotDeg.toFixed(1)})`}
            style={{ transition: 'transform 80ms linear' }}
          >
            {/* Outer contoured butterfly yoke body (open top/bottom cutouts, non-round) */}
            <path
              d="M -60 -19 C -60 -35 -41 -38 -30 -30 L -19 -22 Q 0 -30 19 -22 L 30 -30 C 41 -38 60 -35 60 -19 L 62 14 C 62 34 44 40 30 31 L 18 23 Q 0 16 -18 23 L -30 31 C -44 40 -62 34 -62 14 Z"
              fill="rgba(15, 23, 42, 0.56)"
              stroke="rgba(226, 232, 240, 0.78)"
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            {/* Sculpted inner grip cutouts */}
            <path
              d="M -45 -16 L -27 -8 Q -24 0 -27 10 L -46 19 C -53 19 -54 11 -54 1 C -54 -8 -52 -16 -45 -16 Z"
              fill="rgba(2, 6, 23, 0.5)"
              stroke="rgba(148, 163, 184, 0.48)"
              strokeWidth="1.4"
            />
            <path
              d="M 45 -16 L 27 -8 Q 24 0 27 10 L 46 19 C 53 19 54 11 54 1 C 54 -8 52 -16 45 -16 Z"
              fill="rgba(2, 6, 23, 0.5)"
              stroke="rgba(148, 163, 184, 0.48)"
              strokeWidth="1.4"
            />
            {/* Flat racing top alignment bridge & stripe */}
            <rect x={-22} y={-27} width={44} height={9.5} rx={4} fill="rgba(30, 41, 59, 0.8)" stroke="rgba(148, 163, 184, 0.58)" strokeWidth="1.2" />
            <rect x={-4} y={-28.5} width={8} height={12} rx={2} fill={steerColor} />
            {/* Center racing telemetry hub cap */}
            <rect x={-16} y={-10} width={32} height={20} rx={5} fill="rgba(2, 6, 23, 0.74)" stroke={steerColor} strokeWidth="1.8" />
            <circle cx={0} cy={0} r={4.2} fill={ledHex} opacity="0.92" />
            {/* Side grip accent stitches */}
            <line x1={-58} y1={-8} x2={-58} y2={11} stroke={steerColor} strokeWidth="3" strokeLinecap="round" opacity="0.75" />
            <line x1={58} y1={-8} x2={58} y2={11} stroke={steerColor} strokeWidth="3" strokeLinecap="round" opacity="0.75" />
          </g>

          {/* Bottom-corner tilt & vehicle steering readouts clear of ±90° yoke rotation */}
          <text
            data-testid="cluster-tilt-deg"
            x={208}
            y={222}
            textAnchor="middle"
            fontSize="10"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
            fill={tiltColor}
          >
            {tiltDisabled ? 'TILT OFF' : `TILT ${tiltReadout}`}
          </text>
          <text
            data-testid="cluster-steer"
            x={332}
            y={222}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="800"
            fontFamily="ui-monospace, monospace"
            fill={steerColor}
          >
            {steerReadout}
          </text>
        </g>

        {/* Right pod: clean 240° radial speedometer (blue target highlight + red measured hand, no speed/% overlay) */}
        <g data-testid="cluster-pod-right">
          <circle
            cx={rcx}
            cy={rcy}
            r={64}
            fill="var(--theme-track, #05151e)"
            stroke="var(--theme-border-subtle, rgba(34, 211, 238, 0.26))"
            strokeWidth="2"
          />

          <path d={describeArc(rcx, rcy, rArcR, 150, 390, 1)} fill="none" stroke="#1e293b" strokeWidth="7" strokeLinecap="round" />
          {targetArcPath && (
            <path
              data-testid="cluster-target-highlight"
              d={targetArcPath}
              fill="none"
              stroke="url(#target-arc-grad)"
              strokeWidth="8"
              strokeLinecap="round"
              style={{ filter: 'drop-shadow(0 0 5px rgba(56, 189, 248, 0.7))' }}
            />
          )}
          {Array.from({ length: 17 }, (_, i) => {
            const ang = 150 + (i / 16) * 240;
            const isMaj = i % 4 === 0;
            const p1 = polarToCartesian(rcx, rcy, isMaj ? 44 : 48, ang);
            const p2 = polarToCartesian(rcx, rcy, 56, ang);
            const inTarget = ang <= targetDeg + 0.5 && targetActive;
            return (
              <line
                key={i}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={inTarget ? '#7dd3fc' : isMaj ? '#cbd5e1' : '#475569'}
                strokeWidth={isMaj ? 2.2 : 1.2}
                strokeLinecap="round"
              />
            );
          })}

          {/* Blue-ish target speed rim marker */}
          {targetActive && (
            <g
              data-testid="cluster-target-marker"
              transform={`translate(${rcx} ${rcy}) rotate(${targetDeg.toFixed(1)})`}
              style={{ transition: 'transform 90ms linear' }}
            >
              <polygon points="40,-4 58,0 40,4" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="0.9" />
            </g>
          )}

          {/* Red current speed hand aligning with target highlight once wheel speed reaches target */}
          <g
            data-testid="cluster-speed-needle"
            transform={`translate(${rcx} ${rcy}) rotate(${needleDeg.toFixed(1)})`}
            style={{ transition: 'transform 90ms linear' }}
          >
            <polygon points="-10,-2.6 48,-1.1 54,0 48,1.1 -10,2.6" fill="#ef4444" opacity="0.96" />
            <circle cx={0} cy={0} r={6.5} fill="#1e293b" stroke="#94a3b8" strokeWidth="1.6" />
            <circle cx={0} cy={0} r={2.6} fill="#ef4444" />
          </g>

          <rect
            x={434}
            y={170}
            width={48}
            height={34}
            rx={7}
            fill="var(--theme-surface-elevated, #0c2836)"
            stroke={gearBorder}
            strokeWidth="2"
          />
          <text
            data-testid="cluster-gear"
            x={rcx}
            y={195}
            textAnchor="middle"
            fontSize="21"
            fontWeight="900"
            fontFamily="ui-monospace, monospace"
            fill={gearColor}
          >
            {gearLabel}
          </text>
        </g>
      </svg>
    </div>
  );
}
