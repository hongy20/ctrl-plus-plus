import { useCallback, useEffect, useRef, useState } from 'react';
import { BenchApp } from './bench/BenchApp.tsx';
import { MotionLab } from './bench/MotionLab.tsx';
import { CalibrateStep } from './components/CalibrateStep.tsx';
import { ConnectStep } from './components/ConnectStep.tsx';
import { DriveStep } from './components/DriveStep.tsx';
import { NavigationMenu, type AppRoute } from './components/NavigationMenu.tsx';
import type { HubLedColor } from './core/contracts.ts';
import { LED_THEMES, getLedThemeCssVars, getLedThemeStyle } from './core/led-theme.ts';
import { installMobileLifecycleGuards } from './lifecycle/mobile-guards.ts';
import type { VehicleSession } from './session/vehicle-session.ts';

export interface AppProps {
  session: VehicleSession;
}

const WIZARD_STEPS = [
  { step: 1, label: 'Connect' },
  { step: 2, label: 'Calibrate' },
  { step: 3, label: 'Drive' },
] as const;

function resolveRoutePrefix(pathname: string, baseUrl = import.meta.env.BASE_URL): string {
  const normBase = (baseUrl || '/').replace(/\/+$/, '');
  return normBase && (pathname === normBase || pathname.startsWith(`${normBase}/`))
    ? normBase
    : '';
}

function parsePathRoute(pathname: string, baseUrl = import.meta.env.BASE_URL): AppRoute {
  const prefix = resolveRoutePrefix(pathname, baseUrl);
  const relative = (prefix ? pathname.slice(prefix.length) : pathname).replace(/\/+$/, '');
  if (relative === '/bench') return 'bench';
  if (relative === '/motion') return 'motion';
  return 'control';
}

function buildRoutePath(
  targetRoute: AppRoute,
  pathname: string,
  baseUrl = import.meta.env.BASE_URL,
): string {
  const prefix = resolveRoutePrefix(pathname, baseUrl);
  if (targetRoute === 'bench') return `${prefix}/bench`;
  if (targetRoute === 'motion') return `${prefix}/motion`;
  return `${prefix}/`;
}

/**
 * Top-level application shell managing clean History API path routing (/, /bench, /motion),
 * app-wide 10-color Hub LED theming (backgrounds, surfaces, header, borders, tracks, accents,
 * and browser theme-color), top-left Ctrl++ brand header + inline progress-dot stepper alongside
 * the top-right sandwich menu, BLE disconnect on route switch, mobile lifecycle guards,
 * and the 3-step Vehicle Control wizard.
 */
