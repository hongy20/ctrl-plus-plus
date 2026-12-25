import { useCallback, useEffect, useRef, useState } from 'react';
import { BrakePedal } from '../components/BrakePedal.tsx';
import { GearBox } from '../components/GearBox.tsx';
import { VehicleStage } from '../components/VehicleStage.tsx';
import {
  BRAKE_PEDAL_VARIANTS,
  GEAR_BOX_VARIANTS,
  INITIAL_MOTION_DRIVE_STATE,
  extractRollFromOrientation,
  resetMotionDrive,
  selectDriveGear,
  stepMotionDrive,
  triggerBrakeFullStop,
  triggerBrakeStep,
  type BrakePedalVariant,
  type DriveGear,
  type GearBoxVariant,
  type MotionDriveState,
  type MotionOrientationLockStatus,
  type MotionSensorStatus,
  type RollSample,
} from '../core/motion-gesture.ts';

const SIM_TICK_MS = 20;

const BRAKE_VARIANT_LABELS = {
  metal: 'A · Metal',
  rubber: 'B · Rubber',
} as const satisfies Record<BrakePedalVariant, string>;

const GEAR_VARIANT_LABELS = {
  tbar: 'A · T-Bar',
  hgate: 'B · H-Gate',
} as const satisfies Record<GearBoxVariant, string>;

const LOCK_STATUS_META = {
  inactive: { label: 'Lock Inactive', className: 'border-slate-600 bg-slate-800 text-slate-300' },
  locked: {
    label: 'Portrait Locked',
    className: 'border-emerald-500/70 bg-emerald-900/60 text-emerald-200',
  },
  'unlocked-fallback': {
    label: 'Unlocked / Fallback',
    className: 'border-amber-500/70 bg-amber-900/60 text-amber-200',
  },
} as const satisfies Record<MotionOrientationLockStatus, { label: string; className: string }>;

const SENSOR_STATUS_META = {
  inactive: {
    label: 'Sensors Inactive',
    className: 'border-slate-600 bg-slate-800 text-slate-300',
  },
  active: {
    label: 'Sensors Active',
    className: 'border-emerald-500/70 bg-emerald-900/60 text-emerald-200',
  },
  'permission-denied': {
    label: 'Permission Denied',
    className: 'border-rose-500 bg-rose-900/70 text-rose-100',
  },
  unsupported: {
    label: 'Sensors Unsupported',
    className: 'border-rose-500 bg-rose-900/70 text-rose-100',
  },
} as const satisfies Record<MotionSensorStatus, { label: string; className: string }>;

interface DeviceOrientationConstructorWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function readScreenAngle(): number {
  if (typeof window === 'undefined') {
    return 0;
  }
  const orientationAngle = window.screen?.orientation?.angle;
  if (typeof orientationAngle === 'number' && Number.isFinite(orientationAngle)) {
    return orientationAngle;
  }
  const legacyAngle = (window as unknown as { orientation?: unknown }).orientation;
  return typeof legacyAngle === 'number' && Number.isFinite(legacyAngle) ? legacyAngle : 0;
}

/**
 * Standalone simulated Motion Lab combining fullscreen portrait lock,
 * horizon-referenced eased tilt-to-turn steering, Option B bird's-eye VehicleStage
 * (4-wheel treads + rotating floor), and swapped dual-style Brake (left) + Gearbox (right).
 * Accepts no VehicleSession prop so it cannot send hub motor commands.
 */
