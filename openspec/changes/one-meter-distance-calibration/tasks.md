# Tasks

## 1. Core constants, storage scope, state machine, and telemetry helpers

- [x] 1.1 Rename `SPEED_CAL_*` constants to `DISTANCE_CAL_*` and add `DISTANCE_CAL_IMU_WAIT_MS` and `DISTANCE_CAL_TRIM_*` constants in `src/core/constants.ts`; update `CalibrationEpochScope` (`'full' | 'distance'`) in `src/core/storage.ts`, `DriverAction` (`'startDistanceCalibration'`, `'saveDistanceCalibration'`) in `src/driver/state-machine.ts`, and `computeDistanceCalTargetDeg()` in `src/driver/telemetry.ts` while preserving `HubProfile.calibration.kCal`. Verify with `npm run lint` and unit tests in `src/core/catalog.test.ts`, `src/core/storage.test.ts`, `src/driver/state-machine.test.ts`, and `src/driver/telemetry.test.ts`.

## 2. Calibration trim flow and 1-meter distance session

- [x] 2.1 Implement `runStraightTrackingTrimFlow()` in `src/driver/calibration.ts`: up to `5` forward-and-reverse verification passes (`0.4 m` cap, `15°` early-veer cutoff, `0.75×` obstacle shrink down to `0.2 m` with `<= 2` retries, `6 s` roll timeout), exact post-coast `actualDeg` return reverse on every non-stalled pass (including the confirming pass), proportional center step (`0.35` gain, `±1°` non-zero minimum nudge outside `±2°`, `±8°` max step, `50%` half-span clamp), strict abort on non-convergence/bound saturation/reverse stall/stale IMU (`> 300 ms`), and `STEER_MAX_POWER` steering positioning. Rename `SpeedCalibrationSession` to `DistanceCalibrationSession` (`DistanceCalibrationContext`). Verify with unit tests in `src/driver/calibration-braking.test.ts`.

## 3. Driver integration

- [x] 3.1 Rename `VehicleDriver` distance calibration methods (`startDistanceCalibration()`, `saveDistanceCalibration()`, `isDistanceCalibrationCompleted()`, `getDistanceCalibrationTheoreticalMeters()`) in `src/driver/vehicle-driver.ts`, add `getDistanceCalibrationWarning()` / `clearDistanceCalibrationWarning()`, enable on-demand IMU notifications before centering, wait up to `DISTANCE_CAL_IMU_WAIT_MS` (`500 ms`) for an initial heading sample (raising the fallback warning + logging `DistanceCal` and using homed `centerPos` if absent), run `runStraightTrackingTrimFlow()` with `HeadingHoldController` disengaged, commit refined `sessionSteering.centerPos` and `lastSteeringCalResult.centerPos` when straightness confirms (without modifying them on trim abort), then engage `HeadingHoldController` (when enabled and fresh IMU exists) only for `DistanceCalibrationSession.start()` and re-center on completion. Verify with unit tests in `src/driver/vehicle-driver.test.ts` (including warning lifecycle and epoch/reset/E-STOP/low-battery aborts during `500 ms` IMU wait and mid-trim).

## 4. Session, DistanceCalRuler, and Bench UI

- [x] 4.1 Rename session calibration APIs and capabilities in `src/session/vehicle-session.ts` (`canStartDistanceCalibration`, `canSaveDistanceCalibration`, `session.calibration.startDistance`, `saveDistance`, `isDistanceRunCompleted`, `getDistanceTheoreticalMeters`, `getWarning`, `clearWarning`, and diagnostic log tags `'calibration.startDistance'` / `'calibration.saveDistance'`), notifying subscribers when pre-drive trim updates the steering summary center or fallback warning changes. Verify with unit tests in `src/session/vehicle-session.test.ts`.
- [x] 4.2 Replace `src/components/SpeedCalRuler.tsx` with `src/components/DistanceCalRuler.tsx` (`DistanceCalRulerProps` and `distance-cal-*` test IDs) and update `src/bench/BenchApp.tsx` labels (`Start 1m Distance Cal`, `Save Distance Cal`), toast labels, and dismissible `distance-cal-warning-toast` warning notice while keeping ESLint UI import boundaries clean. Verify with component tests in `src/components/DistanceCalRuler.test.tsx` and `src/bench/BenchApp.test.tsx`.

## 5. Integration regressions, glossary, and verification

- [x] 5.1 Update and expand `src/__integration__/driver-lifecycle.test.ts` to cover end-to-end 1-meter distance calibration: multi-pass pre-drive straight trim convergence + exact return-to-start + confirmed session `centerPos` update + 1-meter drive + heading hold + `kCal` save, non-convergence abort without 1-meter drive, obstacle shrink and insufficient-space abort, early-veer cutoff, no-IMU `500 ms` fallback warning lifecycle, and epoch/E-STOP abort mid-trim. Verify `npx vitest run src/__integration__/driver-lifecycle.test.ts` passes.
- [x] 5.2 Update `openspec/glossary.md` (`Session steering calibration`, `Distance correction`, `Telemetry watchdog`, `Hub profile`, `Heading hold`) and `scripts/opds/book-order.json` (`"Steering & Distance Calibration"`). Verify `openspec validate --all --strict && npm run lint && npm test && npm run build` passes with zero errors and `>= 80%` test coverage.
- [ ] 5.3 On the physical `42124` floor bench: verify pre-drive back-and-forth trim converges `centerPos` from an offset starting trim, returns accurately to the start mark before the `1.0 m` drive, and confirm `DISTANCE_CAL_TRIM_MAX_ATTEMPTS`, `DISTANCE_CAL_TRIM_GAIN`, and `DISTANCE_CAL_TRIM_SPEED` tuning plus saved debug trace behavior.

## Workflow follow-up

- Reconcile `openspec/changes/battery-curves-and-estop-guard/specs/bench-test-ui/spec.md` (`Start 1m Distance Cal`, `Save Distance Cal`, distance correction) and `openspec/changes/mobile-cockpit-ui` (`hub-setup-views`, `design.md`, `tasks.md` for `DistanceCalRuler` and 1-meter distance calibration) before applying those sibling changes.
