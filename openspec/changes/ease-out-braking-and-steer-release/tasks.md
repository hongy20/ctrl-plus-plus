# Tasks

## 1. Core Constants

- [ ] 1.1 Update `src/core/constants.ts` to replace `BRAKE_MAX_DECEL_MPS2` with `BRAKE_FULL_STOP_DURATION_MS = 800` and `BRAKE_MIN_DURATION_MS = 100`, add `STEER_STALL_SETTLE_MS = 250`, `STEER_STALL_MOTION_MIN_DEG = 2`, `STEER_STALL_MAX_WAIT_MS = 1500`, and `STEER_RELEASE_POWER = 127`, and verify canonical constant assertions in `src/core/catalog.test.ts` pass (`npm test -- src/core/catalog.test.ts`).

## 2. Cubic Ease-Out Progressive Braking

- [ ] 2.1 Update `BrakeController` in `src/driver/braking.ts` to compute `dropRatio`, `intensityScale`, and clamped `durationMs`, and taper speed with the `(1 - u)^3` cubic ease-out curve on each `20 Hz` tick for both full stops and partial slowdowns, updating `src/driver/calibration-braking.test.ts` and `src/driver/vehicle-driver.test.ts` to verify `<= 800 ms` full stops, shorter proportional partial durations, intensity scaling, deduplication, clamping, and interruption behavior (`npm test -- src/driver/calibration-braking.test.ts src/driver/vehicle-driver.test.ts`).

## 3. Steering Stall-Settle Passive-Brake Release

- [ ] 3.1 Create `SteeringReleaseController` in `src/driver/steering-release.ts` to monitor steering telemetry with `2°` chatter tolerance, `250 ms` settle window, zero-telemetry handling, and `1500 ms` fallback timeout, and add comprehensive unit tests in `src/driver/steering-release.test.ts` (`npm test -- src/driver/steering-release.test.ts`).
- [ ] 3.2 Wire `SteeringReleaseController` into `VehicleDriver` (`src/driver/vehicle-driver.ts`) for manual `setSteering()` in `READY` and `DRIVING` and post-stop `disengageHeadingHold()` recentering, canceling cleanly on steering override, heading hold engagement, calibration, emergency stop, calibration epoch reset, and disconnect, and verify new driver unit tests in `src/driver/vehicle-driver.test.ts` pass (`npm test -- src/driver/vehicle-driver.test.ts`).

## 4. Integration Regressions & Quality Gates

- [ ] 4.1 Update and expand `src/__integration__/driver-lifecycle.test.ts` to verify end-to-end `42124` cubic ease-out full and partial braking plus stationary (`READY`) and moving (`DRIVING`) steering stall-settle passive-brake release, and run `openspec validate --all --strict && npm run lint && npm test && npm run build`.
