# Tasks

## 1. Constants, contracts, and heading-hold controller

- [x] 1.1 Update `src/core/constants.ts` (add `STEER_CAL_ROLL_SPEED`, `STEER_CAL_MAX_ROLL_METERS`, `STEER_CAL_RETURN_TIMEOUT_MS`, `STEER_CAL_SETTLE_MS`, and `HEADING_HOLD_*` constants; remove `STEER_ROLL_TRIM_*` constants) and simplify `SteeringCalibrationResult` in `src/core/contracts.ts` to `{ leftLimit, rightLimit, centerPos }` (removing `STEERING_CALIBRATION_MODES` and `SteeringCalibrationMode`); verify constants and contracts check out cleanly with `npm run lint`.
- [x] 1.2 Implement pure `HeadingHoldController` (`engage`, `update`, `reset`, status snapshot) in `src/driver/heading-hold.ts`: `300 ms` settle vs immediate speed-cal reference capture, `±1°` deadband, direction-aware PI, anti-windup, minimum-speed integral gating, stale-IMU `null`, and `diverging` guard. Verify with `src/driver/heading-hold.test.ts` covering forward/reverse signs, immediate vs settled capture, integral convergence, standstill anti-windup, stale IMU, and divergence.

## 2. Rolling steering homing

- [x] 2.1 Replace stationary homing and static straight-roll trim in `runSteeringCalibrationFlow()` (`src/driver/calibration.ts`) with 2-pass forward-rolling homing + exact post-coast reverse return passes, holding pass-1 stop at `STEER_MAX_POWER`, centering to midpoint during pass-2 return reverse + `moveSteerAndWait` with `STEER_MAX_POWER`, `0.6 m` roll cap, drive-stall/timeout aborts, `< 20°` jam immediate motor release without reversing, epoch abort, and `onPhaseChange('homing-forward' | 'homing-return')`. Verify in `src/driver/calibration-braking.test.ts` (LWP packets/power bytes, reverse displacement matching, jam/stall/cap/timeout aborts).
- [x] 2.2 Support multi-port watchdog monitoring (`steerPort` + `drivePort` during `homing-forward`; `drivePort` during `homing-return`) in `VehicleDriver.runSteeringCalibration()`, and switch `startSpeedCalibration()` `moveSteerAndWait()` centering power to `STEER_MAX_POWER` in `src/driver/vehicle-driver.ts`. Verify in `src/driver/vehicle-driver.test.ts` (watchdog E-STOP on silence from either active homing port, epoch rotation stopping both motors, and speed-cal centering power bytes).

## 3. Driver integration

- [x] 3.1 Extract `computeSteerTarget(norm)` from `setSteering` in `src/driver/vehicle-driver.ts`, and track remembered `userSteerNorm` (initialized to `0` on steering calibration commit, cleared when `sessionSteering` clears, updated by `setSteering`, preserved across stops/brakes/direction flips) and `steerCommandEpoch`. Verify existing steering-mapping and new remembered-intention tests in `src/driver/vehicle-driver.test.ts`.
- [x] 3.2 Wire `HeadingHoldController` into `VehicleDriver` during `DRIVING` and `startSpeedCalibration()`: engage on non-zero speed or speed-cal drive when enabled, calibrated, straight intention, and fresh IMU; re-engage on direction reversal, return to center, or fresh IMU recovery; execute rate-limited (`HEADING_HOLD_MAX_HZ`, `HEADING_HOLD_MIN_STEP_DEG`) ordinary writes on IMU frames. Verify in `src/driver/vehicle-driver.test.ts` (driving engage, reverse sign, speed-cal engage, rate limiting).
- [x] 3.3 Implement disengagement for `user_steer`, `stopped`, `stale_imu`, `disabled`, `diverging`, `emergency_stop`, low-battery cutoff, drive-stall stop, disconnect, steering calibration, and epoch change, sending the single `centerPos` write only for `'stopped'`, `'stale_imu'`, and `'disabled'` while straight, plus `HeadingHold` `state` debug log entries (reference, direction, reason). Verify in `src/driver/vehicle-driver.test.ts` (zero trailing hold writes after overrides or in-flight epoch race, plus logger entries).
- [x] 3.4 Switch Hub `0x003B` IMU orientation telemetry to on-demand subscription: add `TelemetryStore.clearImu()` and `ingest(..., { ignoreImu })` in `src/driver/telemetry.ts`; in `VehicleDriver`, remove connect-time/`0x04` auto-subscription and subscribe (`0x41 ... 01` + `0x21`) only during `DRIVING` and `startSpeedCalibration()`, unsubscribe (`0x41 ... 00`) + clear IMU state on `READY`, `EMERGENCY_STOP` (after emergency motor stops), and `DISCONNECTED`, and poll `encodePortValueRequest` via a `WATCHDOG_POLL_SKIP_WINDOW_MS` (`120 ms`) quiet-interval keepalive timer whenever active IMU stays silent `>= 120 ms`. Verify in `src/driver/telemetry.test.ts` and `src/driver/vehicle-driver.test.ts`.

