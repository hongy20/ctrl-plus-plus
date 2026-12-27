import { useCallback, useEffect, useRef, useState } from 'react';
import {
  STEER_COALESCE_INTERVAL_MS,
  TILT_DEADZONE_DEG,
  TILT_MAX_DEG,
} from '../core/constants.ts';
import { computeEasedSteering, extractRollFromOrientation } from '../core/motion-gesture.ts';
import type { VehicleSession } from '../session/vehicle-session.ts';

export interface UseCockpitTiltOptions {
  session: VehicleSession;
  enabled: boolean;
}

export interface CockpitTiltState {
  steerPct: number;
  isCentered: boolean;
  isInverted: boolean;
  requestPermissionOnGesture: () => void;
}

function readScreenOrientationAngle(): number {
  if (typeof window === 'undefined') {
    return 0;
  }
  const modernAngle = window.screen?.orientation?.angle;
  const legacyAngle = (window as unknown as { orientation?: number }).orientation;
  if (typeof modernAngle === 'number' && Number.isFinite(modernAngle) && modernAngle !== 0) {
    return modernAngle;
  }
  if (typeof legacyAngle === 'number' && Number.isFinite(legacyAngle) && legacyAngle !== 0) {
    return legacyAngle;
  }
  if (typeof modernAngle === 'number' && Number.isFinite(modernAngle)) {
    return modernAngle;
  }
  return 0;
}

function quantizeSteerPct(steerPct: number, isCentered: boolean): number {
  if (isCentered) {
    return 0;
  }
  return Math.max(-100, Math.min(100, Math.round(steerPct / 2) * 2));
}

/**
 * Landscape-aware device orientation tilt steering wired to VehicleSession.
 * Quantizes outbound steering to 2% steps with strict single-in-flight latest-value
 * coalescing so slow BLE writes never back up stale turns ahead of reversals or brakes.
 */
export function useCockpitTilt({ session, enabled }: UseCockpitTiltOptions): CockpitTiltState {
  const [steerState, setSteerState] = useState({
    steerPct: 0,
    isCentered: true,
    isInverted: false,
  });

  const permissionRequestedRef = useRef(false);
  const enabledRef = useRef(enabled);
  const inFlightRef = useRef(false);
  const desiredNormRef = useRef<number | null>(null);
  const lastSentNormRef = useRef<number | null>(null);
  const lastSentAtRef = useRef(0);
  const lastLoggedNormRef = useRef<number | null>(null);
  const latestSampleDetailRef = useRef<string>('');
  const coalesceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  enabledRef.current = enabled;

  const requestPermissionOnGesture = useCallback(() => {
    if (permissionRequestedRef.current || typeof window === 'undefined') {
      return;
    }
    permissionRequestedRef.current = true;
    const ctor = (
      window as unknown as {
        DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
      }
    ).DeviceOrientationEvent;
    if (typeof ctor?.requestPermission === 'function') {
      void ctor.requestPermission().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const clearCoalesceTimer = () => {
      if (coalesceTimerRef.current !== null) {
        clearTimeout(coalesceTimerRef.current);
        coalesceTimerRef.current = null;
      }
    };

    if (!enabled || typeof window === 'undefined') {
      clearCoalesceTimer();
      desiredNormRef.current = null;
      lastSentNormRef.current = null;
      lastLoggedNormRef.current = null;
      setSteerState({ steerPct: 0, isCentered: true, isInverted: false });
      return undefined;
    }

    const flushLatest = (immediate: boolean) => {
      if (
        !enabledRef.current ||
        !session.getCapabilities().canSteer ||
        session.drive.isManeuverActive()
      ) {
        clearCoalesceTimer();
        return;
      }
      if (inFlightRef.current) {
        return;
      }
      const target = desiredNormRef.current;
      if (target === null || target === lastSentNormRef.current) {
        clearCoalesceTimer();
        return;
      }
      const prev = lastSentNormRef.current;
      const reversedSign =
        prev !== null && prev !== 0 && target !== 0 && Math.sign(target) !== Math.sign(prev);
      const elapsed = Date.now() - lastSentAtRef.current;
      const sendNow = immediate || reversedSign || elapsed >= STEER_COALESCE_INTERVAL_MS;

      if (!sendNow) {
        if (coalesceTimerRef.current === null) {
          const waitMs = Math.max(0, STEER_COALESCE_INTERVAL_MS - elapsed);
          coalesceTimerRef.current = setTimeout(() => {
            coalesceTimerRef.current = null;
            flushLatest(false);
          }, waitMs);
        }
        return;
      }

      clearCoalesceTimer();
      inFlightRef.current = true;
      lastSentNormRef.current = target;
      lastSentAtRef.current = Date.now();

      if (session.debugLog.isEnabled()) {
        const lastLogged = lastLoggedNormRef.current;
        const shouldLog =
          lastLogged === null ||
          Math.abs(target - lastLogged) >= 0.1 ||
          (target === 0 && lastLogged !== 0) ||
          Math.sign(target) !== Math.sign(lastLogged);
        if (shouldLog) {
          lastLoggedNormRef.current = target;
          session.debugLog.record({
            dir: 'cmd',
            tag: 'tilt:sample',
            detail: latestSampleDetailRef.current,
          });
        }
      }

      void session.drive
        .setSteering(target)
        .catch(() => undefined)
        .finally(() => {
          inFlightRef.current = false;
          if (enabledRef.current && desiredNormRef.current !== lastSentNormRef.current) {
            flushLatest(false);
          }
        });
    };

    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) {
        return;
      }
      const angle = readScreenOrientationAngle();
      const sample = extractRollFromOrientation(event.beta, event.gamma, angle);
      if (!sample) {
        return;
      }

      if (sample.isInverted) {
        latestSampleDetailRef.current = `b=${event.beta.toFixed(1)},g=${event.gamma.toFixed(1)},ang=${angle},roll=${sample.rollRightDeg.toFixed(1)},pct=0,flip=1`;
        setSteerState((prev) =>
          prev.steerPct === 0 && prev.isCentered && prev.isInverted
            ? prev
            : { steerPct: 0, isCentered: true, isInverted: true },
        );
        desiredNormRef.current = 0;
        flushLatest(true);
        return;
      }

      const output = computeEasedSteering(sample.rollRightDeg, TILT_DEADZONE_DEG, TILT_MAX_DEG);
      const quantizedPct = quantizeSteerPct(output.steerPct, output.isCentered);
      const quantizedNorm = quantizedPct === 0 ? 0 : quantizedPct / 100;
      const isCentered = quantizedPct === 0;

      latestSampleDetailRef.current = `b=${event.beta.toFixed(1)},g=${event.gamma.toFixed(1)},ang=${angle},roll=${sample.rollRightDeg.toFixed(1)},pct=${quantizedPct}`;
      setSteerState((prev) =>
        prev.steerPct === quantizedPct && prev.isCentered === isCentered && !prev.isInverted
          ? prev
          : { steerPct: quantizedPct, isCentered, isInverted: false },
      );
      desiredNormRef.current = quantizedNorm;
      flushLatest(isCentered);
    };

    window.addEventListener('deviceorientation', onDeviceOrientation);
    return () => {
      clearCoalesceTimer();
      window.removeEventListener('deviceorientation', onDeviceOrientation);
    };
  }, [session, enabled]);

  return {
    steerPct: steerState.steerPct,
    isCentered: steerState.isCentered,
    isInverted: steerState.isInverted,
    requestPermissionOnGesture,
  };
}
