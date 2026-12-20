# Tasks

## 1. State Machine & Stateless Calibration Flow

- [x] 1.1 Update `src/driver/state-machine.ts` to move `saveDistanceCalibration` from `CALIBRATING` to `READY`, `DRIVING`, and `EMERGENCY_STOP`; update `src/driver/state-machine.test.ts`.
- [x] 1.2 Replace `DistanceCalibrationSession` with stateless `runDistanceCalibrationDrive` in `src/driver/calibration.ts` (with `isAborted` and epoch invalidation) and update `src/driver/calibration-braking.test.ts`.

## 2. Driver, Session & Bench UI

- [x] 2.1 Update `src/driver/vehicle-driver.ts` to reset `kCal = 1.0` on 1m drive completion, transition immediately to `READY` (arming parked steering settle-release), remove `isDistanceCalibrationCompleted()`, and make `saveDistanceCalibration()` a browser-only update allowed outside `CALIBRATING`.
- [x] 2.2 Update `src/session/vehicle-session.ts` to remove `isDistanceRunCompleted()` and enable `canSaveDistanceCalibration` whenever connected with an active hub profile outside `CALIBRATING`.
- [x] 2.3 Update `src/bench/BenchApp.tsx` to sync `measuredMeters` to `profile.calibration.kCal * theoreticalMeters` and remove manual reset on `Start 1m Distance Cal` click.

## 3. Tests & Integration Regressions

- [x] 3.1 Update `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, and `src/bench/BenchApp.test.tsx` for non-blocking 1m drive completion (`kCal = 1.0` + `READY`) and anytime browser-only saving.
- [x] 3.2 Update `src/__integration__/driver-lifecycle.test.ts` and add regression scenarios covering saving in `READY`/`DRIVING`/`EMERGENCY_STOP` with zero BLE packets, `kCal` reset on 1m completion, preserving `kCal` on stall/timeout, and rejecting saves during `CALIBRATING`.

## 4. Verification

- [x] 4.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build` and verify zero errors with `>= 80%` coverage.