## 4. Session and Bench UI

- [x] 4.1 Add `session.drive.setHeadingHoldEnabled`, `isHeadingHoldEnabled` (session-scoped, on by default), and `getHeadingHoldStatus` with subscriber notifications to `src/session/vehicle-session.ts`. Verify in `src/session/vehicle-session.test.ts`.
- [x] 4.2 Update `src/bench/BenchApp.tsx` steering summary slot to display calibrated limits and center (`Steering Cal: [${leftLimit}°, ${rightLimit}°] · center ${centerPos}°` / `Steering Cal: --`) and add a `Heading Hold` toggle and reserved live readout (reference, error °, correction %) without shifting layout, keeping the ESLint UI boundary intact. Verify in `src/bench/BenchApp.test.tsx`.
- [x] 4.3 Restrict `shouldEmergencyStop()` in `src/lifecycle/mobile-guards.ts` to `'DRIVING'` and `'CALIBRATING'` (reconciling `mobile-cockpit-ui` `pwa-shell` spec/design/tasks) and update `src/lifecycle/mobile-guards.test.ts`, `src/session/vehicle-session.test.ts`, `src/bench/BenchApp.test.tsx`, and `src/__integration__/driver-lifecycle.test.ts` (including parked `READY` tab switch and quiet straight-driving IMU keepalive poll regressions).

## 5. Integration regressions

- [x] 5.1 Update `src/__integration__/driver-lifecycle.test.ts` for rolling steering homing + reverse return + remembered straight intention, add 1-meter speed-calibration heading-hold coverage, and add a floor-drift regression based on the 2026-12-08 bench trace (encoder steady at `centerPos`, IMU yaw drifting forward at `0.72 m/s`, heading hold applying clockwise corrections, flipping sign in reverse, and returning to `centerPos` on brake; strip `meta.hubId` from any fixture). Verify `src/__integration__/driver-lifecycle.test.ts` passes.

## 6. Verification

- [x] 6.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build` with zero errors and >= 80% test coverage.
- [ ] 6.2 On the physical `42124` floor bench: verify rolling homing finds true mechanical stops without early floor scrub and returns close to start; confirm IMU yaw sign (`+0.3` forward steer produces increasing clockwise `headingDeg`); drive ~1.5 m forward and ~1.5 m backward and run 1m speed calibration with heading hold on vs off, record drift (target < 5°), tune `HEADING_HOLD_*` / `STEER_CAL_ROLL_*` constants if needed, and save debug JSON traces.

## Workflow follow-up

- Reconcile `autonomous-u-turn` so an active maneuver suspends heading hold before applying that change.
- Reconcile `battery-curves-and-estop-guard` (`specs/bench-test-ui/spec.md` steering summary text) before merging/archiving both changes.
- Update `openspec/glossary.md` (`Session steering calibration` and `Telemetry watchdog`) when archiving this change.
- Archive this change once verified and reviewed.
