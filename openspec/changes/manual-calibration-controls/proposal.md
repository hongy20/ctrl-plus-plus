# Proposal

## Why

Physical `42124` testing shows that after steering auto-homing, the front wheels sometimes do not point dead straight due to linkage backlash or asymmetric mechanical-stop flex. Rather than adding more complexity to auto-homing, the operator needs a quick manual way to trim the steering center live while watching the wheels—just like empirical speed calibration handles distance drift.

Speed calibration also currently uses a bare numeric `<input>` for measured distance, which is awkward on a phone beside the vehicle. Replacing it with a focused visual ruler around the `1.00 m` finish line—and building both controls as reusable UI components—gives immediate usability in `BenchApp` today and direct reuse in the upcoming `mobile-cockpit-ui`.

## What Changes

- Add live, session-only manual steering center trimming (`setSteeringCenterTrim(trimDeg)`) in `READY` after auto-homing: commands `GoToAbsolutePosition` to the adjusted center immediately, keeps auto-homed `leftLimit` and `rightLimit` fixed as asymmetric stops, updates `centerPos` in the active `HubProfile`, and rejects any adjustment outside the hub's safe clamped left/right steering limits (strictly inside `(leftLimit, rightLimit)`). No Save/Cancel buttons are required; trim resets automatically on the next auto-homing or reconnect.
- Expose `canAdjustSteeringCenter` on `SessionCapabilities`, plus `setSteeringCenterTrim(trimDeg)`, `getSteeringTrimState()`, and `getSpeedTheoreticalMeters()` on `session.calibration`.
- Add `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` and `SPEED_CAL_RULER_STEP_METERS = 0.01` to `src/core/constants.ts`, plus `SteeringTrimState` in `src/core/contracts.ts`.
- Add reusable calibration UI components under `src/components/` (importing only `src/session/*` and `src/core/*`):
  - `SpeedCalRuler`: horizontal ruler focused around `1.00 m` (`0.80 m .. 1.20 m`, `1 cm` steps) with a pointer-captured draggable marker, `-1 cm` / `+1 cm` / `1.00 m` fine controls, live `kCal` preview, and a compact numeric fallback for out-of-range runs.
  - `SteeringCalDial`: top-arc clock-like dial focused around 12 o'clock (`0°` = auto-homed midpoint) with a pointer-captured draggable dial knob bounded to safe left/right steering limits, `-1°` / `0°` Reset / `+1°` fine controls, live trim and limit readouts, and immediate live apply (no Save/Cancel buttons).
  - `createLatestCoalescer`: lightweight latest-value coalescer under `src/components/latest-coalescer.ts` so rapid dial drags keep at most one BLE write in flight and cancel cleanly on state exit.
- Wire `SteeringCalDial` and `SpeedCalRuler` into `src/bench/BenchApp.tsx` under `3. Calibration`.

## Capabilities

### New Capabilities

- `calibration-ui-controls`: Reusable pointer-captured `SpeedCalRuler`, `SteeringCalDial`, and `createLatestCoalescer` calibration UI primitives under `src/components/` plus ruler range constants.

### Modified Capabilities

- `vehicle-calibration`: Support live, session-only manual steering center trimming (`setSteeringCenterTrim`, `getSteeringTrimState`) with asymmetric fixed stops and safe clamped bounds, plus `getSpeedCalibrationTheoreticalMeters()`.
- `vehicle-driver`: Add `setSteeringCenterTrim` to `DRIVER_ACTIONS`, permitted exclusively in `READY`.
- `vehicle-session`: Expose `canAdjustSteeringCenter` in `SessionCapabilities` and `setSteeringCenterTrim`, `getSteeringTrimState`, and `getSpeedTheoreticalMeters` on `session.calibration`.
- `bench-test-ui`: Mount reusable `SteeringCalDial` and `SpeedCalRuler` in `BenchApp` section `3. Calibration`.

## Impact

- **Code**: `src/core/contracts.ts`, `src/core/constants.ts`, `src/core/storage.ts`, `src/driver/state-machine.ts`, `src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`, `src/components/latest-coalescer.ts`, `src/components/SpeedCalRuler.tsx`, `src/components/SteeringCalDial.tsx`, `src/bench/BenchApp.tsx`.
- **Tests**: Co-located unit/component tests (`src/core/storage.test.ts`, `src/driver/state-machine.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/components/latest-coalescer.test.ts`, `src/components/SpeedCalRuler.test.tsx`, `src/components/SteeringCalDial.test.tsx`, `src/bench/BenchApp.test.tsx`) plus integration regressions in `src/__integration__/driver-lifecycle.test.ts`.
- **Follow-up**: Reconcile `mobile-cockpit-ui` (`hub-setup-views` / `CalibrateTab`) to reuse `SpeedCalRuler`, `SteeringCalDial`, and `createLatestCoalescer` before applying `mobile-cockpit-ui`.
