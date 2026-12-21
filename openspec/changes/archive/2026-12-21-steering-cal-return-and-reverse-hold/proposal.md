# Proposal

## Why

Two steering issues show up on the `42124` bench setup:

1. **Asymmetric steering calibration return:** During session steering calibration (`runSteeringCalibrationFlow`), Pass 1 (left) holds `pass1.stopAngleDeg` while reversing so the vehicle retraces its curved arc back to its starting spot, whereas Pass 2 (right) moves steering to `centerPos` *before* `reverseReturn(forwardDeg2)`, causing the vehicle to back up straight along its turned right heading instead of returning to its original position.
2. **Inefficient `0%`-steer reverse tracking:** While driving in reverse with `0%` steering, negative caster pushes the steered wheels into gear/linkage backlash stops (`-7°` and `-8°` in the bench trace produced `+12°/s` vs `-6°/s` opposite yaw drift) and heavily loads the steering servo (`788 ms` and `1,071 ms` stalls at `STEER_MAX_POWER = 75`). At the same time, `1°`-quantized orientation notifications triggered every `~48 ms` by pitch/roll vibration cause `HeadingHoldController`'s derivative term to sawtooth and `stepHeadingHoldOnImu` to send small `2°` pull-backs that repeatedly preempt the hub's in-flight `GoToAbsolutePosition` move (`0x82 0x05`), while `insideDeadbandSteady` zeroes `D` mid-swing across `±1°` and lets stale integral kick steering into overshoot.

## What Changes

- Hold the detected second steering stop (`pass2.stopAngleDeg`) with driving hold stiffness throughout the second reverse return pass in session steering calibration, wait for the vehicle to stop back at the start position, and only then center steering to the midpoint before releasing drive.
- Raise driving and calibration-centering steering max power (`STEER_MAX_POWER = 100`, keeping gentle `STEER_CAL_MAX_POWER = 40` for rolling stop-seeking) so steering breaks reverse negative-caster stiction promptly.
- Estimate yaw-rate derivative in `HeadingHoldController` across actual heading transitions (bounding quiet intervals by `1° / quietSec` instead of decaying to zero on unchanged-heading pitch/roll frames, smoothed with `HEADING_HOLD_DERIVATIVE_TAU_SEC = 0.25`) and keep derivative damping active across `±1°` deadband crossings from an excursion until yaw rate settles below `3°/s` (`HEADING_HOLD_SETTLED_RATE_DEG_S = 3.0`).
- Suppress small same-direction pull-back heading-hold writes (`< 6°`) while measured steering still lags more than `4°` behind the previous heading-hold target, while allowing stronger corrections, `>= 6°` pull-backs, and reversals across the current wheel angle.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `vehicle-calibration`: Hold both first and second detected steering stops with driving hold power during their respective reverse return passes and center steering to the midpoint after the second return stops.
- `heading-hold`: Smooth quantized-heading yaw-rate estimation, continuous derivative damping across `±1°` reference crossings until settled below `3°/s`, and non-preempting write gating while steering lags behind target.

## Impact

- **Source files**: `src/core/constants.ts`, `src/driver/calibration.ts`, `src/driver/heading-hold.ts`, `src/driver/vehicle-driver.ts`.
- **Tests**: `src/core/catalog.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/heading-hold.test.ts`, `src/driver/vehicle-driver.test.ts`, and a new integration regression `src/__integration__/reverse-heading-hold.test.ts` replaying the recorded reverse-driving trace pattern.
- **Session-only BLE**: Uses only volatile `GoToAbsolutePosition`, `StartSpeed`, and `StartPower` commands; never persists Hub properties or modifies hub firmware.
