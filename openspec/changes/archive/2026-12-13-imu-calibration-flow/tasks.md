# Tasks

## 1. Core Constants, Contracts, Catalog, Storage Lock Guard & LWP Codec

- [x] 1.1 Export IMU constants (`HUB_IMU_ORIENTATION_PORT = 0x63`, `HUB_IMU_ORIENTATION_IO_TYPE_ID = 0x003b`, `HUB_IMU_DELTA_DEG = 1`), `STEER_ROLL_TRIM_*` constants (`0.4 m` cap, `0.2 m` min threshold, `0.75` shrink ratio, `2` max stall retries, `15°` early yaw), and `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` / `SPEED_CAL_RULER_STEP_METERS = 0.01` in `src/core/constants.ts`; add `ImuOrientationTelemetry`, `SteeringCalibrationResult`, and `VehicleProfile` (`imuYawAxis`, `imuYawPolarity`) to `src/core/contracts.ts`; populate physical `42124` defaults (`stockTireDiameterMm: 75.1`, `driveGearRatio: 28 / 36`, `imuYawAxis: 0`, `imuYawPolarity: -1`) in `src/core/catalog.ts` and verify in `src/core/catalog.test.ts`.
- [x] 1.2 Add an optional locked `beforeCommit?: () => void` guard parameter to `commitHubCalibration()` in `src/core/storage.ts`, verifying in `src/core/storage.test.ts` that `beforeCommit` runs inside `withHubLock` and aborts writes + `onCommitted` when it throws.
- [x] 1.3 Extend `decodeLwpMessage()` in `src/lwp/codec.ts` to decode 6-byte `0x45` Port Value payloads into `int16Tuple: readonly [number, number, number]` without altering 1-, 2-, or 4-byte `0x45` decoding; verify in `src/lwp/codec.test.ts`.

## 2. Hub IMU Telemetry & Connect Subscription

- [x] 2.1 Extend `TelemetryStore` (`src/driver/telemetry.ts`) to discover any attached `0x003B` orientation port (defaulting to `HUB_IMU_ORIENTATION_PORT`), unwrap `[-180, 180]` yaw wraparounds into continuous clockwise-positive `headingDeg` using `imuYawAxis`/`imuYawPolarity`, reset IMU state on `reset()`, and verify in `src/driver/telemetry.test.ts`.
- [x] 2.2 Subscribe volatile Mode `0` IMU updates (`PortInputFormatSetup` + `PortValueRequest`) once in `VehicleDriver.connect()` (`src/driver/vehicle-driver.ts`, deduplicating `0x04` attach vs fallback `0x63`) while tolerating hubs/mocks without IMU frames, and expose `getImuTelemetry()` / `getHeadingDeg()`; verify in `src/driver/vehicle-driver.test.ts`.

## 3. Autonomous IMU Steering Calibration & Steering-Gated Speed Calibration

