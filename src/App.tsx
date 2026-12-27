import { useCallback, useEffect, useRef, useState } from 'react';
import { BenchApp } from './bench/BenchApp.tsx';
import { MotionLab } from './bench/MotionLab.tsx';
import { CalibrateStep } from './components/CalibrateStep.tsx';
import { ConnectStep } from './components/ConnectStep.tsx';
import { CopyLogsButton } from './components/CopyLogsButton.tsx';
import { DriveStep } from './components/DriveStep.tsx';
import { NavigationMenu, type AppRoute } from './components/NavigationMenu.tsx';
import { installMobileLifecycleGuards } from './lifecycle/mobile-guards.ts';
import type { VehicleSession } from './session/vehicle-session.ts';

export interface AppProps {
  session: VehicleSession;
}

const ROUTE_HASH = {
  control: '#/',
  bench: '#/bench',
  motion: '#/motion',
} as const satisfies Record<AppRoute, string>;

function parseHashRoute(hash: string): AppRoute {
  if (hash === '#/bench') return 'bench';
  if (hash === '#/motion') return 'motion';
  return 'control';
}

/**
 * Top-level application shell managing hash routing (#/, #/bench, #/motion),
 * BLE disconnect + debug logging policy on route switch, mobile lifecycle guards,
 * top-right sandwich menu visibility, and the 3-step Vehicle Control wizard.
 */
export function App({ session }: AppProps) {
  const [, setTick] = useState(0);
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute(window.location.hash));
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [step3Started, setStep3Started] = useState(false);
  const [controlResetKey, setControlResetKey] = useState(0);

  const activeRouteRef = useRef<AppRoute>(parseHashRoute(window.location.hash));
  const silentExitRef = useRef<(() => Promise<void>) | null>(null);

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
      // Temporary bench debugging: keep logging ON for #/ and #/bench, OFF for #/motion.
      session.debugLog.setEnabled(nextRoute === 'control' || nextRoute === 'bench');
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

    const initialRoute = parseHashRoute(window.location.hash);
    activeRouteRef.current = initialRoute;
    session.debugLog.setEnabled(initialRoute === 'control' || initialRoute === 'bench');
    setRoute(initialRoute);

    const onHashChange = () => {
      applyRouteTransition(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);

    return () => {
      window.removeEventListener('hashchange', onHashChange);
      uninstallLifecycleGuards();
      unsubSession();
      unsubLog();
    };
  }, [session, applyRouteTransition]);

  const navigateTo = useCallback(
    (targetRoute: AppRoute) => {
      const targetHash = ROUTE_HASH[targetRoute];
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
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
    <div className="flex min-h-dvh flex-col bg-slate-950 text-slate-100">
      {!hideMenuForCockpit && (
        <div className="pointer-events-none fixed top-3 right-3 z-30">
          <div className="pointer-events-auto">
            <NavigationMenu currentRoute={route} onNavigate={navigateTo} />
          </div>
        </div>
      )}

      {route === 'bench' && <BenchApp session={session} manageLifecycleGuards={false} />}

      {route === 'motion' && (
        <main className="mx-auto w-full max-w-2xl p-4 pt-14 text-slate-100">
          <MotionLab />
        </main>
      )}

      {route === 'control' && (
        <main key={controlResetKey} className="flex flex-1 flex-col pt-10">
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
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-rose-500/80 bg-slate-900 p-5 text-center shadow-2xl">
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
              className="w-full rounded-xl bg-sky-500 px-5 py-3 text-base font-extrabold text-slate-950 hover:bg-sky-400"
            >
              Restart
            </button>
            <CopyLogsButton session={session} testId="fault-copy-logs-btn" route="control-fault" />
          </div>
        </div>
      )}
    </div>
  );
}