export function App({ session }: AppProps) {
  const [, setTick] = useState(0);
  const [route, setRoute] = useState<AppRoute>(() => parsePathRoute(window.location.pathname));
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [step3Started, setStep3Started] = useState(false);
  const [controlResetKey, setControlResetKey] = useState(0);
  const [themeLed, setThemeLed] = useState<HubLedColor>(
    () => session.hub.getProfile()?.ledColor ?? 'cyan',
  );

  const activeRouteRef = useRef<AppRoute>(parsePathRoute(window.location.pathname));
  const silentExitRef = useRef<(() => Promise<void>) | null>(null);

  const profileLed = session.hub.getProfile()?.ledColor;
  const activeThemeLed: HubLedColor = profileLed ?? themeLed;

  useEffect(() => {
    if (profileLed && profileLed !== themeLed) {
      setThemeLed(profileLed);
    }
  }, [profileLed, themeLed]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const rootEl = document.documentElement;
    rootEl.setAttribute('data-led-theme', activeThemeLed);
    const cssVars = getLedThemeCssVars(activeThemeLed);
    for (const [key, value] of Object.entries(cssVars)) {
      rootEl.style.setProperty(key, value);
    }
    const bgHex = LED_THEMES[activeThemeLed].bg;
    document.body.style.backgroundColor = bgHex;
    let themeMeta = document.querySelector('meta[name="theme-color"]');
    if (!themeMeta) {
      themeMeta = document.createElement('meta');
      themeMeta.setAttribute('name', 'theme-color');
      document.head.appendChild(themeMeta);
    }
    themeMeta.setAttribute('content', bgHex);
  }, [activeThemeLed]);

  const applyRouteTransition = useCallback(
    (nextRoute: AppRoute) => {
      if (nextRoute === activeRouteRef.current) {
        return;
      }
      activeRouteRef.current = nextRoute;
      void silentExitRef.current?.();
      if (session.getState() !== 'DISCONNECTED') {
        void session.hub.disconnect().catch(() => undefined);
      }
      session.hub.clearUnexpectedDisconnect();
      session.debugLog.setEnabled(nextRoute === 'bench');
      setWizardStep(1);
      setStep3Started(false);
      setControlResetKey((k) => k + 1);
      setRoute(nextRoute);
    },
    [session],
  );

  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const unsubSession = session.subscribe(bump);
    const unsubLog = session.debugLog.subscribe(bump);
    const uninstallLifecycleGuards = installMobileLifecycleGuards(session);

    const initialRoute = parsePathRoute(window.location.pathname);
    activeRouteRef.current = initialRoute;
    session.debugLog.setEnabled(initialRoute === 'bench');
    setRoute(initialRoute);

    const onPopState = () => {
      applyRouteTransition(parsePathRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      window.removeEventListener('popstate', onPopState);
      uninstallLifecycleGuards();
      unsubSession();
      unsubLog();
    };
  }, [session, applyRouteTransition]);

  const navigateTo = useCallback(
    (targetRoute: AppRoute) => {
      const targetPath = buildRoutePath(targetRoute, window.location.pathname);
      if (window.location.pathname !== targetPath || window.location.hash !== '') {
        window.history.pushState(null, '', targetPath);
      }
      applyRouteTransition(targetRoute);
    },
    [applyRouteTransition],
  );

  const handleRegisterSilentExit = useCallback((exitFn: (() => Promise<void>) | null) => {
    silentExitRef.current = exitFn;
  }, []);

  const state = session.getState();
  const lowBatteryCutoff = session.drive.isLowBatteryCutoff();
  const hasUnrecoverableFault =
    route === 'control' && wizardStep > 1 && (state === 'DISCONNECTED' || lowBatteryCutoff);
  const hideMenuForCockpit = route === 'control' && wizardStep === 3 && step3Started;
  const currentStepMeta = WIZARD_STEPS[wizardStep - 1];

  const handleCockpitExit = () => {
    void silentExitRef.current?.();
    setStep3Started(false);
    setWizardStep(1);
    setControlResetKey((k) => k + 1);
    session.hub.clearUnexpectedDisconnect();
    if (session.getState() !== 'DISCONNECTED') {
      void session.hub.disconnect().catch(() => undefined);
    }
  };

  const handleFaultRestart = () => {
    void silentExitRef.current?.();
    session.hub.clearUnexpectedDisconnect();
    setStep3Started(false);
    setWizardStep(1);
    setControlResetKey((k) => k + 1);
  };

  return (
    <div
      data-led-theme={activeThemeLed}
      style={{
        ...getLedThemeStyle(activeThemeLed),
        backgroundColor: 'var(--theme-bg)',
        backgroundImage:
          'radial-gradient(ellipse 80% 45% at 50% 0%, var(--theme-surface-glow), transparent 72%)',
      }}
      className="flex min-h-dvh flex-col text-slate-100 transition-colors"
    >
      {!hideMenuForCockpit && (
        <header
          data-testid="app-top-header"
          style={{
            backgroundColor: 'var(--theme-header-bg)',
            borderColor: 'var(--theme-border-subtle)',
          }}
          className="fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between gap-2 border-b px-3 backdrop-blur-md transition-colors"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              data-testid="app-header-brand"
              style={{ color: 'var(--theme-accent)' }}
              className="shrink-0 text-lg font-black tracking-tight"
            >
              Ctrl++
            </span>
            {route === 'control' && (
              <div
                data-testid="wizard-stepper"
                data-step={wizardStep}
                aria-label={`Step ${wizardStep} of 3: ${currentStepMeta.label}`}
                className="flex min-w-0 items-center gap-1.5 text-xs"
              >
                {WIZARD_STEPS.map((item, idx) => {
                  const completed = item.step < wizardStep;
                  const active = item.step === wizardStep;
                  return (
                    <div key={item.step} className="flex items-center gap-1.5">
                      {idx > 0 && (
                        <span
                          aria-hidden="true"
                          style={{
                            backgroundColor:
                              item.step <= wizardStep
                                ? 'var(--theme-accent)'
                                : 'var(--theme-border-subtle)',
                          }}
                          className="h-0.5 w-4 rounded-full transition-colors"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--theme-accent)',
                                boxShadow: '0 0 8px var(--theme-accent-glow)',
                              }
                            : completed
                              ? {
                                  backgroundColor: 'var(--theme-accent)',
                                  opacity: 0.75,
                                }
                              : {
                                  backgroundColor: 'var(--theme-track)',
                                  borderColor: 'var(--theme-border-subtle)',
                                }
                        }
                        className={`h-2.5 w-2.5 shrink-0 rounded-full transition-colors ${
                          active ? 'ring-2 ring-white/25' : completed ? '' : 'border'
                        }`}
                      />
                    </div>
                  );
                })}
                <span className="ml-1 truncate font-semibold text-slate-200">
                  {currentStepMeta.label}
                </span>
              </div>
            )}
          </div>
          <NavigationMenu currentRoute={route} onNavigate={navigateTo} />
        </header>
      )}

      {route === 'bench' && (
        <div className="pt-16">
          <BenchApp session={session} manageLifecycleGuards={false} />
        </div>
      )}

      {route === 'motion' && (
        <main className="mx-auto w-full max-w-2xl p-4 pt-16 text-slate-100">
          <MotionLab />
        </main>
      )}

      {route === 'control' && (
        <main key={controlResetKey} className="flex flex-1 flex-col pt-16">
          {wizardStep === 1 && (
            <ConnectStep session={session} onNext={() => setWizardStep(2)} />
          )}
          {wizardStep === 2 && (
            <CalibrateStep
              session={session}
              onBack={() => setWizardStep(1)}
              onNext={() => {
                setStep3Started(false);
                setWizardStep(3);
              }}
            />
          )}
          {wizardStep === 3 && (
            <DriveStep
              session={session}
              sessionStarted={step3Started}
              onSessionStartedChange={setStep3Started}
              onExit={handleCockpitExit}
              onRegisterSilentExit={handleRegisterSilentExit}
            />
          )}
        </main>
      )}

      {hasUnrecoverableFault && (
        <div
          data-testid="fault-overlay"
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/92 p-4 backdrop-blur-sm"
        >
          <div
            style={{ backgroundColor: 'var(--theme-surface-elevated)' }}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-rose-500/80 p-5 text-center shadow-2xl"
          >
            <h2 className="text-lg font-black text-rose-300">
              {lowBatteryCutoff ? 'Low Battery Cutoff' : 'Connection Lost'}
            </h2>
            <p className="text-xs leading-relaxed text-slate-300">
              {lowBatteryCutoff
                ? 'Battery dropped below 10%. Motors are locked for safety. Restart to check chemistry or replace batteries.'
                : 'Bluetooth connection to the hub was lost and motors were stopped.'}
            </p>
            <button
              type="button"
              data-testid="fault-restart-btn"
              onClick={handleFaultRestart}
              style={{
                backgroundColor: 'var(--theme-accent)',
                color: 'var(--theme-on-accent)',
              }}
              className="w-full rounded-xl px-5 py-3 text-base font-extrabold transition hover:brightness-110"
            >
              Restart
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
