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

type ConsoleActionId =
  | 'uturn-left'
  | 'forward_left_90'
  | 'reverse_left_90'
  | 'reverse_uturn_180'
  | 'reverse_right_90'
  | 'forward_right_90'
  | 'uturn-right';

interface ConsoleActionMeta {
  id: ConsoleActionId;
  label: string;
  title: string;
  group: 'uturn' | 'forward-stall' | 'reverse-stall';
  run:
    | { type: 'uturn'; direction: UTurnDirection }
    | { type: 'recovery'; kind: RecoveryManeuverKind };
}

const ALL_CONSOLE_ACTIONS = [
  {
    id: 'uturn-left',
    label: 'U-Turn Left',
    title: 'Autonomous U-turn left',
    group: 'uturn',
    run: { type: 'uturn', direction: 'left' },
  },
  {
    id: 'forward_left_90',
    label: 'Fwd Left 90°',
    title: 'Drive forward turning left 90°',
    group: 'reverse-stall',
    run: { type: 'recovery', kind: 'forward_left_90' },
  },
  {
    id: 'reverse_left_90',
    label: 'Rev + Left 90°',
    title: 'Reverse 0.25 m then turn left 90°',
    group: 'forward-stall',
    run: { type: 'recovery', kind: 'reverse_left_90' },
  },
  {
    id: 'reverse_uturn_180',
    label: 'Rev + 180°',
    title: 'Reverse 0.25 m then make a 180° turn',
    group: 'forward-stall',
    run: { type: 'recovery', kind: 'reverse_uturn_180' },
  },
  {
    id: 'reverse_right_90',
    label: 'Rev + Right 90°',
    title: 'Reverse 0.25 m then turn right 90°',
    group: 'forward-stall',
    run: { type: 'recovery', kind: 'reverse_right_90' },
  },
  {
    id: 'forward_right_90',
    label: 'Fwd Right 90°',
    title: 'Drive forward turning right 90°',
    group: 'reverse-stall',
    run: { type: 'recovery', kind: 'forward_right_90' },
  },
  {
    id: 'uturn-right',
    label: 'U-Turn Right',
    title: 'Autonomous U-turn right',
    group: 'uturn',
    run: { type: 'uturn', direction: 'right' },
  },
] as const satisfies ReadonlyArray<ConsoleActionMeta>;

function ManeuverArrowIcon({ id }: { id: ConsoleActionId }) {
  switch (id) {
    case 'uturn-left':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
          <path
            d="M19.5 23V11.5a5.5 5.5 0 0 0-11 0v6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M4.5 14.5 8.5 20.5 12.5 14.5" fill="currentColor" />
        </svg>
      );
    case 'uturn-right':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
          <path
            d="M8.5 23V11.5a5.5 5.5 0 0 1 11 0v6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M15.5 14.5 19.5 20.5 23.5 14.5" fill="currentColor" />
        </svg>
      );
    case 'forward_left_90':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
          <path
            d="M18.5 23V12a2 2 0 0 0-2-2H9.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M11.5 5.5 5.2 10 11.5 14.5" fill="currentColor" />
        </svg>
      );
    case 'forward_right_90':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
          <path
            d="M9.5 23V12a2 2 0 0 1 2-2h7"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M16.5 5.5 22.8 10 16.5 14.5" fill="currentColor" />
        </svg>
      );
    case 'reverse_left_90':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
          <path
            d="M18 19v4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray="2.5 2.5"
          />
          <path
            d="M18 19v-7a2 2 0 0 0-2-2H9.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M11.5 5.8 5.2 10 11.5 14.2" fill="currentColor" />
          <text
            x="20"
            y="24"
            fontSize="7"
            fontWeight="900"
            fontFamily="ui-monospace, monospace"
            fill="currentColor"
          >
            R
          </text>
        </svg>
      );
    case 'reverse_right_90':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
          <path
            d="M10 19v4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray="2.5 2.5"
          />
          <path
            d="M10 19v-7a2 2 0 0 1 2-2h6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M16.5 5.8 22.8 10 16.5 14.2" fill="currentColor" />
          <text
            x="2.5"
            y="24"
            fontSize="7"
            fontWeight="900"
            fontFamily="ui-monospace, monospace"
            fill="currentColor"
          >
            R
          </text>
        </svg>
      );
    case 'reverse_uturn_180':
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
          <path
            d="M18.5 19v4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeDasharray="2.2 2.2"
          />
          <path
            d="M18.5 18.5V10.5a5 5 0 0 0-10 0v5.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M4.5 13.5 8.5 19 12.5 13.5" fill="currentColor" />
          <text
            x="20.5"
            y="24.5"
            fontSize="7"
            fontWeight="900"
            fontFamily="ui-monospace, monospace"
            fill="currentColor"
          >
            R
          </text>
        </svg>
      );
  }
}

