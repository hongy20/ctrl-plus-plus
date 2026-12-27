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
  if (typeof modernAngle === 'number' && Number.isFinite(modernAngle)) {
    return modernAngle;
  }
  const legacyAngle = (window as unknown as { orientation?: number }).orientation;
  if (typeof legacyAngle === 'number' && Number.isFinite(legacyAngle)) {
    return legacyAngle;
  }
  return 0;
}

/**
 * Landscape-aware device orientation tilt steering wired to VehicleSession.
 * Coalesces outbound writes to STEER_COALESCE_INTERVAL_MS and pauses commands
 * while autonomous maneuvers are active so slight hand tilt never aborts them.
 */
export function useCockpitTilt({ session, enabled }: UseCockpitTiltOptions): CockpitTiltState {
  const [steerState, setSteerState] = useState({
    steerPct: 0,
    isCentered: true,
    isInverted: false,
  });

  const permissionRequestedRef = useRef(false);
  const lastSentNormRef = useRef<number | null>(null);
  const lastSentAtRef = useRef(0);
  const pendingNormRef = useRef<number | null>(null);
  const coalesceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      pendingNormRef.current = null;
    };

    if (!enabled || typeof window === 'undefined') {
      clearCoalesceTimer();
      lastSentNormRef.current = null;
      setSteerState({ steerPct: 0, isCentered: true, isInverted: false });
      return undefined;
    }

    const sendNorm = (steerNorm: number) => {
      if (!session.getCapabilities().canSteer || session.drive.isManeuverActive()) {
        return;
      }
      if (lastSentNormRef.current === steerNorm) {
        return;
      }
      lastSentNormRef.current = steerNorm;
      lastSentAtRef.current = Date.now();
      void session.drive.setSteering(steerNorm).catch(() => undefined);
    };

    const scheduleSteerWrite = (steerNorm: number, immediate: boolean) => {
      if (!session.getCapabilities().canSteer || session.drive.isManeuverActive()) {
        clearCoalesceTimer();
        return;
      }
      if (immediate) {
        clearCoalesceTimer();
        sendNorm(steerNorm);
        return;
      }
      const elapsed = Date.now() - lastSentAtRef.current;
      if (elapsed >= STEER_COALESCE_INTERVAL_MS && coalesceTimerRef.current === null) {
        sendNorm(steerNorm);
        return;
      }
      pendingNormRef.current = steerNorm;
      if (coalesceTimerRef.current === null) {
        const waitMs = Math.max(0, STEER_COALESCE_INTERVAL_MS - elapsed);
        coalesceTimerRef.current = setTimeout(() => {
          coalesceTimerRef.current = null;
          const next = pendingNormRef.current;
          pendingNormRef.current = null;
          if (next !== null) {
            sendNorm(next);
          }
        }, waitMs);
      }
    };

    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) {
        return;
      }
      const sample = extractRollFromOrientation(
        event.beta,
        event.gamma,
        readScreenOrientationAngle(),
      );
      if (!sample) {
        return;
      }

      if (sample.isInverted) {
        setSteerState((prev) =>
          prev.steerPct === 0 && prev.isCentered && prev.isInverted
            ? prev
            : { steerPct: 0, isCentered: true, isInverted: true },
        );
        scheduleSteerWrite(0, true);
        return;
      }

      const output = computeEasedSteering(sample.rollRightDeg, TILT_DEADZONE_DEG, TILT_MAX_DEG);
      setSteerState((prev) =>
        prev.steerPct === output.steerPct &&
        prev.isCentered === output.isCentered &&
        !prev.isInverted
          ? prev
          : { steerPct: output.steerPct, isCentered: output.isCentered, isInverted: false },
      );
      scheduleSteerWrite(output.steerNorm, output.isCentered);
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
