# Proposal

## Why

Two physical `42124` bench behaviors need refinement:

1. **Linear braking takes too long and lacks initial bite.** Current progressive braking steps speed down at a constant linear rate (`~1.6–2.0 s` from top speed at default `60%` intensity), so tapping or holding full brake feels sluggish rather than stopping crisply within ~`800 ms`.
2. **Full-lock steering keeps buzzing against mechanical resistance.** Rolling steering homing finds physical limits under low tire friction (`100%` span), whereas stationary or high-scrub turns leave the linkage slightly shy of target; because `setSteering` finishes with active position hold, the hub continuously drives PWM current into the steering motor trying to close the remaining degrees.

## What Changes

- Replace linear deceleration in progressive braking with a **cubic ease-out curve** for both full and partial brakes:
  - Full brake stops within a nominal `800 ms` duration at the `60%` default intensity (scaling faster at higher intensity and slower at lower intensity), dropping speed sharply up front and tapering smoothly before engaging standstill hold below `0.05 m/s`.
  - Partial brake uses the same cubic ease-out shape over a proportionally shorter duration based on the requested speed drop (with a short minimum ramp floor).
- Add **steering stall-settle passive-brake release** in both `Ready` and `Driving` operating states:
  - After any manual steering command (and after post-stop heading-hold recentering), monitor steering encoder telemetry and ignore `±1°` chatter. Once steering settles or remains stalled for `250 ms` (or reaches a `1500 ms` safety fallback timeout), release active hub position hold with a silent passive-brake command (`StartPower(127)`).
  - Cancel any pending stall-settle timer immediately whenever a newer steering command, heading-hold activation, calibration, emergency stop, calibration epoch reset, or disconnect occurs.

## Capabilities

### New Capabilities

### Modified Capabilities
- `vehicle-driver`: Update `Smooth progressive braking` to use a cubic ease-out curve targeting `800 ms` full stops (and shorter proportional durations for partial brakes), and update `Full-range calibrated steering control` to release active steering hold to silent passive brake after stall or settle in both `Ready` and `Driving`.

## Impact

- **Core & Driver**: `src/core/constants.ts`, `src/driver/braking.ts`, new `src/driver/steering-release.ts`, and `src/driver/vehicle-driver.ts`.
- **Tests**: Update and expand unit tests (`src/core/catalog.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/steering-release.test.ts`, `src/driver/vehicle-driver.test.ts`) and integration regression scenarios (`src/__integration__/driver-lifecycle.test.ts`).
