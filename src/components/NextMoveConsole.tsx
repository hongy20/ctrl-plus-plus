import type {
  DriverState,
  RecoveryManeuverKind,
  StallDirection,
  UTurnDirection,
} from '../core/contracts.ts';

export interface NextMoveConsoleProps {
  driverState: DriverState;
  stallDirection: StallDirection | null;
  isBraking: boolean;
  isManeuverActive: boolean;
  activeManeuverLabel: string | null;
  canRunRecoveryManeuver: boolean;
  canRunUTurn: boolean;
  onRunRecovery: (kind: RecoveryManeuverKind, label: string) => void;
  onRunUTurn: (direction: UTurnDirection, label: string) => void;
}

const FORWARD_STALL_ACTIONS = [
  {
    kind: 'reverse_left_90',
    icon: '↶ 90°',
    label: 'Rev + Left 90°',
    title: 'Reverse 0.25 m then turn left 90°',
  },
  {
    kind: 'reverse_uturn_180',
    icon: '↺ 180°',
    label: 'Rev + 180°',
    title: 'Reverse 0.25 m then make a 180° turn',
  },
  {
    kind: 'reverse_right_90',
    icon: '↷ 90°',
    label: 'Rev + Right 90°',
    title: 'Reverse 0.25 m then turn right 90°',
  },
] as const;

const REVERSE_STALL_ACTIONS = [
  {
    kind: 'forward_left_90',
    icon: '↰ 90°',
    label: 'Fwd Left 90°',
    title: 'Drive forward turning left 90°',
  },
  {
    kind: 'forward_right_90',
    icon: '↱ 90°',
    label: 'Fwd Right 90°',
    title: 'Drive forward turning right 90°',
  },
] as const;

/**
 * Fixed-height lower center-console switch strip below the instrument binnacle.
 * Surfaces compact #67 icon recovery switches without causing layout shift.
 */
export function NextMoveConsole({
  driverState,
  stallDirection,
  isBraking,
  isManeuverActive,
  activeManeuverLabel,
  canRunRecoveryManeuver,
  canRunUTurn,
  onRunRecovery,
  onRunUTurn,
}: NextMoveConsoleProps) {
  const toneClass = stallDirection
    ? 'border-amber-400/80 bg-amber-950/35'
    : isManeuverActive
      ? 'border-sky-400/70 bg-sky-950/35'
      : 'border-slate-700 bg-slate-900/95';

  return (
    <div
      data-testid="next-move-console"
      className={`h-14 shrink-0 overflow-hidden rounded-xl border shadow-inner ${toneClass}`}
    >
      {isManeuverActive ? (
        <div
          data-testid="next-move-active"
          className="flex h-full items-center justify-center gap-2 px-3 text-xs font-semibold text-sky-200"
        >
          <span aria-hidden="true" className="inline-block animate-spin">
            ↻
          </span>
          <span className="truncate">
            {activeManeuverLabel ?? 'Maneuvering'} — Gear / Brake / E-STOP overrides
          </span>
        </div>
      ) : stallDirection === 'forward' ? (
        <div className="flex h-full items-center justify-between gap-2 px-3">
          <span className="text-xs font-bold whitespace-nowrap text-amber-300">⚡ Next:</span>
          <div className="flex items-center gap-1.5">
            {FORWARD_STALL_ACTIONS.map((action) => (
              <button
                key={action.kind}
                type="button"
                data-testid={`next-move-${action.kind}`}
                disabled={!canRunRecoveryManeuver}
                title={action.title}
                aria-label={action.title}
                onClick={() => onRunRecovery(action.kind, action.label)}
                className="rounded-lg border border-amber-400/70 bg-amber-950/70 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-amber-100 hover:bg-amber-900/80 disabled:opacity-40"
              >
                {action.icon}
              </button>
            ))}
          </div>
        </div>
      ) : stallDirection === 'reverse' ? (
        <div className="flex h-full items-center justify-between gap-2 px-3">
          <span className="text-xs font-bold whitespace-nowrap text-amber-300">⚡ Next:</span>
          <div className="flex items-center gap-1.5">
            {REVERSE_STALL_ACTIONS.map((action) => (
              <button
                key={action.kind}
                type="button"
                data-testid={`next-move-${action.kind}`}
                disabled={!canRunRecoveryManeuver}
                title={action.title}
                aria-label={action.title}
                onClick={() => onRunRecovery(action.kind, action.label)}
                className="rounded-lg border border-amber-400/70 bg-amber-950/70 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-amber-100 hover:bg-amber-900/80 disabled:opacity-40"
              >
                {action.icon}
              </button>
            ))}
          </div>
        </div>
      ) : driverState === 'READY' && !isBraking ? (
        <div className="flex h-full items-center justify-between gap-2 px-3">
          <span className="text-xs font-semibold whitespace-nowrap text-slate-400">U-Turn:</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="next-move-uturn-left"
              disabled={!canRunUTurn}
              title="Autonomous U-turn left"
              aria-label="Autonomous U-turn left"
              onClick={() => onRunUTurn('left', 'U-Turn Left')}
              className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-slate-100 hover:bg-slate-700 disabled:opacity-40"
            >
              ↺ 180°
            </button>
            <button
              type="button"
              data-testid="next-move-uturn-right"
              disabled={!canRunUTurn}
              title="Autonomous U-turn right"
              aria-label="Autonomous U-turn right"
              onClick={() => onRunUTurn('right', 'U-Turn Right')}
              className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-slate-100 hover:bg-slate-700 disabled:opacity-40"
            >
              ↻ 180°
            </button>
          </div>
        </div>
      ) : (
        <div
          data-testid="next-move-idle"
          className="flex h-full items-center justify-center px-3 text-xs text-slate-500"
        >
          Center console — switches activate in READY or stall
        </div>
      )}
    </div>
  );
}
