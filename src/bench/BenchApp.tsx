import { useEffect, useState } from 'react';
import { DistanceCalRuler } from '../components/DistanceCalRuler.tsx';
import { DISTANCE_CAL_TARGET_METERS, STATUS_TOAST_MS } from '../core/constants.ts';
import {
  BATTERY_TYPES,
  HUB_LED_COLORS,
  type BatteryType,
  type HubLedColor,
  type UTurnDirection,
  type UTurnResult,
} from '../core/contracts.ts';
import { installMobileLifecycleGuards } from '../lifecycle/mobile-guards.ts';
import type { VehicleSession } from '../session/vehicle-session.ts';
import { BatteryCurvePreview } from './BatteryCurvePreview.tsx';
import { ToastStack, type ToastItem } from './ToastStack.tsx';

export interface BenchAppProps {
  session: VehicleSession;
  manageLifecycleGuards?: boolean;
}

const LED_COLOR_META = {
  pink: { label: 'Pink', swatchClass: 'bg-pink-400' },
  purple: { label: 'Purple', swatchClass: 'bg-purple-500' },
  blue: { label: 'Blue', swatchClass: 'bg-blue-500' },
  'light-blue': { label: 'Light Blue', swatchClass: 'bg-sky-300' },
  cyan: { label: 'Cyan', swatchClass: 'bg-cyan-400' },
  green: { label: 'Green', swatchClass: 'bg-green-500' },
  yellow: { label: 'Yellow', swatchClass: 'bg-yellow-400' },
  orange: { label: 'Orange', swatchClass: 'bg-orange-500' },
  red: { label: 'Red', swatchClass: 'bg-red-500' },
  white: { label: 'White', swatchClass: 'bg-white' },
} as const satisfies Record<HubLedColor, { label: string; swatchClass: string }>;

const BATTERY_TYPE_LABELS = {
  alkaline: 'Alkaline (6×AA)',
  nimh: 'NiMH (6×AA)',
} as const satisfies Record<BatteryType, string>;

const SPEED_PRESETS = [
  { label: '-50%', ratio: -0.5 },
  { label: '0', ratio: 0 },
  { label: '+30%', ratio: 0.3 },
  { label: '+60%', ratio: 0.6 },
  { label: '+100%', ratio: 1.0 },
] as const;

const STEER_PRESETS = [
  { label: '-100%', norm: -1.0 },
  { label: '-50%', norm: -0.5 },
  { label: '0%', norm: 0 },
  { label: '+50%', norm: 0.5 },
  { label: '+100%', norm: 1.0 },
] as const;

const UTURN_BUTTONS = [
  { label: 'U-Turn Left', direction: 'left' },
  { label: 'U-Turn Right', direction: 'right' },
] as const;

function formatUTurnResult(result: UTurnResult): string {
  const legs = `${result.legsUsed} leg${result.legsUsed === 1 ? '' : 's'}`;
  const outcome = result.completed ? 'completed' : 'stopped';
  return `U-Turn ${result.direction}: ${outcome} (${result.reason}) · ${legs} · ${result.turnedDeg.toFixed(1)}° · ${(result.durationMs / 1000).toFixed(1)} s`;
}

