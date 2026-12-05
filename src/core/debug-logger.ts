export const LOG_DIRECTIONS = ['tx', 'rx', 'cmd', 'state', 'err'] as const;

export type LogDirection = (typeof LOG_DIRECTIONS)[number];

export interface DebugLogEntry {
  t: number;
  dir: LogDirection;
  tag: string;
  hex?: string;
  decoded?: unknown;
  detail?: string;
}

export interface DebugTrace {
  version: 1;
  createdAt: string;
  meta?: Record<string, unknown>;
  entries: DebugLogEntry[];
}

const DEFAULT_MAX_ENTRIES = 1000;

/** Format a raw packet into lowercase space-separated hex bytes. */
export function formatBytesHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
}

/** Parse a hex-byte string produced by formatBytesHex back into a Uint8Array. */
export function parseBytesHex(hex: string): Uint8Array {
  const trimmed = hex.trim();
  if (!trimmed) {
    return new Uint8Array(0);
  }
  const tokens = trimmed.split(/\s+/);
  const out = new Uint8Array(tokens.length);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!/^[0-9a-fA-F]{1,2}$/.test(token)) {
      throw new Error(`Invalid hex byte "${token}" in trace.`);
    }
    out[i] = Number.parseInt(token, 16);
  }
  return out;
}

/** Toggleable (OFF by default) bounded ring buffer capturing protocol & session traces. */
export class DebugLogger {
  private enabled: boolean;
  private readonly maxEntries: number;
  private readonly entries: DebugLogEntry[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(options?: { enabled?: boolean; maxEntries?: number }) {
    this.enabled = options?.enabled ?? false;
    this.maxEntries = Math.max(1, options?.maxEntries ?? DEFAULT_MAX_ENTRIES);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    this.notify();
  }

  record(entry: Omit<DebugLogEntry, 't'> & { t?: number }): void {
    if (!this.enabled) {
      return;
    }
    if (this.entries.length >= this.maxEntries) {
      this.entries.shift();
    }
    this.entries.push({
      ...entry,
      t: entry.t ?? Date.now(),
    });
    this.notify();
  }

  getEntries(): readonly DebugLogEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  clear(): void {
    if (this.entries.length === 0) {
      return;
    }
    this.entries.length = 0;
    this.notify();
  }

  exportTrace(meta?: Record<string, unknown>): DebugTrace {
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      ...(meta ? { meta } : {}),
      entries: this.getEntries() as DebugLogEntry[],
    };
  }

  exportTraceJson(meta?: Record<string, unknown>): string {
    return JSON.stringify(this.exportTrace(meta), null, 2);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }
}
