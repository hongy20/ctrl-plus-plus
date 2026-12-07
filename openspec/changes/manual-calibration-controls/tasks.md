# Tasks

## 1. Core Contracts, Constants, Storage Lock Guard & State Machine

- [ ] 1.1 Add `SteeringTrimState` interface (`trimDeg`, `minTrimDeg`, `maxTrimDeg`, `rawCenterPos`, `centerPos`, `leftLimit`, `rightLimit`) to `src/core/contracts.ts` and export `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` and `SPEED_CAL_RULER_STEP_METERS = 0.01` in `src/core/constants.ts`; verify `npm run lint` passes with zero type errors.
- [ ] 1.2 Add an optional locked `beforeCommit?: () => void` guard parameter to `commitHubCalibration()` in `src/core/storage.ts`, and verify in `src/core/storage.test.ts` that `beforeCommit` runs inside `withHubLock` and aborts storage writes and `onCommitted` when it throws.
- [ ] 1.3 Update `DRIVER_ACTIONS` and `ALLOWED_ACTIONS` in `src/driver/state-machine.ts` (replace `'runSteeringCalibration'` with `'startSteeringCalibration'` in `'READY'`, `'previewSteeringCenter'` and `'saveSteeringCalibration'` in `'CALIBRATING'`, and remove `'cancelSpeedCalibration'`), and verify all state permissions in `src/driver/state-machine.test.ts`.

## 2. Two-Step Steering & Speed Calibration in Driver and Session

- [ ] 2.1 Implement `computeSteeringTrimBounds`, `SteeringCalibrationSession` (2-step homing, live `preview()` with `saving`/`previewSeq` interlock, and `save()` commanding final `GoToAbsolutePosition` + `commitHubCalibration` with `beforeCommit`), and update `SpeedCalibrationSession` (`getBoundTheoreticalMeters()` and `beforeCommit` guard) in `src/driver/calibration.ts`; verify math and state transitions in `src/driver/calibration-braking.test.ts`.
- [ ] 2.2 Wire `startSteeringCalibration()`, `previewSteeringCenter(trimDeg)`, `saveSteeringCalibration(trimDeg?)`, `isSteeringCalibrationCompleted()`, `getSteeringTrimState()`, and `getSpeedCalibrationTheoreticalMeters()` on `VehicleDriver` in `src/driver/vehicle-driver.ts` (removing `runSteeringCalibration()` and `cancelSpeedCalibration()`, and updating `attachEpochListener` to clear pending runs and exit connected `CALIBRATING` to `READY`); verify in `src/driver/vehicle-driver.test.ts` (covering mid-calibration `steeringClampRatio` tightening, `saving` vs preview interlock, and `emergencyStop`/disconnect/epoch races).
- [ ] 2.3 Update `SessionCapabilities` (`canPreviewSteeringCenter`, `canSaveSteeringCalibration`, removing `canCancelSpeedCalibration`) and `session.calibration` (`startSteering`, `previewSteeringCenter`, `saveSteering`, `isSteeringRunCompleted`, `getSteeringTrimState`, `getSpeedTheoreticalMeters`, removing `runSteering` and `cancelSpeed`) in `src/session/vehicle-session.ts`; update `src/session/vehicle-session.test.ts` and add regression scenarios in `src/__integration__/driver-lifecycle.test.ts`.

## 3. Reusable Calibration UI Components

- [ ] 3.1 Implement `createLatestCoalescer` in `src/components/latest-coalescer.ts` (max 1 in-flight write, latest-wins queue, duplicate suppression, and `cancel()`) with unit tests in `src/components/latest-coalescer.test.ts`.
- [ ] 3.2 Implement reusable `SpeedCalRuler` in `src/components/SpeedCalRuler.tsx` (importing only `src/core/*`/`src/session/*`/siblings, `0.80 m .. 1.20 m` track in `0.01 m` steps, finish-line marker, `setPointerCapture?.`, `-1 cm` / `+1 cm` / `1.00 m` buttons, live `kCal` preview, compact numeric fallback, and disabled guard) with `jsdom` tests in `src/components/SpeedCalRuler.test.tsx`.
- [ ] 3.3 Implement reusable `SteeringCalDial` in `src/components/SteeringCalDial.tsx` (top-arc `±60°` clock UI anchored at `0°` = 12 o'clock, visual knob clamped to `[minTrimDeg, maxTrimDeg]` while displaying true `trimDeg`, `setPointerCapture?.`, optimistic drag display, `-1°` / `0°` Reset / `+1°` buttons, live limits readout, no internal Save/Cancel buttons) with `jsdom` tests in `src/components/SteeringCalDial.test.tsx`.

## 4. Bench UI Integration

- [ ] 4.1 Mount `SteeringCalDial` (wired to `session.calibration.previewSteeringCenter` via `createLatestCoalescer`, enabled by `caps.canPreviewSteeringCenter`, canceling coalesced previews before `saveSteering()` and on leaving `CALIBRATING`), `Save Steering Cal` (gated by `caps.canSaveSteeringCalibration`), and `SpeedCalRuler` (resetting to `1.00 m` on `Start 1m Speed Cal` and feeding `Save Speed Cal`, with `Cancel Speed Cal` removed) inside section `3. Calibration` of `src/bench/BenchApp.tsx`, and update `src/bench/BenchApp.test.tsx`.

## 5. Verification

- [ ] 5.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`, confirming strict OpenSpec validation, zero lint/type errors (including ESLint `UI -> session/core` boundary rules), `>= 80%` test coverage, and clean Vite build.
- [ ] 5.2 Verify on physical `42124` hardware bench: run `Start Steering Cal`, adjust `SteeringCalDial` live until wheels track dead straight (`0°` reset and limit clamping behave safely, `Save Steering Cal` enables steering/driving, re-homing clears trim); run `Start 1m Speed Cal`, drag `SpeedCalRuler` to actual floor distance, save `kCal`, verify `Reset Cal` escapes `CALIBRATING` cleanly, and capture a clean debug JSON trace.

## Workflow follow-up

- Reconcile `openspec/changes/mobile-cockpit-ui` (`specs/hub-setup-views/spec.md`, `design.md`, and `tasks.md`) so `CalibrateTab` uses the Cancel-free 2-step Steering & Speed Cal flow (`Start` -> `SteeringCalDial` / `SpeedCalRuler` -> `Save`) with `createLatestCoalescer` before applying `mobile-cockpit-ui`.
