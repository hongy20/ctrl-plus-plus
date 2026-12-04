# Tasks

## 1. Mobile Lifecycle & Shared Driver Hooks

- [ ] 1.1 Implement `src/lifecycle/mobile-guards.ts` for Screen Wake Lock acquisition/re-acquisition on `visibilitychange` and background/pagehide fail-safe: invoke `driver.emergencyStop()` immediately, then call `driver.disconnect()` once the stop settles, rejects, or exceeds the `1500` ms (`3 * GATT_WRITE_TIMEOUT_MS`) overall stop deadline. Write unit tests in `tests/mobile-guards.test.ts` verifying wake lock, re-acquisition, stop-before-disconnect ordering, and deadline/rejection fallback. Verify `npm test -- --coverage.enabled=false tests/mobile-guards.test.ts` passes.
- [ ] 1.2 Implement `src/hooks/use-vehicle-driver.ts` (driver state subscription, throttled speed `m/s` and Hub temperature `°C` readouts, command coalescing utility) and `src/hooks/use-tilt-control.ts` (permission request, baseline capture, portrait/landscape axis mapping, deadzone normalization). Write unit tests in `tests/ui-hooks.test.ts` covering coalescing, speed/temp formatting, and portrait/landscape tilt math. Verify `npm test -- --coverage.enabled=false tests/ui-hooks.test.ts` passes.

## 2. Reusable Shell & Touch Components

- [ ] 2.1 Implement `src/components/TopBar.tsx` (LED swatch, Hub nickname, driver state badge, Battery `%` warning `< LOW_BATTERY_WARNING_PCT`, Temperature `°C`, E-STOP / Resume button) and `src/components/TouchPad.tsx` (pointer-captured vertical/horizontal multi-touch pad with spring-return support). Write component tests in `tests/touch-pad-topbar.test.tsx` verifying independent multi-touch pointer IDs, spring-return snap-back, and TopBar safety states. Verify `npm test -- --coverage.enabled=false tests/touch-pad-topbar.test.tsx` passes.

## 3. Setup, Calibration & Debug Views

- [ ] 3.1 Implement `src/components/ConnectTab.tsx` (WebBLE unsupported banner, connect/disconnect, nickname editing, 10-color LED picker updating storage and hub, profile summary with "Tweak / Calibrate" CTA, and Remembered Hubs reset/forget actions). Write component tests in `tests/connect-tab.test.tsx` verifying all `Connect` flows. Verify `npm test -- --coverage.enabled=false tests/connect-tab.test.tsx` passes.
- [ ] 3.2 Implement `src/components/CalibrateTab.tsx` (preset selector, Auto-Calibrate Steering, 2-step 1m Speed Calibration with `Start Run`, `Cancel Run`, and `Save Measured (m)`, plus validated parameter inputs) and `src/components/DebugTab.tsx` (actuators gated by calibration/state/battery, live encoder telemetry, Hub Properties & Attached I/O inspector). Write component tests in `tests/calibrate-debug-tabs.test.tsx`. Verify `npm test -- --coverage.enabled=false tests/calibrate-debug-tabs.test.tsx` passes.

## 4. Drive Cockpit HUD & SPA Shell Integration

- [ ] 4.1 Implement `src/components/DriveTab.tsx` integrating live gauges, session steering-readiness (`isSteeringReady()`) guidance, two-thumb `TouchPad` steering + throttle, Cruise Hold toggle, Tilt mode with Re-Center button and stop-on-exit, Tap-vs-Hold progressive Brake in both modes, and unmount/tab-switch cleanup (canceling queued commands and braking when Cruise Hold is OFF or Tilt is active). Write component tests in `tests/drive-tab.test.tsx`. Verify `npm test -- --coverage.enabled=false tests/drive-tab.test.tsx` passes.
- [ ] 4.2 Implement `src/App.tsx`, `src/main.tsx`, and `src/index.css` wiring the 4-tab SPA shell, shared `VehicleDriver` lifecycle (`src/main.tsx` constructs `WebBleHubAdapter` + `VehicleDriver` and passes `driver` to `<App driver={driver} />`, keeping `src/App.tsx` within the ESLint UI import boundary), low-battery cutoff alert, and dismissible unexpected-disconnect banner. Write shell integration tests in `tests/app-shell.test.tsx` verifying tab switching preserves connection, global banners, and E-STOP flow. Verify `npm test -- --coverage.enabled=false tests/app-shell.test.tsx` passes.
- [ ] 4.3 Write end-to-end UI integration tests in `tests/integration/cockpit-flows.test.tsx` rendering `<App driver={new VehicleDriver(mockAdapter)} />` with real `catalog`, `storage`, `lwp/codec`, and `VehicleDriver` (mocking only the BLE boundary via `MockHubAdapter`) covering connect, LED update, steering & speed calibration, two-thumb drive, tilt, progressive braking, E-STOP, and unexpected disconnect recovery. Verify `npm test -- --coverage.enabled=false tests/integration/cockpit-flows.test.tsx` passes.

## 5. Full Verification

- [ ] 5.1 Run `npm run lint && npm test && npm run build`, confirming zero lint/type errors (including ESLint import boundary rules), >= 80% test coverage, and clean Vite PWA build.
