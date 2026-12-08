import {
  DRIVE_STALL_GRACE_MS,
  DRIVE_STALL_SPEED_MPS,
  DRIVE_STALL_WINDOW_MS,
} from '../core/constants.ts';
import type { DriverState } from '../core/contracts.ts';
import { IDLE_ZERO_TIMEOUT_MS } from './telemetry.ts';

export interface DriveStallSample {
  state: DriverState;
  commandedSpeedMps: number;
  measuredSpeedMps: number;
  frameAtMs: number;
}

export interface DriveStallMonitorOptions {
  stallSpeedMps?: number;
  stallWindowMs?: number;
  graceMs?: number;
  maxFrameGapMs?: number;
}

/** Tracks consecutive fresh drive telemetry frames to detect a blocked drive motor. */
export class DriveStallMonitor {
  private readonly stallSpeedMps: number;
  private readonly stallWindowMs: number;
  private readonly graceMs: number;
  private readonly maxFrameGapMs: number;

  private graceUntilMs = 0;
  private stallWindowStartMs: number | null = null;
  private lastFrameAtMs: number | null = null;
  private lastCommandedSign: -1 | 0 | 1 = 0;

  constructor(options?: DriveStallMonitorOptions) {
    this.stallSpeedMps = options?.stallSpeedMps ?? DRIVE_STALL_SPEED_MPS;
    this.stallWindowMs = options?.stallWindowMs ?? DRIVE_STALL_WINDOW_MS;
    this.graceMs = options?.graceMs ?? DRIVE_STALL_GRACE_MS;
    this.maxFrameGapMs = options?.maxFrameGapMs ?? IDLE_ZERO_TIMEOUT_MS;
  }

  onCommandedSpeed(commandedSpeedMps: number, now = Date.now()): void {
    const nextSign: -1 | 0 | 1 =
      commandedSpeedMps > 0 ? 1 : commandedSpeedMps < 0 ? -1 : 0;

    if (nextSign === 0) {
      this.lastCommandedSign = 0;
      this.graceUntilMs = 0;
      this.stallWindowStartMs = null;
      this.lastFrameAtMs = null;
      return;
    }

    if (this.lastCommandedSign === 0 || nextSign !== this.lastCommandedSign) {
      this.graceUntilMs = now + this.graceMs;
      this.stallWindowStartMs = null;
      this.lastFrameAtMs = null;
      this.lastCommandedSign = nextSign;
    }
  }

  expireStale(now: number): void {
    if (this.lastFrameAtMs !== null && now - this.lastFrameAtMs >= this.maxFrameGapMs) {
      this.stallWindowStartMs = null;
    }
  }

  evaluate(sample: DriveStallSample): boolean {
    if (sample.state !== 'DRIVING' || sample.commandedSpeedMps === 0) {
      this.stallWindowStartMs = null;
      return false;
    }

    if (this.lastFrameAtMs !== null && sample.frameAtMs <= this.lastFrameAtMs) {
      return false;
    }

    const prevFrameAtMs = this.lastFrameAtMs;
    this.lastFrameAtMs = sample.frameAtMs;

    if (sample.frameAtMs < this.graceUntilMs) {
      this.stallWindowStartMs = null;
      return false;
    }

    if (Math.abs(sample.measuredSpeedMps) >= this.stallSpeedMps) {
      this.stallWindowStartMs = null;
      return false;
    }

    if (
      this.stallWindowStartMs === null ||
      prevFrameAtMs === null ||
      sample.frameAtMs - prevFrameAtMs >= this.maxFrameGapMs
    ) {
      this.stallWindowStartMs = sample.frameAtMs;
      return false;
    }

    return sample.frameAtMs - this.stallWindowStartMs >= this.stallWindowMs;
  }

  reset(): void {
    this.graceUntilMs = 0;
    this.stallWindowStartMs = null;
    this.lastFrameAtMs = null;
    this.lastCommandedSign = 0;
  }
}
