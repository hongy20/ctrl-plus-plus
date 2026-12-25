import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_MOTION_GESTURE_CONFIG,
  INITIAL_MOTION_GESTURE_STATE,
  captureMotionBaseline,
  computeBullseyeOffsets,
  extractRelativeAngles,
  resetMotionSpeed,
  stepMotionGesture,
  type MotionBaseline,
  type MotionGestureConfig,
  type MotionGestureState,
  type MotionOrientationLockStatus,
  type MotionPitchAction,
  type MotionRelativeAngles,
  type MotionSensorStatus,
} from '../core/motion-gesture.ts';

const SIM_TICK_MS = 20;
const BULLSEYE_RANGE = 1.15;
const MAX_BORDER_PCT = (1 / BULLSEYE_RANGE) * 100;

const PITCH_ACTION_META = {
  'flat-idle': {
    label: 'Flat (Idle)',
    className: 'border-slate-600 bg-slate-800 text-slate-200',
  },
  'flat-cruise': {
    label: 'Flat (Cruising)',
    className: 'border-sky-500/70 bg-sky-900/60 text-sky-100',
  },
  'accel-forward': {
    label: 'Accelerating Forward',
    className: 'border-emerald-500 bg-emerald-900/70 text-emerald-100',
  },
  'accel-reverse': {
    label: 'Accelerating Reverse',
    className: 'border-amber-500 bg-amber-900/70 text-amber-100',
  },
  braking: {
    label: 'Braking to Stop',
    className: 'border-orange-500 bg-orange-900/70 text-orange-100',
  },
  'stop-latched': {
    label: 'Stop-Latched — Return Flat',
    className: 'border-rose-400 bg-rose-700/80 text-white font-bold ring-2 ring-rose-400/60',
  },
  inverted: {
    label: 'Paused (Screen Down)',
    className: 'border-purple-400 bg-purple-900/70 text-purple-100',
  },
} as const satisfies Record<MotionPitchAction, { label: string; className: string }>;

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

const ZERO_ANGLES: MotionRelativeAngles = {
  relPitchDownDeg: 0,
  relRollRightDeg: 0,
  isInverted: false,
};

interface DeviceOrientationConstructorWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

