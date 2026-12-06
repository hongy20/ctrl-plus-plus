# Design

## Context

- Port `0x01` (`steerPort`) subscribes with a `1°` encoder delta (`encodePortInputFormatSetup(..., 0x02, 1, true)`). When the `42124` steering motor pushes into a mechanical stop at `STEER_CAL_MAX_POWER = 40`, elastic flex in the LEGO linkage emits `±1°` bounce notifications (`-32° ↔ -33°`), and `TelemetryStore` computes `±22 deg/s` instantaneous velocity spikes from each 1° tick.
- During runtime steering, `VehicleDriver.setSteering()` commands `GoToAbsolutePosition` with `STEER_SPEED = 12`, `STEER_MAX_POWER = 75`, and `STEER_END_STATE`.
- Physical `42124` bench traces showed flexed calibration limits around `[-34°, +39°]` (`center ≈ 3°–4°`), whereas the unstrained mechanical lock is around `[-26°, +27°]`. With `defaultSteeringClampRatio = 0.9` (`-30°` / `+35°`) and `STEER_END_STATE = 126` (`HOLD`), the motor stopped short of target and kept pulsing at up to `75%` power against the rack.

## Goals / Non-Goals

**Goals:**
- Settle calibration stall detection cleanly within `STALL_HOLD_MS` even when `±1°` encoder chatter occurs at a mechanical stop.
- Eliminate continuous runtime steering PID buzz at full lock by commanding inside the unstrained `42124` travel and releasing active hold (`BRAKE`) upon arrival.

**Non-Goals:**
- Changing `STEER_CAL_MAX_POWER = 40` (Pass 1 and Pass 2 already settle in ~260 ms each once `±1°` chatter is ignored).
- Automatically migrating existing `localStorage` `HubProfile.steeringClampRatio` values (users can keep custom values or click **Reset Calibration** to adopt `0.75`).

## Decisions

1. **`2°` stall anchor deadband (`STALL_MOTION_MIN_DEG = 2`) in `StallTracker`.**
   - `STALL_SPEED_DEG_S * STALL_HOLD_MS = 5 * 0.25 = 1.25°`, so `< 2°` movement over `250 ms` is consistent with a stalled motor while ignoring `±1°` encoder quantization chatter.
   - `StallTracker` checks `now - lastMotionAt >= STALL_HOLD_MS` *before* checking `Math.abs(speedDegPerSec) < STALL_SPEED_DEG_S`, so velocity spikes from `±1°` chatter cannot delay detection once the anchor has remained within `±1°` for `STALL_HOLD_MS`.
   - Shared across both `runSteeringCalibrationFlow` and `SpeedCalibrationSession.start`.

2. **`STEER_END_STATE = 127` (`BRAKE`) instead of `126` (`HOLD`).**
   - Calibration centering (`calibration.ts`) already uses `127` (`BRAKE`) and stops silently at center.
   - Switching runtime `setSteering()` to `127` stops the Hub's internal PID from driving current indefinitely into friction or mechanical end-stops after completing `GoToAbsolutePosition`.
   - *Trade-off*: Under heavy lateral tire load while stationary, steering uses passive motor braking (`127`) rather than active closed-loop `HOLD` (`126`), avoiding continuous gear/motor strain.

3. **`42124` `defaultSteeringClampRatio = 0.75`.**
   - Measured unstrained `42124` steering stops sit at ~72–78% of the flexed calibration span (`[-26°, +27°]` vs `[-34°, +39°]`). `0.75` maps `±100%` steering to `~[-24°, +31°]` around `center = 4°`, keeping full-lock commands clear of mechanical end-stop flexing.

## Risks / Trade-offs

- [Stored hub profiles keep `steeringClampRatio: 0.9` until reset] → Documented in proposal/tasks; bench verification reminds the operator to run **Reset Calibration** once on existing hubs.
- [Passive `BRAKE` (`127`) has slightly less holding torque than active `HOLD` (`126`)] → Reversibly tunable in `src/core/constants.ts`; verify steering authority during driving on physical `42124`.