function ProhibitionOverlay() {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <circle
        cx="16"
        cy="16"
        r="12.5"
        fill="none"
        stroke="#ef4444"
        strokeWidth="2.6"
        opacity="0.92"
      />
      <line
        x1="7.2"
        y1="7.2"
        x2="24.8"
        y2="24.8"
        stroke="#ef4444"
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.92"
      />
    </svg>
  );
}

/**
 * Fixed-height lower center-console switch strip below the instrument binnacle.
 * Always renders all 7 pre-programmed actions center-aligned with road-sign turn arrows,
 * enabling only contextually valid maneuvers and overlaying red prohibition slashes
 * on disabled icons.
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

  const canInteract = driverState === 'READY' && !isBraking && !isManeuverActive;

  return (
    <div
      data-testid="next-move-console"
      className={`relative h-14 shrink-0 overflow-hidden rounded-xl border shadow-inner ${toneClass}`}
    >
      <div className="flex h-full items-center justify-center gap-1.5 px-2">
        {ALL_CONSOLE_ACTIONS.map((action) => {
          const isAllowedForState =
            canInteract &&
            ((stallDirection === 'forward' &&
              action.group === 'forward-stall' &&
              canRunRecoveryManeuver) ||
              (stallDirection === 'reverse' &&
                action.group === 'reverse-stall' &&
                canRunRecoveryManeuver) ||
              (stallDirection === null && action.group === 'uturn' && canRunUTurn));
          const isActiveAction = isManeuverActive && activeManeuverLabel === action.label;
          const isDisabled = !isAllowedForState;
          const toneButtonClass = isActiveAction
            ? 'border-sky-400 bg-sky-950/90 text-sky-200 ring-2 ring-sky-400/70'
            : isAllowedForState
              ? stallDirection
                ? 'border-amber-400/80 bg-amber-950/80 text-amber-100 hover:bg-amber-900/80'
                : 'border-slate-500 bg-slate-800 text-slate-100 hover:bg-slate-700'
              : 'border-slate-800 bg-slate-950/70 text-slate-500';

          return (
            <button
              key={action.id}
              type="button"
              data-testid={`next-move-${action.id}`}
              data-prohibited={isDisabled ? 'true' : 'false'}
              data-active={isActiveAction ? 'true' : 'false'}
              disabled={isDisabled}
              title={action.title}
              aria-label={action.title}
              onClick={() => {
                if (action.run.type === 'uturn') {
                  onRunUTurn(action.run.direction, action.label);
                } else {
                  onRunRecovery(action.run.kind, action.label);
                }
              }}
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition disabled:cursor-not-allowed ${toneButtonClass}`}
            >
              <span className={isDisabled && !isActiveAction ? 'opacity-45' : ''}>
                <ManeuverArrowIcon id={action.id} />
              </span>
              {isDisabled && !isActiveAction && <ProhibitionOverlay />}
            </button>
          );
        })}
      </div>

      {isManeuverActive && (
        <span
          data-testid="next-move-active"
          className="pointer-events-none sr-only"
        >
          {activeManeuverLabel ?? 'Maneuvering'}
        </span>
      )}
      {!isManeuverActive && stallDirection === null && !canInteract && (
        <span data-testid="next-move-idle" className="pointer-events-none sr-only">
          Maneuver switches disabled
        </span>
      )}
    </div>
  );
}