interface RawOrientation {
  beta: number;
  gamma: number;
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

function formatSteeringBadge(steerPct: number): string {
  if (steerPct === 0) return 'Center 0%';
  if (steerPct < 0) return `Left ${Math.abs(steerPct)}%`;
  return `Right ${steerPct}%`;
}

/**
 * Standalone simulated motion-control debug workspace.
 * Deliberately accepts no VehicleSession prop so it cannot send hub motor commands.
 */
export function MotionLab() {
  const [running, setRunning] = useState(false);
  const [lockStatus, setLockStatus] = useState<MotionOrientationLockStatus>('inactive');
  const [sensorStatus, setSensorStatus] = useState<MotionSensorStatus>('inactive');
  const [sensorError, setSensorError] = useState<string | null>(null);
  const [rotationWarning, setRotationWarning] = useState<string | null>(null);
  const [config, setConfig] = useState<MotionGestureConfig>(DEFAULT_MOTION_GESTURE_CONFIG);
  const [gesture, setGesture] = useState<MotionGestureState>(INITIAL_MOTION_GESTURE_STATE);
  const [angles, setAngles] = useState<MotionRelativeAngles>(ZERO_ANGLES);
  const [rawOrientation, setRawOrientation] = useState<RawOrientation | null>(null);
  const [hasValidReading, setHasValidReading] = useState(false);

  const runningRef = useRef(false);
  const lockStatusRef = useRef<MotionOrientationLockStatus>('inactive');
  const configRef = useRef<MotionGestureConfig>(DEFAULT_MOTION_GESTURE_CONFIG);
  const gestureRef = useRef<MotionGestureState>(INITIAL_MOTION_GESTURE_STATE);
  const baselineRef = useRef<MotionBaseline | null>(null);
  const latestRawRef = useRef<RawOrientation | null>(null);
  const latestAnglesRef = useRef<MotionRelativeAngles>(ZERO_ANGLES);
  const lastTickMsRef = useRef<number | null>(null);
  const initialAngleRef = useRef<number>(0);
  const enteredFullscreenRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const releaseResources = useCallback(() => {
    runningRef.current = false;
    if (tickTimerRef.current !== null) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
    lastTickMsRef.current = null;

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

  const handleStopMotion = useCallback(() => {
    releaseResources();
    baselineRef.current = null;
    latestRawRef.current = null;
    latestAnglesRef.current = ZERO_ANGLES;
    gestureRef.current = INITIAL_MOTION_GESTURE_STATE;
    lockStatusRef.current = 'inactive';

    setRunning(false);
    setLockStatus('inactive');
    setSensorStatus('inactive');
    setSensorError(null);
    setRotationWarning(null);
    setGesture(INITIAL_MOTION_GESTURE_STATE);
    setAngles(ZERO_ANGLES);
    setRawOrientation(null);
    setHasValidReading(false);
  }, [releaseResources]);

  useEffect(() => {
    return () => {
      releaseResources();
    };
  }, [releaseResources]);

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

    // Stop any previous listeners before attaching fresh ones.
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
    }
    if (tickTimerRef.current !== null) {
      clearInterval(tickTimerRef.current);
    }

    initialAngleRef.current = readScreenAngle();
    baselineRef.current = null;
    latestRawRef.current = null;
    latestAnglesRef.current = ZERO_ANGLES;
    gestureRef.current = INITIAL_MOTION_GESTURE_STATE;
    lockStatusRef.current = nextLockStatus;
    runningRef.current = true;
    lastTickMsRef.current = Date.now();

    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (!runningRef.current) return;
      if (event.beta === null || event.gamma === null) return;
      if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;

      const sample: RawOrientation = { beta: event.beta, gamma: event.gamma };
      latestRawRef.current = sample;
      setRawOrientation(sample);

      if (!baselineRef.current) {
        const captured = captureMotionBaseline(sample.beta, sample.gamma);
        if (captured) {
          baselineRef.current = captured;
          latestAnglesRef.current = ZERO_ANGLES;
          setAngles(ZERO_ANGLES);
          setHasValidReading(true);
        }
        return;
      }

      const rel = extractRelativeAngles(sample.beta, sample.gamma, baselineRef.current);
      latestAnglesRef.current = rel;
      setAngles(rel);
      setHasValidReading(true);
    };

    const onOrientationChange = () => {
      if (!runningRef.current) return;
      const currentAngle = readScreenAngle();
      if (lockStatusRef.current !== 'locked' && currentAngle !== initialAngleRef.current) {
        initialAngleRef.current = currentAngle;
        baselineRef.current = null;
        latestAnglesRef.current = ZERO_ANGLES;
        gestureRef.current = INITIAL_MOTION_GESTURE_STATE;
        setAngles(ZERO_ANGLES);
        setGesture(INITIAL_MOTION_GESTURE_STATE);
        setRotationWarning(
          'Screen rotated unexpectedly — simulated speed and steering reset to 0%. Tap Set Flat Here to re-center.',
        );
      }
    };

    window.addEventListener('deviceorientation', onDeviceOrientation);
    window.addEventListener('orientationchange', onOrientationChange);
    orientationObj?.addEventListener?.('change', onOrientationChange);

    cleanupListenersRef.current = () => {
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('orientationchange', onOrientationChange);
      orientationObj?.removeEventListener?.('change', onOrientationChange);
    };

    tickTimerRef.current = setInterval(() => {
      if (!runningRef.current) return;
      const now = Date.now();
      const dtSec = lastTickMsRef.current !== null ? (now - lastTickMsRef.current) / 1000 : 0;
      lastTickMsRef.current = now;
      if (!baselineRef.current) return;

      const next = stepMotionGesture(
        gestureRef.current,
        latestAnglesRef.current,
        dtSec,
        configRef.current,
      );
      gestureRef.current = next;
      setGesture(next);
    }, SIM_TICK_MS);

    setLockStatus(nextLockStatus);
    setSensorStatus('active');
    setGesture(INITIAL_MOTION_GESTURE_STATE);
    setAngles(ZERO_ANGLES);
    setRawOrientation(null);
    setHasValidReading(false);
    setRunning(true);
  };

  const handleSetFlatHere = () => {
    const raw = latestRawRef.current;
    if (!raw) return;
    const captured = captureMotionBaseline(raw.beta, raw.gamma);
    if (!captured) return;

    baselineRef.current = captured;
    latestAnglesRef.current = ZERO_ANGLES;
    const next = stepMotionGesture(gestureRef.current, ZERO_ANGLES, 0, configRef.current);
    gestureRef.current = next;
    setAngles(ZERO_ANGLES);
    setGesture(next);
    setRotationWarning(null);
  };

  const handleZeroSpeed = () => {
    const next = resetMotionSpeed(gestureRef.current);
    gestureRef.current = next;
    setGesture(next);
  };

  const updateConfig = (key: keyof MotionGestureConfig, value: number) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const lockMeta = LOCK_STATUS_META[lockStatus];
  const sensorMeta = SENSOR_STATUS_META[sensorStatus];
  const pitchMeta = PITCH_ACTION_META[gesture.pitchAction];
  const isStopLatched = gesture.pitchAction === 'stop-latched';

