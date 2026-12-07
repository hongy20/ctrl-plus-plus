# Tasks

## 1. Core Contracts, Constants & State Machine

- [ ] 1.1 Add `SteeringTrimState` interface (`trimDeg`, `minTrimDeg`, `maxTrimDeg`, `rawCenterPos`, `centerPos`, `leftLimit`, `rightLimit`) to `src/core/contracts.ts` and export `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` and `SPEED_CAL_RULER_STEP_METERS = 0.01` in `src/core/constants.ts`; verify `npm run lint` passes with zero type errors.
- [ ] 1.2 Add `'setSteeringCenterTrim'` to `DRIVER_ACTIONS` in `src/driver/state-machine.ts` permitted exclusively in `'READY'`, and add assertions in `src/driver/state-machine.test.ts` verifying `canPerformAction(state, 'setSteeringCenterTrim')` across all `DRIVER_STATES`.

## 2. Driver & Session Steering Trim and Speed Preview

- [ ] 2.1 Implement pure `computeSteeringTrimBounds` and `getBoundTheoreticalMeters()` on `SpeedCalibrationSession` in `src/driver/calibration.ts` (including polarity-aware bounds strictly inside `(leftLimit, rightLimit)` and clamped by `steeringClampRatio`), and verify boundary math with unit tests in `src/driver/calibration-braking.test.ts`.
- [ ] 2.2 Add an optional locked `beforeCommit?: () => void` guard parameter to `commitHubCalibration()` in `src/core/storage.ts` (verified inside `withHubLock` in `src/core/storage.test.ts` so throwing aborts the write and skips `onCommitted`), and implement `setSteeringCenterTrim(trimDeg)`, `getSteeringTrimState()`, and `getSpeedCalibrationTheoreticalMeters()` on `VehicleDriver` in `src/driver/vehicle-driver.ts` (live `GoToAbsolutePosition` command, `beforeCommit` re-checking `READY`/`steeringReady`/`!disconnecting`/`adapter.isConnected()`/`commandEpoch`/`steeringTrimSeq` inside the lock, asymmetric fixed-stop `commitHubCalibration`, and session-only reset on reconnect/re-homing); verify with unit tests in `src/driver/vehicle-driver.test.ts` including mid-session `steeringClampRatio` tightening (`trimDeg` reports actual offset while new commands enforce tightened bounds).
- [ ] 2.3 Expose `canAdjustSteeringCenter` on `SessionCapabilities` plus `setSteeringCenterTrim`, `getSteeringTrimState`, and `getSpeedTheoreticalMeters` on `session.calibration` in `src/session/vehicle-session.ts`; add unit tests in `src/session/vehicle-session.test.ts` and integration regression scenarios in `src/__integration__/driver-lifecycle.test.ts` covering live trim, asymmetric `setSteering()`, out-of-bounds rejection, `EMERGENCY_STOP`/disconnect race safety, and re-homing reset.

## 3. Reusable Calibration UI Components

- [ ] 3.1 Implement `createLatestCoalescer` in `src/components/latest-coalescer.ts` (max 1 in-flight write, latest-wins queue, duplicate suppression, and `cancel()`) with unit tests in `src/components/latest-coalescer.test.ts`.
- [ ] 3.2 Implement reusable `SpeedCalRuler` in `src/components/SpeedCalRuler.tsx` (importing only `src/core/*`/`src/session/*`/siblings, `0.80 m .. 1.20 m` track in `0.01 m` steps, finish-line marker, `setPointerCapture?.`, `-1 cm` / `+1 cm` / `1.00 m` buttons, live `kCal` preview, compact numeric fallback, and disabled guard) with `jsdom` tests in `src/components/SpeedCalRuler.test.tsx`.
- [ ] 3.3 Implement reusable `SteeringCalDial` in `src/components/SteeringCalDial.tsx` (top-arc `±60°` clock UI anchored at `0°` = 12 o'clock, proportional `[minTrimDeg, maxTrimDeg]` clamping, `setPointerCapture?.`, optimistic drag display, `-1°` / `0°` Reset / `+1°` buttons, live trim/limits readout, no Save/Cancel buttons) with `jsdom` tests in `src/components/SteeringCalDial.test.tsx`.

## 4. Bench UI Integration

- [ ] 4.1 Mount `SteeringCalDial` (wired to `session.calibration.setSteeringCenterTrim` through `createLatestCoalescer`, enabled by `caps.canAdjustSteeringCenter`, canceling pending trims on leaving `READY`) and `SpeedCalRuler` (resetting to `1.00 m` on `Start 1m Speed Cal` and feeding `Save Speed Cal`) inside section `3. Calibration` of `src/bench/BenchApp.tsx`, and update `src/bench/BenchApp.test.tsx` to cover live steering trim and ruler-based speed calibration.

## 5. Verification

- [ ] 5.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`, confirming strict OpenSpec validation, zero lint/type errors (including ESLint `UI -> session/core` boundary rules), `>= 80%` test coverage, and clean Vite build.
- [ ] 5.2 Verify on physical `42124` hardware bench: after `Run Steering Cal`, adjust `SteeringCalDial` live without Save/Cancel buttons until wheels track dead straight (`0°` reset and limit clamping behave safely, re-homing clears trim); run `Start 1m Speed Cal`, drag `SpeedCalRuler` to actual floor distance, save `kCal`, and capture a clean debug JSON trace.

## Workflow follow-up

- Reconcile `openspec/changes/mobile-cockpit-ui` (`specs/hub-setup-views/spec.md`, `design.md`, and `tasks.md`) so `CalibrateTab` reuses `SpeedCalRuler`, `SteeringCalDial`, and `createLatestCoalescer` before applying `mobile-cockpit-ui`.
