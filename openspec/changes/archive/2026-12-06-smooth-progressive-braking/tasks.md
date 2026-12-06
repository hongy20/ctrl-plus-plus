# Tasks

## 1. 42124 Motor Speed Scaling Calibration

- [x] 1.1 Update `BUGGY_42124.motorMaxRpm` from `380` to `250` in `src/core/catalog.ts` and update unit test assertions in `src/core/catalog.test.ts` and `src/driver/telemetry.test.ts`; verify via `npx vitest run src/core/catalog.test.ts src/driver/telemetry.test.ts`.

## 2. Progressive Braking Snap-to-Stop & Step Deduplication

- [x] 2.1 Update `BrakeController.brake()` in `src/driver/braking.ts` so targets with `|targetSpeedMps| < HOLD_BRAKE_SPEED_MPS` complete as a full stop (`StartPower(drivePort, 127)` + `READY`, immediately if `|liveSpeedMps| < HOLD_BRAKE_SPEED_MPS`), and add per-ramp consecutive integer `speedPct` packet deduplication inside `VehicleDriver.brake()` in `src/driver/vehicle-driver.ts`.
- [x] 2.2 Add unit tests for sub-`HOLD_BRAKE_SPEED_MPS` snap-to-stop and duplicate `speedPct` suppression in `src/driver/calibration-braking.test.ts` and `src/driver/vehicle-driver.test.ts`; verify via `npx vitest run src/driver/calibration-braking.test.ts src/driver/vehicle-driver.test.ts`.

## 3. End-to-End Integration & Hardware Bench Verification

- [x] 3.1 Add a `42124` progressive-braking regression test in `src/__integration__/driver-lifecycle.test.ts` (verifying no first-tick command cliff across repeated `Partial Brake (50%)` steps, no duplicate `StartSpeed` packets, and clean `StartPower(127)` + `READY` stop when target drops below `HOLD_BRAKE_SPEED_MPS`) and run `openspec validate --all --strict && npm run lint && npm test && npm run build`.
- [x] 3.2 Bench-check on physical `42124`: drive at `Speed +100%` and `Speed -50%`, tap `Partial Brake (50%)` repeatedly down to stop, and verify smooth deceleration without momentary wheel stall-and-restart at low speed.