- [x] 3.1 Update `DRIVER_ACTIONS` / `ALLOWED_ACTIONS` in `src/driver/state-machine.ts` (remove `'cancelSpeedCalibration'`) and verify state permissions in `src/driver/state-machine.test.ts`.
- [x] 3.2 Implement `moveSteerAndWait()`, `waitDriveStopped()`, and distance-agnostic adaptive IMU straight-roll trim inside `runSteeringCalibrationFlow()` (homing stops into fixed `[leftLimit, rightLimit]`, waiting for steering center before each roll, forward roll capped at `0.4 m` nominal with `15°` early-yaw cutoff, waiting for drive coast stop before sampling yaw and post-coast `actualDeg` return-reverse, dynamic forward stall shrink (`0.75×`, discarding stalled yaw, max `2` retries, aborting unsaved below `0.2 m` clear space), `2°` deadband, `0.35` gain, `±8°` step cap, `50%` half-span clamp strictly inside stops, lowest-`|Δyaw|` selection, `StartPower(drivePort, 0)` release on completion/abort, `homing-fallback` when IMU absent, `beforeCommit` lock guard) and update `SpeedCalibrationSession` (`waitDriveStopped()`, `StartPower(drivePort, 0)` release on finish/stall/timeout, `getBoundTheoreticalMeters()`, `beforeCommit` guard, remove `cancel()`) in `src/driver/calibration.ts`; verify math, streaming waits, brake release, adaptive stall retry/abort, early-yaw stop, and failure paths in `src/driver/calibration-braking.test.ts`.
- [x] 3.3 Wire IMU roll-trim watchdog handoff (`steerPort` during homing -> `drivePort` during rolls), `activeCalibrationRunId` run-ownership checks, `isSteeringReady()` + `moveSteerAndWait()` centering gating in `startSpeedCalibration()`, `getLastSteeringCalibrationResult()`, `getSpeedCalibrationTheoreticalMeters()`, and epoch abort (`StartPower(drivePort, 0)` + `StartPower(steerPort, 0)` + return connected `CALIBRATING` to `READY`) in `src/driver/vehicle-driver.ts`; verify in `src/driver/vehicle-driver.test.ts`.
- [x] 3.4 Expose `session.hub.getImuTelemetry()`, `session.hub.getHeadingDeg()`, `session.calibration.getLastSteeringCalibrationResult()`, `session.calibration.getSpeedTheoreticalMeters()`, and `SessionCapabilities.canStartSpeedCalibration` (removing `cancelSpeed` and `canCancelSpeedCalibration`) in `src/session/vehicle-session.ts`; update `src/session/vehicle-session.test.ts` and add end-to-end regression scenarios in `src/__integration__/driver-lifecycle.test.ts`.

## 4. Reusable `SpeedCalRuler` Component & Bench UI Integration

- [x] 4.1 Implement reusable `SpeedCalRuler` in `src/components/SpeedCalRuler.tsx` (importing only `src/core/*`, `src/session/*`, or sibling UI modules; `0.80 m .. 1.20 m` in `0.01 m` steps, finish-line mark, `setPointerCapture?.`, `-1 cm` / `+1 cm` / `1.00 m` buttons, live `kCal` preview, compact numeric fallback `> 0`, disabled guard) with `jsdom` tests in `src/components/SpeedCalRuler.test.tsx`.
- [x] 4.2 Update `src/bench/BenchApp.tsx` to display live IMU `Heading`, guide Step 1 `Run Steering Cal` (rendering IMU trim summary: mode, `rawCenterPos` -> `finalCenterPos`, `Δyaw`, attempts) -> Step 2 `Start 1m Speed Cal` (disabled until `caps.canStartSpeedCalibration`, resetting `SpeedCalRuler` to `1.00 m`, and removing `Cancel Speed Cal`) -> `Save Speed Cal` / `Reset Cal`; update `src/bench/BenchApp.test.tsx`.

- [x] 4.3 Move all `BenchApp` status/error/safety banners (incl. `Blocked: drive stalled`) into a fixed-overlay `ToastStack` (`src/bench/ToastStack.tsx`, `STATUS_TOAST_MS` auto-dismiss) and always reserve the steering summary slot so feedback never shifts layout; verify in `src/bench/BenchApp.test.tsx`.

## 5. Verification

- [x] 5.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`, confirming strict OpenSpec validation, zero lint/type errors (including ESLint UI import boundaries), `>= 80%` test coverage, and clean Vite build.
- [ ] 5.2 Verify on physical `42124` hardware bench: inspect live `0x003B` (`0x63`) IMU packets in debug trace to confirm `imuYawAxis` / `imuYawPolarity` (`+` clockwise), verify `Start 1m Speed Cal` stays locked until `Run Steering Cal` passes IMU straight-roll convergence, confirm straight tracking, calibrate 1m speed via `SpeedCalRuler`, verify `Reset Cal` escapes `CALIBRATING` cleanly, and save debug JSON trace.

## Workflow follow-up

- Reconcile `openspec/changes/mobile-cockpit-ui` (`specs/hub-setup-views/spec.md`, `design.md`, and `tasks.md` for `CalibrateTab`) so it uses the steering-gated Cancel-free calibration flow (`Run Steering Cal` with IMU summary -> `Start 1m Speed Cal` -> `SpeedCalRuler` -> `Save Speed Cal`) before applying `mobile-cockpit-ui`.
