# Tasks

## 1. Mobile Lifecycle & Shared Session Hooks

- [ ] 1.1 Implement `src/lifecycle/mobile-guards.ts` for Screen Wake Lock acquisition/re-acquisition on `visibilitychange` and background/pagehide fail-safe: invoke `session.drive.emergencyStop()` immediately, then call `session.hub.disconnect()` once the stop settles, rejects, or exceeds `LIFECYCLE_STOP_TIMEOUT_MS` (`1500` ms). Add co-located `src/lifecycle/mobile-guards.test.ts`.
- [ ] 1.2 Implement `src/hooks/use-vehicle-session.ts` (session state & capability subscription, throttled speed `m/s` and Hub temperature `°C` readouts, command coalescing utility) and `src/hooks/use-tilt-control.ts` (permission request, baseline capture, portrait/landscape axis mapping, deadzone normalization), plus co-located `src/hooks/use-vehicle-session.test.ts` and `src/hooks/use-tilt-control.test.ts`.

## 2. Reusable Shell & Touch Components

- [ ] 2.1 Implement `src/components/TopBar.tsx` and `src/components/TouchPad.tsx` using `VehicleSession` capabilities, plus co-located `src/components/TopBar.test.tsx` and `src/components/TouchPad.test.tsx`.

## 3. Setup, Calibration & Debug Views

- [ ] 3.1 Implement `src/components/ConnectTab.tsx` (using `session.hub` including `setLed`, nickname edit, remembered hubs) and co-located `src/components/ConnectTab.test.tsx`.
- [ ] 3.2 Implement `src/components/CalibrateTab.tsx` (using `session.calibration` + parameter overrides) and `src/components/DebugTab.tsx` (using `session.drive`, `session.hub`, and `session.debugLog` toggle/JSON export), plus co-located `src/components/CalibrateTab.test.tsx` and `src/components/DebugTab.test.tsx`.

## 4. Drive Cockpit HUD & SPA Shell Integration

- [ ] 4.1 Implement `src/components/DriveTab.tsx` (using `session.drive` and `session.getCapabilities()`) and co-located `src/components/DriveTab.test.tsx`.
- [ ] 4.2 Implement `src/App.tsx`, update `src/main.tsx` (replacing `BenchApp` with `<App session={session} />`), and write `src/App.test.tsx`.
- [ ] 4.3 Write end-to-end UI integration tests in `src/__integration__/cockpit-flows.test.tsx` rendering `<App session={session} />` with real `catalog`, `storage`, `lwp/codec`, `VehicleDriver`, and `VehicleSession` against `MockHubAdapter` (plus `replayRxTrace` regressions).

## 5. Full Verification

- [ ] 5.1 Run `npm run lint && npm test && npm run build`, confirming zero lint/type errors (including ESLint `UI → session/core` boundary rules), `>= 80%` test coverage, and clean Vite PWA build.
