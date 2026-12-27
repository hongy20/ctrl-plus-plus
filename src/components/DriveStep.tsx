import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { HubLedColor, RecoveryManeuverKind, UTurnDirection } from '../core/contracts.ts';
import {
  DRIVE_GEAR_META,
  resolveGearForSpeedPct,
  type DriveGear,
} from '../core/motion-gesture.ts';
import { useCockpitFullscreen } from '../hooks/use-cockpit-fullscreen.ts';
import { useCockpitTilt } from '../hooks/use-cockpit-tilt.ts';
import type { VehicleSession } from '../session/vehicle-session.ts';
import { BrakePedal } from './BrakePedal.tsx';
import { CopyLogsButton } from './CopyLogsButton.tsx';
import { GearBox } from './GearBox.tsx';
import { InstrumentCluster } from './InstrumentCluster.tsx';
import { NextMoveConsole } from './NextMoveConsole.tsx';

export interface DriveStepProps {
  session: VehicleSession;
  sessionStarted: boolean;
  onSessionStartedChange: (started: boolean) => void;
  onExit?: () => void;
  navigationMenu?: ReactNode;
  onRegisterSilentExit?: (exitFn: (() => Promise<void>) | null) => void;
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

const BRAKE_FLASH_MS = 250;

/**
 * Wizard Step 3: responsive pre-session standby with Start CTA, transitioning into the
 * fullscreen landscape 3-pod cockpit with compact brake/gearbox controls, fixed-height
 * stall recovery console, and recoverable E-STOP Resume overlay.
 */
export function DriveStep({
  session,
  sessionStarted,
  onSessionStartedChange,
  onExit,
  navigationMenu,
  onRegisterSilentExit,
}: DriveStepProps) {
  const [activeGear, setActiveGear] = useState<DriveGear | null>(null);
  const [isBraking, setIsBraking] = useState(false);
  const [violationReason, setViolationReason] = useState<string | null>(null);
  const [activeManeuverLabel, setActiveManeuverLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const brakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (brakeTimerRef.current !== null) {
        clearTimeout(brakeTimerRef.current);
        brakeTimerRef.current = null;
      }
    };
  }, []);

  const state = session.getState();
  const caps = session.getCapabilities();
  const profile = session.hub.getProfile();
  const batteryPct = session.hub.getBatteryPct();
  const voltageMv = session.hub.getVoltageMv();
  const tempDeciC = session.hub.getTemperatureDeciC();
  const speedMps = session.drive.getCurrentSpeedMps();
  const maxSpeedMps = session.drive.getMaxSpeedMps();
  const isManeuverActive = session.drive.isManeuverActive();
  const isBlocked = session.drive.isBlocked();
  const stallDirection = isBlocked ? session.drive.getBlockedDirection() : null;
  const headingHoldStatus = session.drive.getHeadingHoldStatus();
  const lowBatteryCutoff = session.drive.isLowBatteryCutoff();
  const connected = state !== 'DISCONNECTED' && state !== 'CONNECTING';
  const activeLed = profile?.ledColor ?? 'cyan';

  const handleViolation = useCallback(
    (reason: string) => {
      setViolationReason(reason);
      setActiveGear(null);
      void session.drive.emergencyStop().catch(() => undefined);
    },
    [session],
  );

  const cockpitActive = sessionStarted && state !== 'EMERGENCY_STOP' && state !== 'DISCONNECTED';

  const fullscreen = useCockpitFullscreen({
    active: cockpitActive,
    onViolation: handleViolation,
  });

  const tilt = useCockpitTilt({
    session,
    enabled: cockpitActive,
  });

  useEffect(() => {
    onRegisterSilentExit?.(fullscreen.exitCockpitSilently);
    return () => {
      onRegisterSilentExit?.(null);
    };
  }, [fullscreen.exitCockpitSilently, onRegisterSilentExit]);

  useEffect(() => {
    if (!sessionStarted || state === 'EMERGENCY_STOP' || state === 'DISCONNECTED' || isBlocked) {
      setActiveGear(null);
    }
  }, [sessionStarted, state, isBlocked]);

  const flashBraking = useCallback(() => {
    setIsBraking(true);
    if (brakeTimerRef.current !== null) {
      clearTimeout(brakeTimerRef.current);
    }
    brakeTimerRef.current = setTimeout(() => {
      brakeTimerRef.current = null;
      if (mountedRef.current) {
        setIsBraking(false);
      }
    }, BRAKE_FLASH_MS);
  }, []);

  const handleStart = () => {
    tilt.requestPermissionOnGesture();
    setViolationReason(null);
    setErrorMsg(null);
    onSessionStartedChange(true);
    void fullscreen.enterCockpit();
  };

  const handleManualEStop = () => {
    setViolationReason('Manual E-STOP engaged');
    setActiveGear(null);
    void session.drive.emergencyStop().catch(() => undefined);
  };

  const handleResume = () => {
    tilt.requestPermissionOnGesture();
    setViolationReason(null);
    setErrorMsg(null);
    void fullscreen.enterCockpit();
    void session.drive.resetEmergencyStop().catch((err: unknown) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    });
  };

  const handleSelectGear = (gear: DriveGear) => {
    setErrorMsg(null);
    setActiveGear(gear);
    const targetSpeed = (DRIVE_GEAR_META[gear].speedPct / 100) * session.drive.getMaxSpeedMps();
    void session.drive.setSpeed(targetSpeed).catch((err: unknown) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    });
  };

  const handleSelectNeutral = () => {
    setErrorMsg(null);
    setActiveGear(null);
    void session.drive.brake('full').catch((err: unknown) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    });
  };

  const handleBrakeStep = () => {
    flashBraking();
    setErrorMsg(null);
    if (session.drive.isManeuverActive()) {
      setActiveGear(null);
      void session.drive.brake('full').catch((err: unknown) => {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      });
      return;
    }
    const max = session.drive.getMaxSpeedMps();
    const speedPct = max > 0 ? Math.round((session.drive.getCurrentSpeedMps() / max) * 100) : 0;
    const nextPct =
      speedPct > 0 ? Math.max(0, speedPct - 20) : speedPct < 0 ? Math.min(0, speedPct + 20) : 0;
    setActiveGear(resolveGearForSpeedPct(nextPct));
    void session.drive.brake('step').catch((err: unknown) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    });
  };

  const handleBrakeStop = () => {
    flashBraking();
    setErrorMsg(null);
    setActiveGear(null);
    void session.drive.brake('full').catch((err: unknown) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    });
  };

  const runConsoleManeuver = async (
    label: string,
    execute: () => Promise<{ completed: boolean; reason: string }>,
  ) => {
    setErrorMsg(null);
    setActiveGear(null);
    setActiveManeuverLabel(label);
    try {
      const result = await execute();
      if (
        mountedRef.current &&
        result.completed &&
        result.reason === 'target_reached' &&
        session.getState() === 'READY' &&
        session.getCapabilities().canDrive
      ) {
        const cruiseSpeed = (DRIVE_GEAR_META['1'].speedPct / 100) * session.drive.getMaxSpeedMps();
        setActiveGear('1');
        await session.drive.setSpeed(cruiseSpeed);
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current) {
        setActiveManeuverLabel(null);
      }
    }
  };

  const handleRunRecovery = (kind: RecoveryManeuverKind, label: string) => {
    void runConsoleManeuver(label, () => session.drive.runRecoveryManeuver(kind));
  };

  const handleRunUTurn = (direction: UTurnDirection, label: string) => {
    void runConsoleManeuver(label, () => session.drive.runUTurn(direction));
  };

  if (!sessionStarted) {
    return (
      <section
        data-testid="wizard-step-3-standby"
        className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 py-4"
      >
        {navigationMenu && <div className="flex justify-end">{navigationMenu}</div>}

        <div className="grid grid-cols-3 gap-1.5 text-xs">
          <div className="rounded-lg border border-emerald-500/60 bg-emerald-950/40 px-2 py-1 text-emerald-200">
            ✓ Connect
          </div>
          <div className="rounded-lg border border-emerald-500/60 bg-emerald-950/40 px-2 py-1 text-emerald-200">
            ✓ Calibrate
          </div>
          <div className="rounded-lg border border-sky-400/80 bg-sky-950/60 px-2 py-1 font-bold text-sky-100">
            3 Drive
          </div>
        </div>

        <div className="my-auto space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: LED_HEX[activeLed],
                  boxShadow: `0 0 8px ${LED_HEX[activeLed]}`,
                }}
              />
              {profile?.name ?? 'LEGO Hub'}
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-slate-200">
              {batteryPct !== null ? `${batteryPct}%` : '--'}
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-slate-200">
              {tempDeciC !== null ? `${(tempDeciC / 10).toFixed(1)}°C` : '--'}
            </span>
            <span className="rounded-full border border-emerald-500/60 bg-emerald-950/60 px-2.5 py-1 font-semibold text-emerald-200">
              Steer ✓
            </span>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl font-extrabold text-white">Ready to Drive</h2>
            <p className="text-xs leading-relaxed text-slate-400">
              Starting enters fullscreen landscape mode, enables tilt steering, and hides the
              navigation menu until you leave the session.
            </p>
          </div>

          <button
            type="button"
            data-testid="start-driving-btn"
            disabled={!connected || lowBatteryCutoff}
            onClick={handleStart}
            className="w-full rounded-2xl bg-emerald-500 px-6 py-4 text-lg font-black tracking-wide text-slate-950 shadow-lg hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
          >
            ▶ Start
          </button>

          <CopyLogsButton session={session} testId="standby-copy-logs-btn" route="control-standby" />
        </div>
      </section>
    );
  }

  const showResumeOverlay = state === 'EMERGENCY_STOP' && connected && !lowBatteryCutoff;
  const needsLandscapeToResume = !fullscreen.isFullscreenSupported && !fullscreen.isLandscape;
  const controlDisabled = !caps.canDrive && !isManeuverActive;
  const speedPct =
    maxSpeedMps > 0 ? Math.round((speedMps / maxSpeedMps) * 100) : 0;

  return (
    <div
      data-testid="wizard-step-3-cockpit"
      className="fixed inset-0 flex h-dvh w-screen overflow-hidden bg-slate-950 p-2 text-slate-100 select-none"
    >
      <div className="flex h-full w-full items-stretch gap-2">
        <div className="flex w-[20%] max-w-[10.5rem] min-w-[6.25rem] flex-col gap-2">
          <button
            type="button"
            data-testid="cockpit-estop-btn"
            disabled={!caps.canEmergencyStop}
            onClick={handleManualEStop}
            className="shrink-0 rounded-xl border-2 border-rose-400 bg-rose-600 px-2 py-2.5 text-xs font-black tracking-wide text-white shadow hover:bg-rose-500 disabled:opacity-40"
          >
            🛑 E-STOP
          </button>
          <div className="flex min-h-0 flex-1 items-stretch justify-center">
            <BrakePedal
              compact
              activeGear={activeGear}
              speedPct={speedPct}
              isBraking={isBraking}
              disabled={controlDisabled}
              onBrakeStep={handleBrakeStep}
              onBrakeStop={handleBrakeStop}
            />
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <InstrumentCluster
            connected={connected}
            ledColor={activeLed}
            batteryPct={batteryPct}
            voltageMv={voltageMv}
            tempDeciC={tempDeciC}
            speedMps={speedMps}
            maxSpeedMps={maxSpeedMps}
            activeGear={activeGear}
            steerPct={tilt.steerPct}
            isCentered={tilt.isCentered}
            isInverted={tilt.isInverted}
            isBraking={isBraking}
            isHeadingHoldActive={headingHoldStatus?.active ?? false}
            stallDirection={stallDirection}
            isManeuverActive={isManeuverActive}
          />
          <NextMoveConsole
            driverState={state}
            stallDirection={stallDirection}
            isBraking={isBraking}
            isManeuverActive={isManeuverActive}
            activeManeuverLabel={activeManeuverLabel}
            canRunRecoveryManeuver={caps.canRunRecoveryManeuver}
            canRunUTurn={caps.canRunUTurn}
            onRunRecovery={handleRunRecovery}
            onRunUTurn={handleRunUTurn}
          />
        </div>

        <div className="flex w-[20%] max-w-[10.5rem] min-w-[6.25rem] items-stretch justify-center">
          <GearBox
            compact
            activeGear={activeGear}
            disabled={controlDisabled}
            onSelectGear={handleSelectGear}
            onSelectNeutral={handleSelectNeutral}
          />
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          data-testid="cockpit-error-banner"
          className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-lg border border-rose-500/70 bg-rose-950/90 px-3 py-1 text-xs font-semibold text-rose-100"
        >
          {errorMsg}
        </div>
      )}

      {showResumeOverlay && (
        <div
          data-testid="estop-resume-overlay"
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-rose-500/70 bg-slate-900 p-5 text-center shadow-2xl">
            <div className="text-lg font-black text-rose-300">EMERGENCY STOP</div>
            <p className="text-xs leading-relaxed text-slate-300">
              {violationReason ?? 'Emergency Stop engaged — motors halted.'}
            </p>
            {needsLandscapeToResume && (
              <p
                role="alert"
                data-testid="estop-rotate-prompt"
                className="rounded-lg border border-amber-500/60 bg-amber-950/60 px-3 py-2 text-xs text-amber-200"
              >
                Rotate your device back to landscape orientation to resume driving.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="estop-exit-btn"
                onClick={onExit}
                className="rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-base font-bold text-slate-100 hover:bg-slate-700"
              >
                Exit
              </button>
              <button
                type="button"
                data-testid="estop-resume-btn"
                disabled={!caps.canResume || needsLandscapeToResume}
                onClick={handleResume}
                className="rounded-xl bg-emerald-500 px-4 py-3 text-base font-black text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
              >
                ▶ Resume
              </button>
            </div>
            <CopyLogsButton session={session} testId="estop-copy-logs-btn" route="control-estop" />
          </div>
        </div>
      )}
    </div>
  );
}
