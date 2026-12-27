import { describe, it, expect, vi } from 'vitest';
import { DebugLogger, formatBytesHex, parseBytesHex } from './debug-logger.ts';

describe('DebugLogger & Hex Helpers (src/core/debug-logger.ts)', () => {
  it('defaults to disabled with zero overhead and drops events until enabled', () => {
    const logger = new DebugLogger();
    expect(logger.isEnabled()).toBe(false);

    logger.record({ dir: 'tx', tag: 'StartSpeed', hex: '09 00 81 00 11 07 28 64 00' });
    expect(logger.getEntries()).toEqual([]);

    const listener = vi.fn();
    const unsub = logger.subscribe(listener);
    logger.setEnabled(true);
    expect(logger.isEnabled()).toBe(true);

    logger.record({ dir: 'cmd', tag: 'setSpeed', detail: '1.0', t: 1000 });
    expect(logger.getEntries().length).toBe(1);
    expect(listener).toHaveBeenCalledTimes(2);

    logger.clear();
    expect(logger.getEntries()).toEqual([]);
    unsub();
  });

  it('bounds entries as a ring buffer, formats/parses hex, and exports replayable JSON traces', () => {
    const bytes = new Uint8Array([0x08, 0x00, 0x81, 0x32, 0x11, 0x51, 0x00, 0x05]);
    const hex = formatBytesHex(bytes);
    expect(hex).toBe('08 00 81 32 11 51 00 05');
    expect(Array.from(parseBytesHex(hex))).toEqual(Array.from(bytes));
    expect(Array.from(parseBytesHex(''))).toEqual([]);
    expect(() => parseBytesHex('zz')).toThrow(/invalid hex/i);

    const logger = new DebugLogger({ enabled: true, maxEntries: 2 });
    logger.record({ dir: 'tx', tag: 'one', t: 100 });
    logger.record({ dir: 'rx', tag: 'two', hex, t: 150 });
    logger.record({ dir: 'state', tag: 'three', detail: 'READY', t: 200 });

    const entries = logger.getEntries();
    expect(entries.map((e) => e.tag)).toEqual(['two', 'three']);

    const json = logger.exportTraceJson({ legoSetId: '42124' });
    expect(json).not.toContain('\n');
    const parsed = JSON.parse(json) as {
      version: number;
      meta?: { legoSetId?: string };
      entries: Array<{ tag: string; hex?: string }>;
    };
    expect(parsed.version).toBe(1);
    expect(parsed.meta?.legoSetId).toBe('42124');
    expect(parsed.entries.map((e) => e.tag)).toEqual(['two', 'three']);
  });
});