/** Minimal functional hardware bench test UI wired exclusively to VehicleSession. */
export function BenchApp({ session, manageLifecycleGuards = true }: BenchAppProps) {
  const [, setTick] = useState(0);
  const [measuredMeters, setMeasuredMeters] = useState<number>(DISTANCE_CAL_TARGET_METERS);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [tracePreview, setTracePreview] = useState<string | null>(null);
  const [previewBatteryType, setPreviewBatteryType] = useState<BatteryType>('alkaline');
  const [uTurnRunning, setUTurnRunning] = useState<UTurnDirection | null>(null);
  const [uTurnResult, setUTurnResult] = useState<UTurnResult | null>(null);

  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const unsubSession = session.subscribe(bump);
    const unsubLog = session.debugLog.subscribe(bump);
    const uninstallLifecycleGuards = manageLifecycleGuards
      ? installMobileLifecycleGuards(session)
      : undefined;
    return () => {
      uninstallLifecycleGuards?.();
      unsubSession();
      unsubLog();
    };
  }, [session, manageLifecycleGuards]);

  useEffect(() => {
    if (!statusMessage) return undefined;
    const timer = setTimeout(() => setStatusMessage(null), STATUS_TOAST_MS);
    return () => clearTimeout(timer);
  }, [statusMessage]);

  const runAction = async (label: string, fn: () => Promise<unknown>) => {
    setStatusMessage(null);
    try {
      await fn();
    } catch (error) {
      setStatusMessage(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const state = session.getState();
  const caps = session.getCapabilities();
  const profile = session.hub.getProfile();
  const battery = session.hub.getBatteryPct();
  const hubBattery = session.hub.getHubBatteryPct();
  const voltageMv = session.hub.getVoltageMv();
  const selectedBatteryType = profile?.batteryType ?? previewBatteryType;
  const tempDeciC = session.hub.getTemperatureDeciC();
  const headingDeg = session.hub.getHeadingDeg();
  const driveTel = session.drive.getDriveTelemetry();
  const steerTel = session.drive.getSteerTelemetry();
  const speedMps = session.drive.getCurrentSpeedMps();
  const maxSpeedMps = session.drive.getMaxSpeedMps();
  const lastSteerCal = session.calibration.getLastSteeringCalibrationResult();
  const headingHoldEnabled = session.drive.isHeadingHoldEnabled();
  const headingHoldStatus = session.drive.getHeadingHoldStatus();
  const theoreticalMeters = session.calibration.getDistanceTheoreticalMeters();
  const logEnabled = session.debugLog.isEnabled();
  const logEntries = session.debugLog.getEntries();

  useEffect(() => {
    setMeasuredMeters(
      profile
        ? Number((profile.calibration.kCal * theoreticalMeters).toFixed(2))
        : DISTANCE_CAL_TARGET_METERS,
    );
  }, [profile?.hubId, profile?.calibration.kCal, theoreticalMeters]);

  const handleSelectBatteryType = (batteryType: BatteryType) => {
    if (!profile) {
      setPreviewBatteryType(batteryType);
      return;
    }
    void runAction('Battery Type', () =>
      session.hub.updateParameters(profile.hubId, { batteryType }),
    );
  };

  const handleCopyTrace = async () => {
    const json = session.debugLog.exportTraceJson();
    setTracePreview(json);
    try {
      await navigator.clipboard?.writeText(json);
      setStatusMessage('Copied JSON trace to clipboard.');
    } catch {
      setStatusMessage('Trace exported below (clipboard unavailable).');
    }
  };

  const handleUTurn = (direction: UTurnDirection) => {
    setUTurnResult(null);
    setUTurnRunning(direction);
    void runAction(`U-Turn ${direction}`, async () => {
      try {
        setUTurnResult(await session.drive.runUTurn(direction));
      } finally {
        setUTurnRunning(null);
      }
    });
  };

  const uTurnStatus =
    uTurnRunning !== null && session.drive.isManeuverActive()
      ? `U-Turn: running ${uTurnRunning}…`
      : uTurnResult
        ? formatUTurnResult(uTurnResult)
        : 'U-Turn: --';

  const calWarning = session.calibration.getWarning();
  const toasts: ToastItem[] = [];
  if (calWarning) {
    toasts.push({
      id: 'distance-cal-warning',
      tone: 'warning',
      role: 'alert',
      testId: 'distance-cal-warning-toast',
      message: calWarning,
      action: {
        label: 'Dismiss',
        onClick: () => session.calibration.clearWarning(),
      },
    });
  }
  if (session.drive.isBlocked()) {
    toasts.push({
      id: 'drive-blocked',
      tone: 'warning',
      role: 'alert',
      testId: 'drive-blocked-banner',
      message: 'Blocked: drive stalled',
    });
  }
  if (session.hub.hasUnexpectedDisconnect()) {
    toasts.push({
      id: 'unexpected-disconnect',
      tone: 'warning',
      role: 'alert',
      testId: 'unexpected-disconnect-toast',
      message: 'Unexpected BLE disconnect detected — motors stopped.',
      action: { label: 'Dismiss', onClick: () => session.hub.clearUnexpectedDisconnect() },
    });
  }
  if (session.drive.isLowBatteryCutoff()) {
    toasts.push({
      id: 'low-battery',
      tone: 'danger',
      role: 'alert',
      testId: 'low-battery-toast',
      message: 'Low battery cutoff active — driving and calibration locked.',
    });
  }
  if (statusMessage) {
    toasts.push({
      id: 'status',
      tone: 'info',
      role: 'status',
      testId: 'status-toast',
      message: statusMessage,
      onDismiss: () => setStatusMessage(null),
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 pb-40 font-sans text-slate-100">
      <ToastStack toasts={toasts} />
      <header
        style={{ borderColor: 'var(--theme-accent-border, rgb(51 65 85))' }}
        className="rounded-lg border bg-slate-800 p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-bold">Ctrl++ Hardware Bench</h1>
          <span data-testid="driver-state" className="rounded bg-slate-700 px-2 py-1 text-xs font-mono">
            {state}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-300 sm:grid-cols-3">
          <div>Hub: {profile?.name ?? 'Disconnected'}</div>
          <div>
            Battery: {battery !== null ? `${battery}%` : '--'} (
            {voltageMv !== null ? `${(voltageMv / 1000).toFixed(2)}V` : '--'} · hub{' '}
            {hubBattery !== null ? `${hubBattery}%` : '--'})
          </div>
          <div>Temp: {tempDeciC !== null ? `${(tempDeciC / 10).toFixed(1)}°C` : '--'}</div>
          <div>Heading: {headingDeg !== null ? `${headingDeg.toFixed(1)}°` : '--'}</div>
          <div>Steering Ready: {session.drive.isSteeringReady() ? 'YES' : 'NO'}</div>
          <div>Speed: {speedMps.toFixed(2)} m/s</div>
          <div>
            Enc: D {driveTel ? `${driveTel.angleDeg}°` : '--'} / S{' '}
            {steerTel ? `${steerTel.angleDeg}°` : '--'}
          </div>
          <div>kCal: {profile ? profile.calibration.kCal.toFixed(3) : '--'}</div>
        </div>
      </header>

      <section
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="space-y-2 rounded-lg border p-3"
      >
        <h2 className="text-sm font-semibold">1. Hub</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!caps.canConnect}
            onClick={() => void runAction('Connect', () => session.hub.connect())}
            style={{
              backgroundColor: 'var(--theme-accent, #2563eb)',
              color: 'var(--theme-on-accent, #ffffff)',
            }}
            className="rounded px-3 py-1.5 text-sm font-semibold transition hover:brightness-110 disabled:opacity-40"
          >
            Connect
          </button>
          <button
            type="button"
            disabled={!caps.canDisconnect}
            onClick={() => void runAction('Disconnect', () => session.hub.disconnect())}
            className="rounded bg-slate-600 px-3 py-1.5 text-sm font-medium disabled:opacity-40"
          >
            Disconnect
          </button>
        </div>
      </section>

      <section
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="space-y-2 rounded-lg border p-3"
      >
        <h2 className="text-sm font-semibold">2. Hub LED</h2>
        <div className="flex flex-wrap gap-1.5">
          {HUB_LED_COLORS.map((color) => {
            const meta = LED_COLOR_META[color];
            return (
              <button
                key={color}
                type="button"
                disabled={!caps.canSetLed}
                onClick={() => void runAction(`LED ${meta.label}`, () => session.hub.setLed(color))}
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs disabled:opacity-40 ${
                  profile?.ledColor === color
                    ? 'border-sky-400 bg-sky-700 font-bold'
                    : 'border-slate-600 bg-slate-700'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-2.5 w-2.5 rounded-full border border-slate-900/50 ${meta.swatchClass}`}
                />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="space-y-2 rounded-lg border p-3"
      >
        <h2 className="text-sm font-semibold">3. Battery</h2>
        <div className="flex flex-wrap gap-1.5">
          {BATTERY_TYPES.map((batteryType) => (
            <button
              key={batteryType}
              type="button"
              aria-pressed={selectedBatteryType === batteryType}
              onClick={() => handleSelectBatteryType(batteryType)}
              className={`rounded border px-2 py-1 text-xs ${
                selectedBatteryType === batteryType
                  ? 'border-sky-400 bg-sky-700 font-bold'
                  : 'border-slate-600 bg-slate-700'
              }`}
            >
              {BATTERY_TYPE_LABELS[batteryType]}
            </button>
          ))}
        </div>
        <BatteryCurvePreview
          selected={selectedBatteryType}
          voltageMv={voltageMv}
          batteryPct={profile ? battery : null}
        />
      </section>

      <section
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="space-y-2 rounded-lg border p-3"
      >
        <h2 className="text-sm font-semibold">4. Calibration</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!caps.canCalibrate}
            onClick={() => void runAction('Steering Cal', () => session.calibration.runSteering())}
            className="rounded bg-indigo-600 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Run Steering Cal
          </button>
          <button
            type="button"
            disabled={!caps.canStartDistanceCalibration}
            onClick={() =>
              void runAction('Start Distance Cal', () => session.calibration.startDistance())
            }
            className="rounded bg-indigo-600 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Start 1m Distance Cal
          </button>
          <button
            type="button"
            disabled={!profile}
            onClick={() => void runAction('Reset Cal', () => session.calibration.reset())}
            className="rounded bg-slate-600 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Reset Cal
          </button>
        </div>
        <div
          data-testid="steering-cal-summary"
          className="truncate rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-300"
        >
          {lastSteerCal
            ? `Steering Cal: [${lastSteerCal.leftLimit}°, ${lastSteerCal.rightLimit}°] · center ${lastSteerCal.centerPos}°`
            : 'Steering Cal: --'}
        </div>
        <div className="space-y-2">
          <DistanceCalRuler
            valueMeters={measuredMeters}
            theoreticalMeters={theoreticalMeters}
            disabled={!caps.canSaveDistanceCalibration}
            onChange={setMeasuredMeters}
          />
          <button
            type="button"
            disabled={!caps.canSaveDistanceCalibration}
            onClick={() =>
              void runAction('Save Distance Cal', () => session.calibration.saveDistance(measuredMeters))
            }
            className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Save Distance Cal
          </button>
        </div>
      </section>

      <section
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="space-y-2 rounded-lg border p-3"
      >
        <h2 className="text-sm font-semibold">5. Drive & Safety</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
            <input
              data-testid="heading-hold-toggle"
              type="checkbox"
              checked={headingHoldEnabled}
              onChange={(e) => session.drive.setHeadingHoldEnabled(e.target.checked)}
            />
            Heading Hold
          </label>
          <div
            data-testid="heading-hold-status"
            className="min-w-0 flex-1 truncate rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-300"
          >
            {headingHoldStatus
              ? `Heading Hold: ref ${headingHoldStatus.referenceHeadingDeg.toFixed(1)}° · err ${headingHoldStatus.errorDeg >= 0 ? '+' : ''}${headingHoldStatus.errorDeg.toFixed(1)}° · corr ${headingHoldStatus.correctionNorm >= 0 ? '+' : ''}${Math.round(headingHoldStatus.correctionNorm * 100)}%`
              : 'Heading Hold: --'}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SPEED_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={!caps.canDrive}
              onClick={() =>
                void runAction(`Speed ${preset.label}`, () =>
                  session.drive.setSpeed(maxSpeedMps * preset.ratio),
                )
              }
              className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium disabled:opacity-40"
            >
              Speed {preset.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STEER_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={!caps.canSteer}
              onClick={() =>
                void runAction(`Steer ${preset.label}`, () => session.drive.setSteering(preset.norm))
              }
              className="rounded bg-cyan-700 px-2.5 py-1 text-xs font-medium disabled:opacity-40"
            >
              Steer {preset.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={!caps.canBrake}
            onClick={() => void runAction('Brake Step', () => session.drive.brake('step'))}
            className="rounded bg-amber-600 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Brake Step (-20%)
          </button>
          <button
            type="button"
            disabled={!caps.canBrake}
            onClick={() => void runAction('Full Brake', () => session.drive.brake('full'))}
            className="rounded bg-amber-700 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Full Brake
          </button>
          <button
            type="button"
            disabled={!caps.canEmergencyStop}
            onClick={() => void runAction('E-STOP', () => session.drive.emergencyStop())}
            className="rounded bg-red-600 px-4 py-1.5 text-xs font-bold text-white disabled:opacity-40"
          >
            E-STOP
          </button>
          <button
            type="button"
            disabled={!caps.canResume}
            onClick={() => void runAction('Resume', () => session.drive.resetEmergencyStop())}
            className="rounded bg-green-600 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
          >
            Resume
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {UTURN_BUTTONS.map((btn) => (
            <button
              key={btn.direction}
              type="button"
              disabled={!caps.canRunUTurn}
              onClick={() => handleUTurn(btn.direction)}
              className="rounded bg-violet-600 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              {btn.label}
            </button>
          ))}
          <div
            data-testid="uturn-status"
            className="min-w-0 flex-1 truncate rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-300"
          >
            {uTurnStatus}
          </div>
        </div>
      </section>

      <section
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="space-y-2 rounded-lg border p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              data-testid="debug-log-toggle"
              type="checkbox"
              checked={logEnabled}
              onChange={(e) => session.debugLog.setEnabled(e.target.checked)}
            />
            Enable Debug Logging ({logEntries.length})
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleCopyTrace()}
              className="rounded bg-slate-600 px-2.5 py-1 text-xs"
            >
              Copy JSON Trace
            </button>
            <button
              type="button"
              onClick={() => {
                session.debugLog.clear();
                setTracePreview(null);
              }}
              className="rounded bg-slate-700 px-2.5 py-1 text-xs"
            >
              Clear
            </button>
          </div>
        </div>
        <pre
          data-testid="debug-log-view"
          className="max-h-40 overflow-auto rounded bg-slate-950 p-2 text-[11px] text-slate-300"
        >
          {logEntries.length === 0
            ? 'Debug logging is OFF or empty.'
            : logEntries
                .slice(-50)
                .map(
                  (e) =>
                    `${e.t} [${e.dir}] ${e.tag}${e.hex ? ` ${e.hex}` : ''}${e.detail ? ` (${e.detail})` : ''}`,
                )
                .join('\n')}
        </pre>
        {tracePreview && (
          <textarea
            readOnly
            aria-label="Exported JSON Trace"
            value={tracePreview}
            className="h-24 w-full rounded bg-slate-950 p-2 font-mono text-[11px] text-emerald-300"
          />
        )}
      </section>
    </div>
  );
}
