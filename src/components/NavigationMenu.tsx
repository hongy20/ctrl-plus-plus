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
    description: '3-step driving wizard & cockpit',
  },
  {
    route: 'bench',
    label: 'Hardware Bench',
    description: 'Diagnostics & raw BLE logging',
  },
  {
    route: 'motion',
    label: 'Motion Lab',
    description: 'Offline tilt, gearbox & brake lab',
  },
] as const satisfies ReadonlyArray<{
  route: AppRoute;
  label: string;
  description: string;
}>;

/**
 * Top-right sandwich navigation drawer listing Vehicle Control, Hardware Bench, and Motion Lab
 * without exposing URL hash/path strings. Uses a symmetric inline SVG icon for exact vertical centering.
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
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="flex h-10 w-10 items-center justify-center rounded-xl border text-slate-100 shadow transition hover:brightness-115"
      >
        <svg
          viewBox="0 0 24 24"
          data-testid="nav-menu-icon"
          aria-hidden="true"
          className="h-5 w-5"
        >
          <line x1="4" y1="6" x2="20" y2="6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="4" y1="18" x2="20" y2="18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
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
            style={{
              backgroundColor: 'var(--theme-surface-elevated, #0c2836)',
              borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
            }}
            className="absolute top-12 right-0 z-40 w-64 space-y-1.5 rounded-2xl border p-2.5 shadow-2xl"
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
                          borderColor: 'var(--theme-accent-border, rgba(34, 211, 238, 0.72))',
                          backgroundColor: 'var(--theme-accent-soft, rgba(34, 211, 238, 0.16))',
                          color: 'var(--theme-accent-text, #cffafe)',
                        }
                      : {
                          backgroundColor: 'var(--theme-surface, #071c26)',
                          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
                        }
                  }
                  className={`flex w-full flex-col rounded-xl border px-3 py-2 text-left transition ${
                    active ? '' : 'text-slate-100 hover:brightness-115'
                  }`}
                >
                  <span className="text-sm font-bold">{item.label}</span>
                  <span
                    style={{ color: active ? undefined : 'var(--theme-text-muted, #94becb)' }}
                    className={`text-xs ${active ? 'opacity-85' : ''}`}
                  >
                    {item.description}
                  </span>
                </button>
              );
            })}
            <p
              style={{
                borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
                color: 'var(--theme-text-muted, #94becb)',
              }}
              className="border-t px-2 pt-2 text-[11px]"
            >
              Switching views disconnects any active Bluetooth hub session.
            </p>
          </nav>
        </>
      )}
    </div>
  );
}
