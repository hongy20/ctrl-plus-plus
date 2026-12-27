import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseCockpitFullscreenOptions {
  active: boolean;
  onViolation: (reason: string) => void;
}

export interface CockpitFullscreenState {
  isFullscreenSupported: boolean;
  isLandscape: boolean;
  enterCockpit: () => Promise<void>;
  exitCockpitSilently: () => Promise<void>;
}

interface OrientationLockLike {
  lock?: (orientation: 'landscape') => Promise<void>;
  unlock?: () => void;
}

function detectFullscreenSupported(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const el = document.documentElement as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
  };
  return Boolean(document.fullscreenEnabled && typeof el.requestFullscreen === 'function');
}

function detectLandscape(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(orientation: landscape)');
    if (typeof mq.matches === 'boolean') {
      return mq.matches || window.innerWidth >= window.innerHeight;
    }
  }
  return window.innerWidth >= window.innerHeight;
}

/**
 * Manages Step 3 fullscreen + landscape orientation lock with safe silent exits and
 * a portrait-rotation fallback guard on devices without Fullscreen API support (e.g. iOS PWA).
 */
export function useCockpitFullscreen({
  active,
  onViolation,
}: UseCockpitFullscreenOptions): CockpitFullscreenState {
  const [isFullscreenSupported] = useState<boolean>(() => detectFullscreenSupported());
  const [isLandscape, setIsLandscape] = useState<boolean>(() => detectLandscape());

  const silentExitRef = useRef(false);
  const fullscreenEnteredRef = useRef(false);
  const onViolationRef = useRef(onViolation);
  const activeRef = useRef(active);

  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const enterCockpit = useCallback(async () => {
    silentExitRef.current = false;
    if (typeof document !== 'undefined') {
      const el = document.documentElement as HTMLElement & {
        requestFullscreen?: () => Promise<void>;
      };
      if (document.fullscreenEnabled && typeof el.requestFullscreen === 'function') {
        try {
          if (!document.fullscreenElement) {
            await el.requestFullscreen();
          }
          fullscreenEnteredRef.current = Boolean(document.fullscreenElement);
        } catch {
          fullscreenEnteredRef.current = false;
        }
      } else {
        fullscreenEnteredRef.current = false;
      }
    }

    if (typeof screen !== 'undefined') {
      const orientation = screen.orientation as OrientationLockLike | undefined;
      if (typeof orientation?.lock === 'function') {
        try {
          await orientation.lock('landscape');
        } catch {
          // Best-effort lock; unsupported browsers rely on viewport guard.
        }
      }
    }
  }, []);

  const exitCockpitSilently = useCallback(async () => {
    silentExitRef.current = true;
    fullscreenEnteredRef.current = false;

    if (typeof document !== 'undefined' && document.fullscreenElement) {
      try {
        await document.exitFullscreen?.();
      } catch {
        // Ignore teardown rejection.
      }
    }
    if (typeof screen !== 'undefined') {
      const orientation = screen.orientation as OrientationLockLike | undefined;
      try {
        orientation?.unlock?.();
      } catch {
        // Ignore unsupported unlock.
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return undefined;
    }

    const onFullscreenChange = () => {
      if (!activeRef.current || silentExitRef.current) {
        return;
      }
      if (fullscreenEnteredRef.current && !document.fullscreenElement) {
        fullscreenEnteredRef.current = false;
        onViolationRef.current('Exited fullscreen mode');
      }
    };

    const evaluateOrientation = () => {
      const landscapeNow = detectLandscape();
      setIsLandscape(landscapeNow);
      if (
        activeRef.current &&
        !silentExitRef.current &&
        !fullscreenEnteredRef.current &&
        !landscapeNow
      ) {
        onViolationRef.current('Rotated out of landscape mode');
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('resize', evaluateOrientation);
    window.addEventListener('orientationchange', evaluateOrientation);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('resize', evaluateOrientation);
      window.removeEventListener('orientationchange', evaluateOrientation);
    };
  }, []);

  return {
    isFullscreenSupported,
    isLandscape,
    enterCockpit,
    exitCockpitSilently,
  };
}
