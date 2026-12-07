# Proposal

## Why

Physical `42124` testing shows that after steering auto-homing, the front wheels sometimes do not point dead straight due to linkage backlash or asymmetric mechanical-stop flex. Rather than adding more complexity to auto-homing, steering calibration should follow the exact same **Start -> Visual Adjust -> Save** flow inside `CALIBRATING` as 1m speed calibration, allowing live manual steering center adjustment while watching the wheels before saving.

Speed calibration also currently uses a bare numeric `<input>` for measured distance, which is awkward on a phone beside the vehicle. Replacing both steps with reusable pointer-captured UI controls (`SteeringCalDial` and `SpeedCalRuler`) and removing unnecessary Cancel buttons gives a uniform, race-free flow in `BenchApp` today and direct reuse in `mobile-cockpit-ui`.

## What Changes

- **BREAKING (internal API)**: Replace 1-step `runSteeringCalibration()` / `session.calibration.runSteering()` with a Cancel-free 2-step `CALIBRATING` flow: `startSteeringCalibration()` (`startSteering()`), live `previewSteeringCenter(trimDeg)` (`previewSteeringCenter()`), and `saveSteeringCalibration(trimDeg?)` (`saveSteering()`). Auto-homed `leftLimit` and `rightLimit` stay fixed as asymmetric stops, trim bounds clamp strictly inside the hub's clamped left/right steering range `(leftLimit, rightLimit)`, and trim remains session-only (cleared on reconnect or next `startSteeringCalibration()`).
- **BREAKING (internal API)**: Remove `cancelSpeedCalibration()`, `session.calibration.cancelSpeed()`, `canCancelSpeedCalibration`, and the `Cancel Speed Cal` button so both Steering Cal and 1m Speed Cal share the identical Cancel-free **Start -> Visual Adjust -> Save** flow inside `CALIBRATING`. `emergencyStop()` (`E-STOP`), `disconnect()`, and hub calibration epoch rotations (`Reset Cal`, `forgetHub`, preset or tire-diameter updates) cleanly abort/clear pending runs and exit `CALIBRATING` so the driver cannot get stuck.
- Extend `commitHubCalibration()` (`src/core/storage.ts`) with an optional locked `beforeCommit?: () => void` guard executed inside `withHubLock` right before writing, used by both `saveSteeringCalibration()` and `saveSpeedCalibration()`.
- Update `SessionCapabilities` to expose `canPreviewSteeringCenter` and `canSaveSteeringCalibration` (removing `canCancelSpeedCalibration`), and expose `startSteering`, `previewSteeringCenter`, `saveSteering`, `isSteeringRunCompleted`, `getSteeringTrimState`, and `getSpeedTheoreticalMeters` on `session.calibration`.
- Add `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` and `SPEED_CAL_RULER_STEP_METERS = 0.01` in `src/core/constants.ts`, plus `SteeringTrimState` in `src/core/contracts.ts`.
- Add reusable calibration UI primitives under `src/components/` (`SpeedCalRuler`, `SteeringCalDial`, `createLatestCoalescer`) importing only `src/session/*` and `src/core/*`, and wire both into `src/bench/BenchApp.tsx` section `3. Calibration` (`Start Steering Cal` + `SteeringCalDial` + `Save Steering Cal`; `Start 1m Speed Cal` + `SpeedCalRuler` + `Save Speed Cal`; `Reset Cal`).

## Capabilities

### New Capabilities

- `calibration-ui-controls`: Reusable pointer-captured `SpeedCalRuler`, `SteeringCalDial`, and `createLatestCoalescer` calibration UI primitives under `src/components/` plus ruler range constants.

### Modified Capabilities

- `vehicle-calibration`: Unify steering and speed calibration into a Cancel-free 2-step `CALIBRATING` flow (`startSteeringCalibration`, `previewSteeringCenter`, `saveSteeringCalibration`, `getSteeringTrimState`, `saveSpeedCalibration`, `getSpeedCalibrationTheoreticalMeters`) with asymmetric fixed stops and locked `beforeCommit` guards.
- `vehicle-driver`: Replace `runSteeringCalibration` with `startSteeringCalibration`, `previewSteeringCenter`, and `saveSteeringCalibration`, remove `cancelSpeedCalibration`, and update runtime/cutoff/disconnect steering calibration references.
- `vehicle-session`: Expose `canPreviewSteeringCenter` and `canSaveSteeringCalibration` (removing `canCancelSpeedCalibration`) and 2-step steering/speed calibration helpers on `session.calibration`.
- `bench-test-ui`: Mount reusable `SteeringCalDial` + `Save Steering Cal` and `SpeedCalRuler` + `Save Speed Cal` in `BenchApp` section `3. Calibration`, removing `Cancel Speed Cal`.

## Impact

- **Code**: `src/core/contracts.ts`, `src/core/constants.ts`, `src/core/storage.ts`, `src/driver/state-machine.ts`, `src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`, `src/components/latest-coalescer.ts`, `src/components/SpeedCalRuler.tsx`, `src/components/SteeringCalDial.tsx`, `src/bench/BenchApp.tsx`.
- **Tests**: Co-located unit/component tests (`src/core/storage.test.ts`, `src/driver/state-machine.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/components/latest-coalescer.test.ts`, `src/components/SpeedCalRuler.test.tsx`, `src/components/SteeringCalDial.test.tsx`, `src/bench/BenchApp.test.tsx`) plus integration regressions in `src/__integration__/driver-lifecycle.test.ts`.
- **Follow-up**: Reconcile `mobile-cockpit-ui` (`hub-setup-views` / `CalibrateTab`) to use the Cancel-free 2-step Steering & Speed Cal flow with `SteeringCalDial`, `SpeedCalRuler`, and `createLatestCoalescer` before applying `mobile-cockpit-ui`.
