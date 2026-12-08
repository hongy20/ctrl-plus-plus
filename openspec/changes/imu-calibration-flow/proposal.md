# Proposal

## Why

Stop-to-stop steering homing alone can leave slight straight-line tracking bias due to rack backlash or asymmetric mechanical-stop flex. Rather than requiring manual dial tweaking first, stock LEGO Technic `42124` (`TechnicHub 88012`) can self-calibrate straight tracking using its built-in 3-axis IMU (`0x003B`, port `0x63`) during `runSteeringCalibration()`.

Once IMU-verified steering calibration completes (`isSteeringReady() === true`), unlocking 1m Speed Calibration ensures the vehicle drives straight during empirical speed measurement (`Start 1m Speed Cal` -> reusable `SpeedCalRuler` -> `Save Speed Cal`) inside a Cancel-free `CALIBRATING` flow shared between `BenchApp` and `mobile-cockpit-ui`.

## What Changes

- Extend LWP `0x45` decoding (`src/lwp/codec.ts`) for 6-byte `3 × Int16LE` IMU frames (`int16Tuple`), subscribe volatile Hub IMU Orientation (`0x003B` / `0x63`, Mode `0`) once on connect (deduplicating `0x04` attach vs connect fallback), unwrap continuous clockwise-positive `headingDeg` using `VehicleProfile.imuYawAxis` / `imuYawPolarity`, and expose `session.hub.getImuTelemetry()` / `session.hub.getHeadingDeg()` plus a live `Heading` readout in `BenchApp`.
- Update `BUGGY_42124` (`src/core/catalog.ts`) with physical `42124` drivetrain & IMU specs: `stockTireDiameterMm: 75.1` (`69909`), `driveGearRatio: 28 / 36` (`32498` -> `65413`), `imuYawAxis: 0`, and `imuYawPolarity: -1`.
- Enhance 1-step `runSteeringCalibration()` (resolving `SteeringCalibrationResult` with `{ profile, mode, rawCenterPos, finalCenterPos, measuredYawDeltaDeg, attempts }`) to run stop-to-stop homing into fixed asymmetric `[leftLimit, rightLimit]` and automatically perform closed-loop IMU straight-roll trim (`0.4 m` nominal forward roll cap, wait for steering centering/settling before rolling, `15°` early-yaw stop, post-brake drive coast settle before yaw readout & exact post-coast `actualDeg` reverse return, dynamic stall shrink (`0.75×`, max `2` retries, aborting unsaved below `0.2 m` nominal clear space), up to `3` attempts, `±2°` deadband, `0.35` gain, `±8°` step cap, clamped within `50%` of each half-span strictly inside `(leftLimit, rightLimit)`, releasing `StartPower(drivePort, 0)` after braking/abort), picking the empirically best measured center and falling back cleanly to `rawCenterPos` if no IMU telemetry is present.
- Gate `startSpeedCalibration()` behind `isSteeringReady() === true`, wait for steering to center at `centerPos` before starting the 1m drive, wait for drive coasting to settle after braking (`127`), and release drive brake hold (`StartPower(drivePort, 0)`) on completion or stall/timeout abort; expose `SessionCapabilities.canStartSpeedCalibration` and `canSaveSpeedCalibration`.
- **BREAKING (internal API)**: Remove `cancelSpeedCalibration()`, `session.calibration.cancelSpeed()`, `canCancelSpeedCalibration`, and the `Cancel Speed Cal` button so speed calibration uses a clean Cancel-free `Start -> SpeedCalRuler -> Save` flow (`emergencyStop()`, `disconnect()`, and hub calibration epoch rotations cleanly abort pending runs and exit connected `CALIBRATING` to `READY`).
- Extend `commitHubCalibration()` (`src/core/storage.ts`) with an optional locked `beforeCommit?: () => void` guard executed inside `withHubLock`, used by both steering and speed calibration commits alongside run-ownership (`activeCalibrationRunId`) and epoch abort cleanup.
- Add `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2`, `SPEED_CAL_RULER_STEP_METERS = 0.01`, IMU/roll-trim constants, and reusable `SpeedCalRuler` (`src/components/SpeedCalRuler.tsx`) wired into `BenchApp` alongside `Run Steering Cal` (`-> Unlock 1m Speed Cal`), `Start 1m Speed Cal`, `Save Speed Cal`, and `Reset Cal`.

## Capabilities

### New Capabilities

- `hub-imu-telemetry`: Volatile Hub IMU orientation subscription (`0x003B` / `0x63`), 6-byte `0x45` decoding, unwrapped continuous `headingDeg`, and `session.hub` / `BenchApp` readouts.
- `calibration-ui-controls`: Reusable pointer-captured `SpeedCalRuler` component (`src/components/SpeedCalRuler.tsx`) and speed ruler range constants.

### Modified Capabilities

- `vehicle-catalog`: Update baseline `42124` Off-Road Buggy `stockTireDiameterMm` (`75.1`), `driveGearRatio` (`28 / 36`), and IMU yaw axis/polarity (`0`, `-1`).
- `vehicle-calibration`: Add closed-loop IMU straight-roll auto-trim inside `runSteeringCalibration()`, require `isSteeringReady()` and wait for steering center in `startSpeedCalibration()`, wait for post-brake drive coast settle and release brake hold (`StartPower(drivePort, 0)`), replace Cancel-based speed cal with Cancel-free `saveSpeedCalibration()` + `beforeCommit` lock guard, and expose `getSpeedCalibrationTheoreticalMeters()`.
- `vehicle-session`: Add `canStartSpeedCalibration`, `getImuTelemetry()`, `getHeadingDeg()`, `getLastSteeringCalibrationResult()`, and `getSpeedTheoreticalMeters()`, while removing `cancelSpeed` and `canCancelSpeedCalibration`.
- `bench-test-ui`: Gate `Start 1m Speed Cal` behind calibrated steering, display live IMU heading and steering trim summary, mount `SpeedCalRuler`, and remove `Cancel Speed Cal`.

## Impact

- **Code**: `src/core/constants.ts`, `src/core/contracts.ts`, `src/core/catalog.ts`, `src/core/storage.ts`, `src/lwp/codec.ts`, `src/driver/telemetry.ts`, `src/driver/state-machine.ts`, `src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`, `src/components/SpeedCalRuler.tsx`, `src/bench/BenchApp.tsx`.
- **Tests**: Co-located unit/component tests (`src/core/catalog.test.ts`, `src/core/storage.test.ts`, `src/lwp/codec.test.ts`, `src/driver/telemetry.test.ts`, `src/driver/state-machine.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/components/SpeedCalRuler.test.tsx`, `src/bench/BenchApp.test.tsx`) plus integration regressions in `src/__integration__/driver-lifecycle.test.ts`.
- **Follow-up**: Reconcile `mobile-cockpit-ui` (`specs/hub-setup-views/spec.md`, `design.md`, and `tasks.md` for `CalibrateTab`) to reflect steering-gated Cancel-free speed calibration (`Start` -> `SpeedCalRuler` -> `Save`) and `runSteering()` IMU status before applying `mobile-cockpit-ui`.
