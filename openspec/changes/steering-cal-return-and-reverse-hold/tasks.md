# Tasks

## 1. Symmetric Steering Calibration Return

- [x] 1.1 Update `runSteeringCalibrationFlow` in `src/driver/calibration.ts` so Pass 2 holds `pass2.stopAngleDeg` with `STEER_MAX_POWER` (after span validation) through `waitDriveStopped` and `reverseReturn(forwardDeg2)`, and centers steering to `centerPos` via `moveSteerAndWait` only after the second return stops. Verify `npm run build` succeeds.
- [x] 1.2 Update and add unit tests in `src/driver/calibration-braking.test.ts` and `src/driver/vehicle-driver.test.ts` asserting Pass 2 holds `pass2.stopAngleDeg` with `STEER_MAX_POWER` throughout `reverseReturn` and sends `centerPos` only after `waitDriveStopped` completes (while preserving jam abort without reversing and gentle `STEER_CAL_MAX_POWER` during stop-seeking). Verify with `npx vitest run src/driver/calibration-braking.test.ts src/driver/vehicle-driver.test.ts`.

## 2. Reverse Heading-Hold Damping, Authority & Lag Guard

- [x] 2.1 Update `src/core/constants.ts` (`STEER_MAX_POWER = 100`, `HEADING_HOLD_DERIVATIVE_TAU_SEC = 0.25`, add `HEADING_HOLD_SETTLED_RATE_DEG_S = 3.0`, `HEADING_HOLD_LAG_GUARD_DEG = 4`, `HEADING_HOLD_PREEMPT_BACKOFF_DEG = 6`) and update/add constant assertions in `src/core/catalog.test.ts`. Verify with `npx vitest run src/core/catalog.test.ts`.
- [x] 2.2 Update `HeadingHoldController` in `src/driver/heading-hold.ts` with transition-based quantized yaw-rate estimation (quiet-interval `1 / quietSec` bound) and deadband-crossing continuity (`outsideDeadband` held until yaw rate settles below `HEADING_HOLD_SETTLED_RATE_DEG_S`). Update/add unit tests in `src/driver/heading-hold.test.ts` covering steady unchanged-heading frames, rapid `±1°` deadband crossings, and settled on-course chatter. Verify with `npx vitest run src/driver/heading-hold.test.ts`.
- [x] 2.3 Add the lagging-steering pull-back suppression guard to `VehicleDriver.stepHeadingHoldOnImu` in `src/driver/vehicle-driver.ts`, and add unit tests in `src/driver/vehicle-driver.test.ts` covering all write-gating branches (lag `<= 4°` sends, lag `> 4°` with `< 6°` same-direction pull-back skips, stronger correction away from wheels sends, `>= 6°` pull-back sends, and reversal across current wheel angle sends). Verify with `npx vitest run src/driver/vehicle-driver.test.ts`.
- [x] 2.4 Add an integration regression in `src/__integration__/reverse-heading-hold.test.ts` replaying the recorded reverse-driving trace pattern (pitch/roll unchanged-heading IMU frames, `±1°` crossing, and stalled steering lag), asserting smooth derivative behavior without sawtooth pull-backs and no `D`-term dropout across `ref`. Verify with `npx vitest run src/__integration__/reverse-heading-hold.test.ts`.

## 3. Verification

- [x] 3.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build` and confirm zero validation, lint, type, or test errors.
- [ ] 3.2 Run a physical LEGO Technic `42124` bench check: confirm steering calibration holds the right stop while reversing back to its starting spot before centering, and confirm `0%`-steer reverse driving tracks straight without prolonged steering stalls or sawtooth oscillation.

## Workflow follow-up

- Archive the change with `openspec-archive-change` after review and physical bench verification pass.
