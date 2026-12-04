/** Monitored-port telemetry deadline timer with remaining write budget tracking. */
export class WatchdogTimer {
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private timeoutMs = 0;
  private lastFeedAt = 0;
  private armed = false;
  private onTimeoutCallback: (() => void) | null = null;

  arm(timeoutMs: number, onTimeout: () => void): void {
    this.disarm();
    this.timeoutMs = timeoutMs;
    this.onTimeoutCallback = onTimeout;
    this.armed = true;
    this.lastFeedAt = Date.now();
    this.schedule();
  }

  feed(): void {
    if (!this.armed || !this.onTimeoutCallback) {
      return;
    }
    this.lastFeedAt = Date.now();
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
    }
    this.schedule();
  }

  disarm(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.armed = false;
    this.onTimeoutCallback = null;
    this.timeoutMs = 0;
    this.lastFeedAt = 0;
  }

  isArmed(): boolean {
    return this.armed;
  }

  getRemainingBudgetMs(now = Date.now()): number | null {
    if (!this.armed) {
      return null;
    }
    return Math.max(0, this.timeoutMs - (now - this.lastFeedAt));
  }

  private schedule(): void {
    this.timerId = setTimeout(() => {
      const cb = this.onTimeoutCallback;
      this.disarm();
      cb?.();
    }, this.timeoutMs);
  }
}

/** Periodic telemetry poll loop that prevents overlapping async poll calls. */
export class HeartbeatPoller {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;

  start(intervalMs: number, pollFn: () => void | Promise<void>): void {
    this.stop();
    this.intervalId = setInterval(() => {
      if (this.inFlight) {
        return;
      }
      this.inFlight = true;
      Promise.resolve()
        .then(() => pollFn())
        .catch(() => undefined)
        .finally(() => {
          this.inFlight = false;
        });
    }, intervalMs);
  }

  stop(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.inFlight = false;
  }

  isRunning(): boolean {
    return this.intervalId !== null;
  }
}

/** Registry of synchronous cleanup callbacks invoked on emergency stop or disconnect. */
export class AbortRegistry {
  private readonly cleanups = new Set<() => void>();

  register(cleanup: () => void): () => void {
    this.cleanups.add(cleanup);
    return () => {
      this.cleanups.delete(cleanup);
    };
  }

  abortAll(): void {
    const snapshot = Array.from(this.cleanups);
    this.cleanups.clear();
    for (const cleanup of snapshot) {
      try {
        cleanup();
      } catch {
        // Never allow one failing cleanup to block remaining abort handlers.
      }
    }
  }
}
