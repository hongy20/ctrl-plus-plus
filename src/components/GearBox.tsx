import {
  DRIVE_GEARS,
  DRIVE_GEAR_META,
  type DriveGear,
} from '../core/motion-gesture.ts';

export interface GearBoxProps {
  activeGear: DriveGear | null;
  onSelectGear: (gear: DriveGear) => void;
  disabled?: boolean;
}

/**
 * Reusable speed-holding gear selector (3rd, 2nd, 1st, Reverse).
 * Re-selecting an attenuated active gear calls onSelectGear to restore full speed.
 */
export function GearBox({ activeGear, onSelectGear, disabled = false }: GearBoxProps) {
  return (
    <div
      data-testid="gear-box"
      role="group"
      aria-label="Gear Box"
      className="flex flex-col gap-2 rounded-xl border border-slate-700 bg-slate-900/80 p-2.5"
    >
      <div className="text-center text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
        Gears
      </div>
      {DRIVE_GEARS.map((gear) => {
        const meta = DRIVE_GEAR_META[gear];
        const isActive = activeGear === gear;
        const speedText = meta.speedPct > 0 ? `+${meta.speedPct}%` : `${meta.speedPct}%`;
        const activeClass =
          gear === 'R'
            ? 'border-amber-400 bg-amber-600/80 text-white shadow-md shadow-amber-900/40'
            : 'border-emerald-400 bg-emerald-600/80 text-white shadow-md shadow-emerald-900/40';

        return (
          <button
            key={gear}
            type="button"
            data-testid={`gear-btn-${gear}`}
            aria-pressed={isActive}
            disabled={disabled}
            onClick={() => onSelectGear(gear)}
            className={`flex min-h-12 items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors disabled:opacity-40 ${
              isActive
                ? activeClass
                : 'border-slate-600 bg-slate-800 text-slate-200 active:bg-slate-700'
            }`}
          >
            <span className="text-base font-bold">{meta.shortLabel}</span>
            <span className="font-mono text-xs opacity-90">{speedText}</span>
          </button>
        );
      })}
    </div>
  );
}