  const offsets = computeBullseyeOffsets(angles, config);
  const dotLeftPct = 50 + (offsets.x / BULLSEYE_RANGE) * 50;
  const dotTopPct = 50 + (offsets.y / BULLSEYE_RANGE) * 50;
  const steerBandWidthPct =
    Math.min(1, Math.max(0, config.steerDeadzoneDeg) / Math.max(1, config.steerMaxDeg)) *
    MAX_BORDER_PCT;
  const pitchBandHeightPct =
    Math.min(1, Math.max(0, config.pitchDeadzoneDeg) / Math.max(1, config.pitchMaxDeg)) *
    MAX_BORDER_PCT;
  const roundedSpeed = Math.round(gesture.speedPct);
  const speedFillPct = Math.abs(gesture.speedPct) / 2;

  return (
    <div data-testid="motion-lab" className="space-y-4">
      <section className="space-y-3 rounded-lg border border-slate-700 bg-slate-800/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Motion Lab (Simulated — No Motor Output)</h2>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span
              data-testid="motion-lock-badge"
              className={`rounded border px-2 py-0.5 font-medium ${lockMeta.className}`}
            >
              {lockMeta.label}
            </span>
            <span
              data-testid="motion-sensor-badge"
              className={`rounded border px-2 py-0.5 font-medium ${sensorMeta.className}`}
            >
              {sensorMeta.label}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="motion-toggle-btn"
            onClick={() => (running ? handleStopMotion() : void handleStartMotion())}
            className={`rounded px-3 py-1.5 text-sm font-semibold ${
              running ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
            }`}
          >
            {running ? 'Stop Motion' : 'Start Motion'}
          </button>
          <button
            type="button"
            data-testid="motion-set-flat-btn"
            disabled={!running || !hasValidReading}
            onClick={handleSetFlatHere}
            className="rounded bg-slate-600 px-3 py-1.5 text-sm font-medium disabled:opacity-40"
          >
            Set Flat Here
          </button>
          <button
            type="button"
            data-testid="motion-zero-speed-btn"
            onClick={handleZeroSpeed}
            className="rounded bg-slate-700 px-3 py-1.5 text-sm font-medium"
          >
            Zero Speed
          </button>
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

      <section className="space-y-3 rounded-lg border border-slate-700 bg-slate-800/70 p-3">
        <div
          data-testid="motion-bullseye"
          className="relative mx-auto aspect-square w-full max-w-xs overflow-hidden rounded-xl border border-slate-600 bg-slate-950"
        >
          {/* Outer maximum-tilt border */}
          <div
            data-testid="bullseye-max-border"
            style={{ width: `${MAX_BORDER_PCT}%`, height: `${MAX_BORDER_PCT}%` }}
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-dashed border-slate-500/80"
          />

          {/* Horizontal pitch-flat corridor */}
          <div
            data-testid="bullseye-pitch-flat-band"
            data-latched={isStopLatched ? 'true' : 'false'}
            style={{ height: `${pitchBandHeightPct}%` }}
            className={`pointer-events-none absolute top-1/2 right-0 left-0 -translate-y-1/2 border-y transition-colors ${
              isStopLatched
                ? 'border-rose-400 bg-rose-500/25'
                : 'border-sky-400/50 bg-sky-500/10'
            }`}
          />

          {/* Vertical steering-straight corridor */}
          <div
            data-testid="bullseye-steer-flat-band"
            style={{ width: `${steerBandWidthPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 border-x border-slate-400/40 bg-slate-400/10"
          />

          {/* Center flat circle/ellipse */}
          <div
            data-testid="bullseye-center-flat"
            style={{ width: `${steerBandWidthPct}%`, height: `${pitchBandHeightPct}%` }}
            className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
              isStopLatched ? 'border-rose-400 bg-rose-500/20' : 'border-sky-400 bg-sky-400/15'
            }`}
          />

          {/* Directional cues */}
          <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 text-[10px] font-bold tracking-wider text-emerald-300">
            FWD
          </span>
          <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-[10px] font-bold tracking-wider text-amber-300">
            REV
          </span>
          <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[10px] font-bold tracking-wider text-slate-300">
            LEFT
          </span>
          <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-bold tracking-wider text-slate-300">
            RIGHT
          </span>

          {/* Live tilt + pitch dot */}
          <div
            data-testid="bullseye-dot"
            style={{ left: `${dotLeftPct}%`, top: `${dotTopPct}%` }}
            className={`pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ${
              isStopLatched ? 'bg-rose-400' : angles.isInverted ? 'bg-purple-400' : 'bg-sky-400'
            }`}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div
            data-testid="motion-pitch-badge"
            data-latched={isStopLatched ? 'true' : 'false'}
            className={`rounded border px-3 py-2 text-xs ${pitchMeta.className}`}
          >
            <div className="text-[10px] uppercase opacity-75">Pitch Action</div>
            <div className="text-sm font-semibold">{pitchMeta.label}</div>
          </div>

          <div
            data-testid="motion-steer-badge"
            className="rounded border border-slate-600 bg-slate-900/70 px-3 py-2 text-xs text-slate-100"
          >
            <div className="text-[10px] uppercase text-slate-400">Steering</div>
            <div className="text-sm font-semibold">{formatSteeringBadge(gesture.steerPct)}</div>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">Simulated Speed</span>
            <span data-testid="motion-speed-readout" className="font-mono font-semibold">
              {roundedSpeed > 0 ? `+${roundedSpeed}%` : `${roundedSpeed}%`}
            </span>
          </div>
          <div className="relative h-3 overflow-hidden rounded-full border border-slate-600 bg-slate-950">
            <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-slate-500" />
            <div
              style={{
                left: gesture.speedPct >= 0 ? '50%' : `${50 - speedFillPct}%`,
                width: `${speedFillPct}%`,
              }}
              className={`absolute top-0 bottom-0 ${
                gesture.speedPct >= 0 ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
          </div>
        </div>

        <div
          data-testid="motion-angles-readout"
          className="flex flex-wrap justify-between gap-2 rounded bg-slate-900/60 px-3 py-1.5 font-mono text-[11px] text-slate-300"
        >
          <span>Pitch: {angles.relPitchDownDeg.toFixed(1)}°</span>
          <span>Roll: {angles.relRollRightDeg.toFixed(1)}°</span>
          <span>
            Raw: {rawOrientation ? `β ${rawOrientation.beta.toFixed(1)}° / γ ${rawOrientation.gamma.toFixed(1)}°` : '--'}
          </span>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-700 bg-slate-800/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Gesture Tuning</h3>
          <button
            type="button"
            data-testid="motion-reset-defaults-btn"
            onClick={() => setConfig(DEFAULT_MOTION_GESTURE_CONFIG)}
            className="rounded bg-slate-700 px-2.5 py-1 text-xs font-medium"
          >
            Reset Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <label className="space-y-1">
            <div className="flex justify-between">
              <span>Pitch Deadzone</span>
              <span className="font-mono">{config.pitchDeadzoneDeg}°</span>
            </div>
            <input
              type="range"
              aria-label="Pitch Deadzone"
              min={0}
              max={20}
              step={1}
              value={config.pitchDeadzoneDeg}
              onChange={(e) => updateConfig('pitchDeadzoneDeg', Number(e.target.value))}
              className="w-full"
            />
          </label>

          <label className="space-y-1">
            <div className="flex justify-between">
              <span>Steering Deadzone</span>
              <span className="font-mono">{config.steerDeadzoneDeg}°</span>
            </div>
            <input
              type="range"
              aria-label="Steering Deadzone"
              min={0}
              max={20}
              step={1}
              value={config.steerDeadzoneDeg}
              onChange={(e) => updateConfig('steerDeadzoneDeg', Number(e.target.value))}
              className="w-full"
            />
          </label>

          <label className="space-y-1">
            <div className="flex justify-between">
              <span>Max Pitch Angle</span>
              <span className="font-mono">{config.pitchMaxDeg}°</span>
            </div>
            <input
              type="range"
              aria-label="Max Pitch Angle"
              min={10}
              max={60}
              step={1}
              value={config.pitchMaxDeg}
              onChange={(e) => updateConfig('pitchMaxDeg', Number(e.target.value))}
              className="w-full"
            />
          </label>

          <label className="space-y-1">
            <div className="flex justify-between">
              <span>Max Steering Angle</span>
              <span className="font-mono">{config.steerMaxDeg}°</span>
            </div>
            <input
              type="range"
              aria-label="Max Steering Angle"
              min={10}
              max={60}
              step={1}
              value={config.steerMaxDeg}
              onChange={(e) => updateConfig('steerMaxDeg', Number(e.target.value))}
              className="w-full"
            />
          </label>

          <label className="space-y-1">
            <div className="flex justify-between">
              <span>Acceleration Rate</span>
              <span className="font-mono">{config.accelRatePctPerSec}%/s</span>
            </div>
            <input
              type="range"
              aria-label="Acceleration Rate"
              min={10}
              max={150}
              step={5}
              value={config.accelRatePctPerSec}
              onChange={(e) => updateConfig('accelRatePctPerSec', Number(e.target.value))}
              className="w-full"
            />
          </label>

          <label className="space-y-1">
            <div className="flex justify-between">
              <span>Braking Rate</span>
              <span className="font-mono">{config.brakeRatePctPerSec}%/s</span>
            </div>
            <input
              type="range"
              aria-label="Braking Rate"
              min={10}
              max={200}
              step={5}
              value={config.brakeRatePctPerSec}
              onChange={(e) => updateConfig('brakeRatePctPerSec', Number(e.target.value))}
              className="w-full"
            />
          </label>
        </div>
      </section>
    </div>
  );
}
