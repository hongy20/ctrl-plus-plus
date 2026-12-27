import { useEffect, useRef, useState } from 'react';
import type { VehicleSession } from '../session/vehicle-session.ts';

export interface CopyLogsButtonProps {
  session: VehicleSession;
  testId: string;
  route?: string;
}

function legacyCopyText(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

/**
 * Temporary bench-debugging button that exports minified single-line JSON trace logs
 * with active screen orientation and viewport metadata.
 */
export function CopyLogsButton({ session, testId, route }: CopyLogsButtonProps) {
  const [status, setStatus] = useState<string | null>(null);
  const [fallbackJson, setFallbackJson] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    const count = session.debugLog.getEntries().length;
    const screenAngle =
      typeof window !== 'undefined' ? (window.screen?.orientation?.angle ?? null) : null;
    const windowOrientation =
      typeof window !== 'undefined'
        ? ((window as unknown as { orientation?: number }).orientation ?? null)
        : null;
    const viewport =
      typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : null;

    const json = session.debugLog.exportTraceJson({
      ...(route ? { route } : {}),
      screenAngle,
      windowOrientation,
      viewport,
    });

    let copied = false;
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(json);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      copied = legacyCopyText(json);
    }

    if (copied) {
      setFallbackJson(null);
      setStatus(`✓ Copied ${count} logs (minified)`);
    } else {
      setFallbackJson(json);
      setStatus('Select & copy below');
    }

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setStatus(null);
    }, 2500);
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        data-testid={testId}
        onClick={() => void handleCopy()}
        className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
      >
        {status ?? `Copy Logs (${session.debugLog.getEntries().length})`}
      </button>
      {fallbackJson !== null && (
        <input
          type="text"
          readOnly
          data-testid={`${testId}-fallback`}
          aria-label="Minified debug logs JSON"
          value={fallbackJson}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-emerald-300"
        />
      )}
    </div>
  );
}
