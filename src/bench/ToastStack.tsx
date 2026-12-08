import type { ReactNode } from 'react';

export type ToastTone = 'info' | 'warning' | 'danger';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  role: 'status' | 'alert';
  message: ReactNode;
  testId?: string;
  /** Optional action rendered as a trailing button (e.g. Dismiss). */
  action?: { label: string; onClick: () => void };
  /** When set, tapping the toast body dismisses it. */
  onDismiss?: () => void;
}

const TONE_CLASSES: Record<ToastTone, string> = {
  info: 'border-slate-600 bg-slate-800/95 text-sky-200',
  warning: 'border-amber-500 bg-amber-950/95 text-amber-200',
  danger: 'border-red-500 bg-red-950/95 text-red-200',
};

/**
 * Fixed overlay stack for transient status, warning, and alert messages.
 * Rendered outside normal document flow so messages never shift page layout.
 */
export function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div
      data-testid="toast-stack"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.role}
          data-testid={toast.testId}
          onClick={toast.onDismiss}
          className={`pointer-events-auto flex w-full max-w-2xl items-center justify-between gap-2 rounded border p-2 text-xs shadow-lg ${
            TONE_CLASSES[toast.tone]
          } ${toast.onDismiss ? 'cursor-pointer' : ''}`}
        >
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              className="rounded bg-amber-700 px-2 py-1 text-white"
              onClick={(e) => {
                e.stopPropagation();
                toast.action?.onClick();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
