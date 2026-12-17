import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { DriverState } from '../core/contracts.ts';
import {
  installMobileLifecycleGuards,
  LIFECYCLE_STOP_TIMEOUT_MS,
  type LifecycleDocument,
  type LifecycleNavigator,
  type LifecycleSession,
  type LifecycleWindow,
  type WakeLockSentinelLike,
} from './mobile-guards.ts';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(ticks = 20): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

class MockDocument extends EventTarget implements LifecycleDocument {
  visibilityState: DocumentVisibilityState;

  constructor(initialState: DocumentVisibilityState = 'visible') {
    super();
    this.visibilityState = initialState;
  }

  setVisibility(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

class MockWindow extends EventTarget implements LifecycleWindow {
  triggerPageHide(): void {
    this.dispatchEvent(new Event('pagehide'));
  }
}

function createMockSession(initialState: DriverState) {
  let state: DriverState = initialState;
  const emergencyStop = vi.fn(async () => {
    state = 'EMERGENCY_STOP';
  });
  const disconnect = vi.fn(async () => {
    state = 'DISCONNECTED';
  });

  const session: LifecycleSession = {
    getState: () => state,
    drive: { emergencyStop },
    hub: { disconnect },
  };

  return {
    session,
    getState: () => state,
    setState: (next: DriverState) => {
      state = next;
    },
    emergencyStop,
    disconnect,
  };
}

describe('installMobileLifecycleGuards (src/lifecycle/mobile-guards.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10000);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('exports LIFECYCLE_STOP_TIMEOUT_MS equal to 1500', () => {
    expect(LIFECYCLE_STOP_TIMEOUT_MS).toBe(1500);
  });

  describe('Screen Wake Lock management', () => {
    it('acquires wake lock on mount when visible, releases on hidden, re-acquires on visible, and releases on cleanup', async () => {
      const sentinels: Array<{ released: boolean; release: ReturnType<typeof vi.fn<() => Promise<void>>> }> = [];
      const request = vi.fn(async (): Promise<WakeLockSentinelLike> => {
        const sentinel = {
          released: false,
          release: vi.fn(async () => {
            sentinel.released = true;
          }),
        };
        sentinels.push(sentinel);
        return sentinel;
      });
      const nav: LifecycleNavigator = { wakeLock: { request } };
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const { session } = createMockSession('READY');

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: nav });
      await flushMicrotasks();

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith('screen');
      expect(sentinels[0].release).not.toHaveBeenCalled();

      doc.setVisibility('hidden');
      await flushMicrotasks();
      expect(sentinels[0].release).toHaveBeenCalledTimes(1);

      doc.setVisibility('visible');
      await flushMicrotasks();
      expect(request).toHaveBeenCalledTimes(2);
      expect(sentinels[1].release).not.toHaveBeenCalled();

      cleanup();
      await flushMicrotasks();
      expect(sentinels[1].release).toHaveBeenCalledTimes(1);
    });

    it('releases a late-resolving wake lock sentinel if disposed before acquisition resolves', async () => {
      const deferred = createDeferred<WakeLockSentinelLike>();
      const release = vi.fn(async () => undefined);
      const nav: LifecycleNavigator = {
        wakeLock: { request: vi.fn(() => deferred.promise) },
      };
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const { session } = createMockSession('READY');

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: nav });
      cleanup();

      deferred.resolve({ released: false, release });
      await flushMicrotasks();

