import { LIFECYCLE_STOP_TIMEOUT_MS } from '../core/constants.ts';
import type { DriverState } from '../core/contracts.ts';
import type { VehicleSession } from '../session/vehicle-session.ts';

export { LIFECYCLE_STOP_TIMEOUT_MS };

export interface WakeLockSentinelLike {
  readonly released?: boolean;
  release(): Promise<void>;
}

export interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

export interface LifecycleDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface LifecycleWindow {
  addEventListener(type: 'pagehide', listener: () => void): void;
  removeEventListener(type: 'pagehide', listener: () => void): void;
}

export interface LifecycleNavigator {
  readonly wakeLock?: WakeLockLike;
}

export interface LifecycleGuardEnv {
  document?: LifecycleDocument;
  window?: LifecycleWindow;
  navigator?: LifecycleNavigator;
}

export type LifecycleSession = Pick<VehicleSession, 'getState'> & {
  drive: Pick<VehicleSession['drive'], 'emergencyStop'>;
  hub: Pick<VehicleSession['hub'], 'disconnect'>;
};

interface ActiveStop {
  promise: Promise<void>;
  startedAt: number;
}

function shouldEmergencyStop(state: DriverState): boolean {
  return state === 'READY' || state === 'CALIBRATING' || state === 'DRIVING';
}

async function awaitWithinDeadline(promise: Promise<void>, timeoutMs: number): Promise<void> {
  if (timeoutMs <= 0) {
    return;
  }

  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<void>((resolve) => {
    timerId = setTimeout(resolve, timeoutMs);
  });

  try {
    await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Installs Screen Wake Lock, tab-hidden E-STOP (keeping BLE connected), and
 * pagehide stop-then-disconnect fail-safe listeners on browser lifecycle events.
 */
export function installMobileLifecycleGuards(
  session: LifecycleSession,
  env: LifecycleGuardEnv = {},
): () => void {
  const doc = env.document ?? (typeof document !== 'undefined' ? document : undefined);
  const win = env.window ?? (typeof window !== 'undefined' ? window : undefined);
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : undefined);

  let disposed = false;
  let wakeLockSentinel: WakeLockSentinelLike | null = null;
  let wakeLockRequesting = false;
  let pendingWakeLockRetry = false;
  let activeStop: ActiveStop | null = null;
  let activePagehide: Promise<void> | null = null;

  const releaseWakeLock = () => {
    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    if (sentinel) {
      Promise.resolve(sentinel.release()).catch(() => undefined);
    }
  };

  const acquireWakeLock = async () => {
    if (disposed || !nav?.wakeLock || (doc && doc.visibilityState !== 'visible')) {
      return;
    }
    if (wakeLockRequesting) {
      pendingWakeLockRetry = true;
      return;
    }
    if (wakeLockSentinel && !wakeLockSentinel.released) {
      return;
    }

    wakeLockRequesting = true;
    try {
      const sentinel = await nav.wakeLock.request('screen');
      if (disposed || (doc && doc.visibilityState !== 'visible')) {
        await Promise.resolve(sentinel.release()).catch(() => undefined);
        return;
      }
      wakeLockSentinel = sentinel;
    } catch {
      // Unsupported platform or permission denial is non-fatal.
    } finally {
      wakeLockRequesting = false;
      if (pendingWakeLockRetry) {
        pendingWakeLockRetry = false;
        if (!disposed && (!doc || doc.visibilityState === 'visible')) {
          void acquireWakeLock();
        }
      }
    }
  };

  const startEmergencyStop = (): ActiveStop => {
    if (activeStop) {
      return activeStop;
    }

    const startedAt = Date.now();
    let rawStop: Promise<void>;
    try {
      rawStop = Promise.resolve(session.drive.emergencyStop());
    } catch {
      rawStop = Promise.resolve();
    }

    const promise = rawStop
      .catch(() => undefined)
      .finally(() => {
        if (activeStop?.promise === promise) {
          activeStop = null;
        }
      });

    activeStop = { promise, startedAt };
    return activeStop;
  };

  const onVisibilityChange = () => {
    if (!doc) {
      return;
    }

    if (doc.visibilityState === 'visible') {
      void acquireWakeLock();
      return;
    }

    if (doc.visibilityState === 'hidden') {
      pendingWakeLockRetry = false;
      releaseWakeLock();
      if (activePagehide !== null) {
        return;
      }
      if (shouldEmergencyStop(session.getState())) {
        startEmergencyStop();
      }
    }
  };

  const onPageHide = () => {
    if (disposed) {
      return;
    }

    pendingWakeLockRetry = false;
    releaseWakeLock();
    if (activePagehide !== null) {
      return;
    }

    const state = session.getState();
    if (state === 'DISCONNECTED' && activeStop === null) {
      return;
    }

    const stopOp = activeStop ?? (shouldEmergencyStop(state) ? startEmergencyStop() : null);

    const pagehideOp = (async () => {
      if (stopOp !== null) {
        const elapsedMs = Date.now() - stopOp.startedAt;
        const remainingMs = Math.max(0, LIFECYCLE_STOP_TIMEOUT_MS - elapsedMs);
        await awaitWithinDeadline(stopOp.promise, remainingMs);
        if (activeStop === stopOp) {
          activeStop = null;
        }
      }

      // An accepted pagehide still disconnects after listener cleanup.
      try {
        await Promise.resolve(session.hub.disconnect());
      } catch {
        // Best-effort BLE disconnect during page teardown.
      }
    })().finally(() => {
      if (activePagehide === pagehideOp) {
        activePagehide = null;
      }
    });

    activePagehide = pagehideOp;
  };

  if (!doc || doc.visibilityState === 'visible') {
    void acquireWakeLock();
  }

  doc?.addEventListener('visibilitychange', onVisibilityChange);
  win?.addEventListener('pagehide', onPageHide);

  return () => {
    disposed = true;
    pendingWakeLockRetry = false;
    activeStop = null;
    doc?.removeEventListener('visibilitychange', onVisibilityChange);
    win?.removeEventListener('pagehide', onPageHide);
    releaseWakeLock();
  };
}
