# Tasks

## 1. Chatter-Tolerant Stall Detection

- [x] 1.1 Add `STALL_MOTION_MIN_DEG = 2` and shared `StallTracker` in `src/driver/calibration.ts` for steering and speed calibration, plus unit tests in `src/driver/calibration-braking.test.ts`.

## 2. Runtime Steering Tuning

- [x] 2.1 Update `STEER_END_STATE = 127` in `src/core/constants.ts` and `defaultSteeringClampRatio: 0.75` for `42124` in `src/core/catalog.ts`.
- [x] 2.2 Update unit tests (`src/core/catalog.test.ts`, `src/core/storage.test.ts`, `src/driver/vehicle-driver.test.ts`) and extend the `42124` steering chatter regression test in `src/__integration__/driver-lifecycle.test.ts` to assert `endState = 127` and `0.75` clamp targets.

## 3. Verification

- [x] 3.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`; verify zero lint/type errors, all tests pass, and coverage stays ≥ 80%.
- [x] 3.2 Bench-check on physical `42124`: click **Reset Calibration** (to adopt `0.75`), run steering calibration, and verify `steer -100%` and `steer +100%` reach lock without continuous motor buzzing.