      expect(release).toHaveBeenCalledTimes(1);
    });

    it('silently ignores missing navigator.wakeLock and rejected wake lock requests', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const { session } = createMockSession('DISCONNECTED');

      const cleanupMissing = installMobileLifecycleGuards(session, {
        document: doc,
        window: win,
        navigator: {},
      });
      cleanupMissing();

      const request = vi.fn(async () => {
        throw new Error('NotAllowedError');
      });
      const cleanupDenied = installMobileLifecycleGuards(session, {
        document: doc,
        window: win,
        navigator: { wakeLock: { request } },
      });
      await flushMicrotasks();
      expect(request).toHaveBeenCalledTimes(1);
      cleanupDenied();
    });
  });

  describe('visibilitychange hidden behavior', () => {
    it.each(['DRIVING', 'CALIBRATING'] as const)(
      'latches emergencyStop() synchronously without disconnecting when %s becomes hidden',
      async (initialState) => {
        const doc = new MockDocument('visible');
        const win = new MockWindow();
        const { session, emergencyStop, disconnect } = createMockSession(initialState);

        const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
        doc.setVisibility('hidden');

        expect(emergencyStop).toHaveBeenCalledTimes(1);
        expect(disconnect).not.toHaveBeenCalled();

        await flushMicrotasks();
        expect(disconnect).not.toHaveBeenCalled();
        cleanup();
      },
    );

    it.each(['READY', 'DISCONNECTED', 'CONNECTING', 'EMERGENCY_STOP'] as const)(
      'skips emergencyStop() and disconnect() when %s becomes hidden',
      async (initialState) => {
        const doc = new MockDocument('visible');
        const win = new MockWindow();
        const { session, emergencyStop, disconnect } = createMockSession(initialState);

        const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
        doc.setVisibility('hidden');
        await flushMicrotasks();

        expect(emergencyStop).not.toHaveBeenCalled();
        expect(disconnect).not.toHaveBeenCalled();
        cleanup();
      },
    );
  });

  describe('pagehide fail-safe', () => {
    it.each(['DRIVING', 'CALIBRATING'] as const)(
      'runs emergencyStop() and waits for it to settle before disconnect() on pagehide from %s',
      async (initialState) => {
        const doc = new MockDocument('visible');
        const win = new MockWindow();
        const stopDeferred = createDeferred();
        const { session, emergencyStop, disconnect } = createMockSession(initialState);
        emergencyStop.mockImplementationOnce(async () => stopDeferred.promise);

        const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
        win.triggerPageHide();
        await flushMicrotasks();

        expect(emergencyStop).toHaveBeenCalledTimes(1);
        expect(disconnect).not.toHaveBeenCalled();

        stopDeferred.resolve();
        await flushMicrotasks();
        expect(disconnect).toHaveBeenCalledTimes(1);
        cleanup();
      },
    );

    it('disconnects immediately when emergencyStop() rejects on pagehide', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const { session, emergencyStop, disconnect } = createMockSession('DRIVING');
      emergencyStop.mockRejectedValueOnce(new Error('GATT disconnected'));

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      win.triggerPageHide();
      await flushMicrotasks();

      expect(emergencyStop).toHaveBeenCalledTimes(1);
      expect(disconnect).toHaveBeenCalledTimes(1);
      cleanup();
    });

    it('disconnects exactly at LIFECYCLE_STOP_TIMEOUT_MS when emergencyStop() hangs', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const neverSettling = createDeferred();
      const { session, emergencyStop, disconnect } = createMockSession('DRIVING');
      emergencyStop.mockImplementationOnce(() => neverSettling.promise);

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      win.triggerPageHide();
      await flushMicrotasks();

      expect(emergencyStop).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(LIFECYCLE_STOP_TIMEOUT_MS - 1);
      expect(disconnect).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      await flushMicrotasks();
      expect(disconnect).toHaveBeenCalledTimes(1);
      cleanup();
    });

    it('calls disconnect() directly without emergencyStop() when READY, CONNECTING, or EMERGENCY_STOP on pagehide', async () => {
      for (const state of ['READY', 'CONNECTING', 'EMERGENCY_STOP'] as const) {
        const doc = new MockDocument('visible');
        const win = new MockWindow();
        const { session, emergencyStop, disconnect } = createMockSession(state);

        const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
        win.triggerPageHide();
        await flushMicrotasks();

        expect(emergencyStop).not.toHaveBeenCalled();
        expect(disconnect).toHaveBeenCalledTimes(1);
        cleanup();
      }
    });

    it('does nothing on pagehide when DISCONNECTED', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const { session, emergencyStop, disconnect } = createMockSession('DISCONNECTED');

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      win.triggerPageHide();
      await flushMicrotasks();

      expect(emergencyStop).not.toHaveBeenCalled();
      expect(disconnect).not.toHaveBeenCalled();
      cleanup();
    });
  });

  describe('consecutive events & cleanup', () => {
    it('shares one emergencyStop operation when hidden is followed immediately by pagehide and settles early', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const stopDeferred = createDeferred();
      const { session, emergencyStop, disconnect, setState } = createMockSession('DRIVING');
      emergencyStop.mockImplementationOnce(async () => {
        setState('EMERGENCY_STOP');
        await stopDeferred.promise;
      });

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      doc.setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(300);
      win.triggerPageHide();
      await flushMicrotasks();

      expect(emergencyStop).toHaveBeenCalledTimes(1);
      expect(disconnect).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(300);
      stopDeferred.resolve();
      await flushMicrotasks();

      expect(disconnect).toHaveBeenCalledTimes(1);
      cleanup();
    });

    it('shares the LIFECYCLE_STOP_TIMEOUT_MS deadline across hidden and subsequent pagehide', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const neverSettling = createDeferred();
      const { session, emergencyStop, disconnect, setState } = createMockSession('DRIVING');
      emergencyStop.mockImplementationOnce(async () => {
        setState('EMERGENCY_STOP');
        await neverSettling.promise;
      });

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      doc.setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(300);
      win.triggerPageHide();
      await flushMicrotasks();

      expect(emergencyStop).toHaveBeenCalledTimes(1);

      // Should NOT wait a fresh 1500ms after pagehide; remaining shared budget is 1200ms.
      await vi.advanceTimersByTimeAsync(1199);
      expect(disconnect).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      await flushMicrotasks();
      expect(disconnect).toHaveBeenCalledTimes(1);
      cleanup();
    });

    it('shares one stop-and-disconnect operation across repeated pagehide events', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const stopDeferred = createDeferred();
      const { session, emergencyStop, disconnect } = createMockSession('DRIVING');
      emergencyStop.mockImplementationOnce(async () => stopDeferred.promise);

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      win.triggerPageHide();
      win.triggerPageHide();
      await flushMicrotasks();

      expect(emergencyStop).toHaveBeenCalledTimes(1);
      expect(disconnect).not.toHaveBeenCalled();

      stopDeferred.resolve();
      await flushMicrotasks();
      expect(disconnect).toHaveBeenCalledTimes(1);
      cleanup();
    });

    it('removes listeners on cleanup without calling emergencyStop() or disconnect()', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const { session, emergencyStop, disconnect } = createMockSession('DRIVING');

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      cleanup();

      expect(emergencyStop).not.toHaveBeenCalled();
      expect(disconnect).not.toHaveBeenCalled();

      doc.setVisibility('hidden');
      win.triggerPageHide();
      await flushMicrotasks();

      expect(emergencyStop).not.toHaveBeenCalled();
      expect(disconnect).not.toHaveBeenCalled();
    });

    it('retries wake lock acquisition when visible returns during a pending hidden release', async () => {
      const firstRequestDeferred = createDeferred<WakeLockSentinelLike>();
      const firstReleaseDeferred = createDeferred();
      const secondSentinel: WakeLockSentinelLike = {
        released: false,
        release: vi.fn(async () => undefined),
      };
      const firstSentinel: WakeLockSentinelLike = {
        released: false,
        release: vi.fn(() => firstReleaseDeferred.promise),
      };
      const request = vi
        .fn<LifecycleNavigator['wakeLock'] extends infer W ? W extends { request: infer R } ? R : never : never>()
        .mockImplementationOnce(() => firstRequestDeferred.promise)
        .mockImplementationOnce(async () => secondSentinel);
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const { session } = createMockSession('READY');

      const cleanup = installMobileLifecycleGuards(session, {
        document: doc,
        window: win,
        navigator: { wakeLock: { request } },
      });

      // Hidden before initial request resolves, then visible while release() is still pending.
      doc.setVisibility('hidden');
      firstRequestDeferred.resolve(firstSentinel);
      await flushMicrotasks();

      doc.setVisibility('visible');
      await flushMicrotasks();
      expect(request).toHaveBeenCalledTimes(1);

      firstReleaseDeferred.resolve();
      await flushMicrotasks();
      expect(request).toHaveBeenCalledTimes(2);
      cleanup();
    });

    it('allows a fresh emergency stop after a pagehide timeout', async () => {
      const doc = new MockDocument('visible');
      const win = new MockWindow();
      const neverSettling = createDeferred();
      const { session, emergencyStop, disconnect, setState } = createMockSession('DRIVING');
      emergencyStop.mockImplementationOnce(() => neverSettling.promise);

      const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
      win.triggerPageHide();
      await flushMicrotasks();

      // Advance past deadline -> disconnect runs and stale activeStop is cleared.
      await vi.advanceTimersByTimeAsync(LIFECYCLE_STOP_TIMEOUT_MS);
      await flushMicrotasks();
      expect(disconnect).toHaveBeenCalledTimes(1);

      // Reconnected/rearmed operation on surviving page triggers a fresh emergencyStop().
      setState('DRIVING');
      doc.setVisibility('hidden');
      await flushMicrotasks();
      expect(emergencyStop).toHaveBeenCalledTimes(2);
      cleanup();
    });

    it.each(['settles', 'rejects', 'times out'] as const)(
      'disconnects after cleanup when an accepted pagehide stop %s',
      async (outcome) => {
        const doc = new MockDocument('visible');
        const win = new MockWindow();
        const pendingStop = createDeferred();
        const { session, emergencyStop, disconnect } = createMockSession('DRIVING');
        emergencyStop.mockReturnValueOnce(pendingStop.promise);

        const cleanup = installMobileLifecycleGuards(session, { document: doc, window: win, navigator: {} });
        win.triggerPageHide();
        cleanup();
        await vi.advanceTimersByTimeAsync(LIFECYCLE_STOP_TIMEOUT_MS - 1);
        expect(emergencyStop).toHaveBeenCalledTimes(1);
        expect(disconnect).not.toHaveBeenCalled();

        if (outcome === 'times out') {
          await vi.advanceTimersByTimeAsync(1);
        } else {
          if (outcome === 'settles') {
            pendingStop.resolve();
          } else {
            pendingStop.reject(new Error('Stop failed'));
          }
          await flushMicrotasks();
        }

        expect(disconnect).toHaveBeenCalledTimes(1);
      },
    );
  });
});
