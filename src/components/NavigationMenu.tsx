import { useState } from 'react';

export const APP_ROUTES = ['control', 'bench', 'motion'] as const;
export type AppRoute = (typeof APP_ROUTES)[number];

export interface NavigationMenuProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
}

const ROUTE_ITEMS = [
  {
    route: 'control',
    label: 'Vehicle Control',
    hash: '#/',
    description: '3-step driving wizard & cockpit',
  },
  {
    route: 'bench',
    label: 'Hardware Bench',
    hash: '#/bench',
    description: 'Diagnostics & raw BLE logging',
  },
  {
    route: 'motion',
    label: 'Motion Lab',
    hash: '#/motion',
    description: 'Offline tilt, gearbox & brake lab',
  },
] as const satisfies ReadonlyArray<{
  route: AppRoute;
  label: string;
  hash: string;
  description: string;
}>;

/**
 * Top-right sandwich navigation drawer listing Vehicle Control, Hardware Bench, and Motion Lab.
 * Shown outside active Step 3 driving sessions.
 */
export function NavigationMenu({ currentRoute, onNavigate }: NavigationMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative z-30">
      <button
        type="button"
        data-testid="nav-menu-button"
        aria-label="Open navigation menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-900/90 text-lg font-bold text-slate-100 shadow hover:bg-slate-800"
      >
        ☰
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 cursor-default bg-slate-950/50"
          />
          <nav
            data-testid="nav-menu-drawer"
            aria-label="Main navigation"
            className="absolute top-12 right-0 z-40 w-64 space-y-1.5 rounded-2xl border border-slate-700 bg-slate-900 p-2.5 shadow-2xl"
          >
            {ROUTE_ITEMS.map((item) => {
              const active = currentRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  data-testid={`nav-link-${item.route}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setOpen(false);
                    onNavigate(item.route);
                  }}
                  style={
                    active
                      ? {
                          borderColor: 'var(--theme-accent-border, rgba(56, 189, 248, 0.72))',
                          backgroundColor: 'var(--theme-accent-soft, rgba(14, 165, 233, 0.16))',
                          color: 'var(--theme-accent-text, #e0f2fe)',
                        }
                      : undefined
                  }
                  className={`flex w-full flex-col rounded-xl border px-3 py-2 text-left transition ${
                    active
                      ? ''
                      : 'border-slate-800 bg-slate-950/60 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center justify-between text-sm font-bold">
                    <span>{item.label}</span>
                    <span className="font-mono text-xs text-slate-400">{item.hash}</span>
                  </span>
                  <span className="text-xs text-slate-400">{item.description}</span>
                </button>
              );
            })}
            <p className="border-t border-slate-800 px-2 pt-2 text-[11px] text-slate-400">
              Switching views disconnects any active Bluetooth hub session.
            </p>
          </nav>
        </>
      )}
    </div>
  );
}