export function MotionLab() {
  const [running, setRunning] = useState(false);
  const [lockStatus, setLockStatus] = useState<MotionOrientationLockStatus>('inactive');
  const [sensorStatus, setSensorStatus] = useState<MotionSensorStatus>('inactive');
  const [sensorError, setSensorError] = useState<string | null>(null);
  const [rotationWarning, setRotationWarning] = useState<string | null>(null);
  const [driveState, setDriveState] = useState<MotionDriveState>(INITIAL_MOTION_DRIVE_STATE);
  const [brakeVariant, setBrakeVariant] = useState<BrakePedalVariant>('rubber');
  const [gearVariant, setGearVariant] = useState<GearBoxVariant>('hgate');

  const runningRef = useRef(false);
  const lockStatusRef = useRef<MotionOrientationLockStatus>('inactive');
  const driveStateRef = useRef<MotionDriveState>(INITIAL_MOTION_DRIVE_STATE);
  const latestRollRef = useRef<RollSample | null>(null);
  const lastTickMsRef = useRef<number | null>(null);
  const initialAngleRef = useRef<number>(0);
  const enteredFullscreenRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const releaseSensorsAndLock = useCallback(() => {
    runningRef.current = false;
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }

    try {
      window.screen?.orientation?.unlock?.();
    } catch {
      // Ignore unsupported unlock errors on desktop / iOS browsers.
    }

    if (enteredFullscreenRef.current) {
      enteredFullscreenRef.current = false;
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        void Promise.resolve(document.exitFullscreen()).catch(() => undefined);
      }
    }
  }, []);

  // Run simulation tick while mounted so GearBox, BrakePedal, treads, and rotating floor work even without sensors.
  useEffect(() => {
    lastTickMsRef.current = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const dtSec = lastTickMsRef.current !== null ? (now - lastTickMsRef.current) / 1000 : 0;
      lastTickMsRef.current = now;

      const roll = runningRef.current ? latestRollRef.current : null;
      const prev = driveStateRef.current;
      const next = stepMotionDrive(prev, roll, dtSec);
      if (
        next.speedPct !== prev.speedPct ||
        next.steerPct !== prev.steerPct ||
        next.isCentered !== prev.isCentered ||
        next.isInverted !== prev.isInverted ||
        next.activeGear !== prev.activeGear ||
        next.floorX !== prev.floorX ||
        next.floorY !== prev.floorY ||
        next.floorHeadingDeg !== prev.floorHeadingDeg ||
        next.wheelTreadOffsetPx !== prev.wheelTreadOffsetPx ||
        (next.brakeRamp !== null) !== (prev.brakeRamp !== null)
      ) {
        driveStateRef.current = next;
        setDriveState(next);
      }
    }, SIM_TICK_MS);

    return () => {
      clearInterval(timer);
      releaseSensorsAndLock();
    };
  }, [releaseSensorsAndLock]);

  const handleStopMotion = useCallback(() => {
    releaseSensorsAndLock();
    latestRollRef.current = null;
    lockStatusRef.current = 'inactive';

    const reset = resetMotionDrive(driveStateRef.current);
    driveStateRef.current = reset;

    setRunning(false);
    setLockStatus('inactive');
    setSensorStatus('inactive');
    setSensorError(null);
    setRotationWarning(null);
    setDriveState(reset);
  }, [releaseSensorsAndLock]);

  const handleStartMotion = async () => {
    setSensorError(null);
    setRotationWarning(null);

    const DeviceOrientationCtor = (
      window as unknown as { DeviceOrientationEvent?: DeviceOrientationConstructorWithPermission }
    ).DeviceOrientationEvent;

    if (typeof DeviceOrientationCtor === 'undefined') {
      setSensorStatus('unsupported');
      setSensorError('Motion orientation sensors are not supported in this browser.');
      return;
    }

    if (typeof DeviceOrientationCtor.requestPermission === 'function') {
      try {
        const permission = await DeviceOrientationCtor.requestPermission();
        if (permission !== 'granted') {
          setSensorStatus('permission-denied');
          setSensorError('Motion sensor permission was denied.');
          return;
        }
      } catch {
        setSensorStatus('permission-denied');
        setSensorError('Unable to obtain motion sensor permission.');
        return;
      }
    }

    if (!document.fullscreenElement && typeof document.documentElement.requestFullscreen === 'function') {
      try {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
      } catch {
        enteredFullscreenRef.current = false;
      }
    }

    let nextLockStatus: MotionOrientationLockStatus = 'unlocked-fallback';
    const orientationObj = window.screen?.orientation;
    if (orientationObj && typeof orientationObj.lock === 'function') {
      try {
        await orientationObj.lock('portrait-primary');
        nextLockStatus = 'locked';
      } catch {
        nextLockStatus = 'unlocked-fallback';
      }
    }

    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
    }

    initialAngleRef.current = readScreenAngle();
    latestRollRef.current = null;
    lockStatusRef.current = nextLockStatus;
    runningRef.current = true;
    lastTickMsRef.current = Date.now();

    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (!runningRef.current) return;
      if (event.beta === null || event.gamma === null) return;
      const sample = extractRollFromOrientation(event.beta, event.gamma);
      if (sample) {
        latestRollRef.current = sample;
      }
    };

    const onOrientationChange = () => {
      if (!runningRef.current) return;
      const currentAngle = readScreenAngle();
      if (lockStatusRef.current !== 'locked' && currentAngle !== initialAngleRef.current) {
        initialAngleRef.current = currentAngle;
        latestRollRef.current = null;
        const reset = resetMotionDrive(driveStateRef.current);
        driveStateRef.current = reset;
        setDriveState(reset);
        setRotationWarning(
          'Screen rotated unexpectedly — speed, gear, and steering reset to stopped and centered.',
        );
      }
    };

    const onFullscreenChange = () => {
      if (runningRef.current && enteredFullscreenRef.current && !document.fullscreenElement) {
        handleStopMotion();
      }
    };

    window.addEventListener('deviceorientation', onDeviceOrientation);
    window.addEventListener('orientationchange', onOrientationChange);
    orientationObj?.addEventListener?.('change', onOrientationChange);
    if (enteredFullscreenRef.current) {
      document.addEventListener('fullscreenchange', onFullscreenChange);
    }

    cleanupListenersRef.current = () => {
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('orientationchange', onOrientationChange);
      orientationObj?.removeEventListener?.('change', onOrientationChange);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };

    const reset = resetMotionDrive(driveStateRef.current);
    driveStateRef.current = reset;
    setLockStatus(nextLockStatus);
    setSensorStatus('active');
    setDriveState(reset);
    setRunning(true);
  };

  const handleSelectGear = (gear: DriveGear) => {
    setRotationWarning(null);
    const next = selectDriveGear(driveStateRef.current, gear);
    driveStateRef.current = next;
    setDriveState(next);
  };

  const handleBrakeStep = () => {
    const next = triggerBrakeStep(driveStateRef.current);
    driveStateRef.current = next;
    setDriveState(next);
  };

  const handleBrakeStop = () => {
    const next = triggerBrakeFullStop(driveStateRef.current);
    driveStateRef.current = next;
    setDriveState(next);
  };

  const lockMeta = LOCK_STATUS_META[lockStatus];
  const sensorMeta = SENSOR_STATUS_META[sensorStatus];

  return (
    <div data-testid="motion-lab" className="space-y-3">
      <section className="space-y-2.5 rounded-lg border border-slate-700 bg-slate-800/70 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid="motion-toggle-btn"
            onClick={() => (running ? handleStopMotion() : void handleStartMotion())}
            className={`rounded-full px-3.5 py-1 text-xs font-semibold ${
              running
                ? 'border border-rose-500/70 bg-rose-900/70 text-rose-100'
                : 'border border-emerald-400 bg-emerald-600 text-white'
            }`}
          >
            {running ? 'Stop Motion' : 'Start Motion'}
          </button>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span
              data-testid="motion-lock-badge"
              className={`rounded-full border px-2.5 py-0.5 font-medium ${lockMeta.className}`}
            >
              {lockMeta.label}
            </span>
            <span
              data-testid="motion-sensor-badge"
              className={`rounded-full border px-2.5 py-0.5 font-medium ${sensorMeta.className}`}
            >
              {sensorMeta.label}
            </span>
          </div>
        </div>

        {sensorError && (
          <div
            role="alert"
            data-testid="motion-sensor-error"
            className="rounded border border-rose-500 bg-rose-950/70 px-3 py-2 text-xs text-rose-100"
          >
            {sensorError}
          </div>
        )}

        {rotationWarning && (
          <div
            role="alert"
            data-testid="motion-rotation-warning"
            className="rounded border border-amber-400 bg-amber-950/70 px-3 py-2 text-xs text-amber-100"
          >
            {rotationWarning}
          </div>
        )}
      </section>

      <VehicleStage
        activeGear={driveState.activeGear}
        speedPct={driveState.speedPct}
        steerPct={driveState.steerPct}
        isCentered={driveState.isCentered}
        isInverted={driveState.isInverted}
        isBraking={driveState.brakeRamp !== null}
        floorX={driveState.floorX}
        floorY={driveState.floorY}
        floorHeadingDeg={driveState.floorHeadingDeg}
        wheelTreadOffsetPx={driveState.wheelTreadOffsetPx}
      />

      {/* Swapped layout: Brake on LEFT, Gearbox on RIGHT — both with live A / B style switchers */}
      <div data-testid="motion-controls-grid" className="grid grid-cols-2 items-stretch gap-2.5">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1 px-0.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
              Brake
            </span>
            <div className="flex gap-1" role="group" aria-label="Brake style">
              {BRAKE_PEDAL_VARIANTS.map((v) => (
                <button
                  key={v}
                  type="button"
                  data-testid={`brake-variant-${v}`}
                  aria-pressed={brakeVariant === v}
                  onClick={() => setBrakeVariant(v)}
                  className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                    brakeVariant === v
                      ? 'border-rose-400 bg-rose-900/70 text-rose-100'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  {BRAKE_VARIANT_LABELS[v]}
                </button>
              ))}
            </div>
          </div>
          <BrakePedal
            variant={brakeVariant}
            speedPct={driveState.speedPct}
            activeGear={driveState.activeGear}
            onBrakeStep={handleBrakeStep}
            onBrakeStop={handleBrakeStop}
            isBraking={driveState.brakeRamp !== null}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1 px-0.5">
            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
              Gearbox
            </span>
            <div className="flex gap-1" role="group" aria-label="Gearbox style">
              {GEAR_BOX_VARIANTS.map((v) => (
                <button
                  key={v}
                  type="button"
                  data-testid={`gear-variant-${v}`}
                  aria-pressed={gearVariant === v}
                  onClick={() => setGearVariant(v)}
                  className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                    gearVariant === v
                      ? 'border-emerald-400 bg-emerald-900/70 text-emerald-100'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  {GEAR_VARIANT_LABELS[v]}
                </button>
              ))}
            </div>
          </div>
          <GearBox
            variant={gearVariant}
            activeGear={driveState.activeGear}
            onSelectGear={handleSelectGear}
            onSelectNeutral={handleBrakeStop}
          />
        </div>
      </div>
    </div>
  );
}
