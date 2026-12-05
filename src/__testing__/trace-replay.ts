import { parseBytesHex, type DebugTrace } from '../core/debug-logger.ts';
import type { MockHubAdapter } from './mock-hub-adapter.ts';

/**
 * Replay recorded inbound (`rx`) LWP frames from an exported DebugTrace into MockHubAdapter.
 * When `advanceMs` is provided, advances simulated time between consecutive `rx` timestamps.
 */
export async function replayRxTrace(
  trace: DebugTrace,
  adapter: MockHubAdapter,
  advanceMs?: (deltaMs: number) => Promise<void> | void,
): Promise<number> {
  const rxEntries = trace.entries.filter(
    (entry) => entry.dir === 'rx' && typeof entry.hex === 'string' && entry.hex.trim().length > 0,
  );

  let prevTimestamp: number | null = null;
  let replayedCount = 0;

  for (const entry of rxEntries) {
    if (prevTimestamp !== null && advanceMs) {
      const delta = entry.t - prevTimestamp;
      if (delta > 0) {
        await advanceMs(delta);
      }
    }
    prevTimestamp = entry.t;
    adapter.emitMessage(parseBytesHex(entry.hex!));
    replayedCount += 1;
  }

  return replayedCount;
}
