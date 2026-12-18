# Proposal

## Why

Progressive braking takes an `intensity` and a caller-chosen target speed. No caller passes an intensity: the bench always sends `undefined`, so every brake runs at the `60%` default. The target and a fixed ramp already define a brake. The partial slowdown is also loosely defined: the bench halves the current speed, while the planned mobile cockpit steps the target speed down by `20%` of max speed. `BRAKE_TAP_STEP_RATIO = 0.2` exists for this but is unused.

## What Changes

- Remove the braking `intensity` parameter and `DEFAULT_BRAKE_INTENSITY`.
- Replace the caller-chosen target speed with a brake mode: `brake('full' | 'step')`.
  - `full`: brakes to a stop.
  - `step`: lowers the current target speed by `20%` of max speed, in the same direction of travel. If live speed is already lower, it clamps to live speed and does not speed up.
  - If the step result is below `0.05 m/s`, the step becomes a full stop with electrical brake hold, and the vehicle returns to Ready.
- Use the same `800 ms` ease-out ramp for both modes. Remove the `100 ms` minimum and the proportional duration.
- Update the bench Partial Brake button to `Brake Step (-20%)`.
- Update the glossary entry for progressive braking.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

- `vehicle-driver`: Progressive braking supports a full stop or a `20%`-of-max-speed step, always over an `800 ms` ease-out ramp, with no intensity.

## Impact

- **Constants:** `src/core/constants.ts` (remove `DEFAULT_BRAKE_INTENSITY`, `BRAKE_MIN_DURATION_MS`; use `BRAKE_TAP_STEP_RATIO`)
- **Contracts:** `src/core/contracts.ts` (new `BrakeMode` type, if contracts hold the shared types)
- **Driver:** `src/driver/braking.ts`, `src/driver/vehicle-driver.ts`
- **Session facade:** `src/session/vehicle-session.ts` (`session.drive.brake(mode)`)
- **Bench UI:** `src/bench/BenchApp.tsx`
- **Glossary:** `openspec/glossary.md`
- **Tests:** `src/driver/braking.test.ts` and `src/driver/vehicle-driver.test.ts` if present, `src/session/vehicle-session.test.ts`, `src/bench/BenchApp.test.tsx`, `src/__integration__/driver-lifecycle.test.ts`
- **Active changes:** `mobile-cockpit-ui` describes the same `20%` tap step. Its Brake tap can call `brake('step')` and its hold can call `brake('full')`. Its "tap while accelerating" scenario stays valid.
