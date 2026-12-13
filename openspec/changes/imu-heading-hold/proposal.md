# Proposal

## Why

On the floor, `Steer 0%` does not guarantee straight driving. A physical `42124` bench trace (2026-12-08, forward run at `0.72 m/s` right after `Steer 0%`) showed:
- The steering encoder (port `0x01`) stayed at `-1…0°` the whole time, so the steering motor reached and held its target.
- Hub IMU raw yaw (`0x63`, axis 0) still moved `19° → 6° → 58°`, a net drift of about `39°` over roughly 1.6 m of encoder travel (`-3178°`).

So the error comes from play in the steering linkage and tyre scrub after the floor resisted the re-centre, not from the motor stopping short. Sending the steering command again cannot fix that. Only a closed loop on the measured body yaw can, and the vehicle already streams yaw from the Hub IMU (`imu-calibration-flow`).

Steering calibration traces from 2026-12-12 add more evidence:
- Homing finds the same stops lifted (`-29 / +42`) and on the floor (`-27 / +41`), so the limits are correct.
- Calibration then centres and holds steering at `STEER_CAL_MAX_POWER = 40`, while driving holds it at `STEER_MAX_POWER = 75`. On the floor, centring stopped at `11` instead of `7`, and the rolling wheels pushed the steering from `10` to `1` during the IMU straight roll.
- The trim therefore measures under a weaker hold than real driving uses. Forward rolls drifted strongly while reverse rolls barely changed heading, which confirms that the correction must depend on direction.

## What Changes

- Add an IMU **heading hold**. When the user's steering command is centred (`|angleNorm| < HEADING_HOLD_STEER_DEADBAND`), the commanded drive speed is non-zero, steering is calibrated, and IMU heading is fresh, the driver records a reference heading and continuously trims the steering position around `centerPos` to keep the body yaw on that reference.
- The correction sign follows the commanded drive direction (it flips when reversing). The controller resets and records a new reference on every engagement: a start from standstill, a change of direction, or steering returning to centre.
- The correction is bounded (`HEADING_HOLD_MAX_CORRECTION_NORM`), rate-limited (`HEADING_HOLD_MAX_HZ`, minimum step), and only acts while the vehicle is actually moving.
- The heading hold turns off at once on any of these: user steering outside the deadband, zero speed or the end of a brake ramp, stale or missing IMU data, emergency stop, low-battery cutoff, disconnect, calibration, or a hub epoch change. When it turns off because the vehicle stopped, steering goes back to exactly `centerPos`. When it turns off because the user steered, the user's command wins and the hold sends no further steering.
- Expose `session.drive.setHeadingHoldEnabled()`, `isHeadingHoldEnabled()` (session-scoped, on by default) and `getHeadingHoldStatus()`. Add `state` debug log entries when the hold engages or disengages.
- Bench UI: a `Heading Hold` toggle and a live readout (reference, error, correction).
- Calibration hold power: after homing, every calibration steering `GoToAbsolutePosition` uses `STEER_MAX_POWER`, the same as runtime steering. That covers the fallback centre, roll-trim re-centring, the final centre, and speed-calibration centring. Only the homing stop-seeking pushes stay at `STEER_CAL_MAX_POWER`. The IMU trim then measures centre under the same hold as real driving.

## Capabilities

### New Capabilities

- `heading-hold`: Closed-loop, IMU-based straight-line keeping while the user's steering command is centred. Covers engage/disengage rules, the direction-aware bounded correction, safety overrides, the session API, and the Bench readout.

### Modified Capabilities

- `vehicle-calibration`: Adds a requirement that calibration steering positioning after homing uses the driving hold power (`STEER_MAX_POWER`).

Like `drive-stall-detection`, the hold is layered on the driver, and the session and bench requirements are added inside the new capability. The existing `setSteering` mapping is unchanged: a centred user command still maps to `centerPos` whenever the hold is inactive.

## Impact

- **Code**: `src/core/constants.ts` (tuning constants), `src/driver/heading-hold.ts` (new pure controller), `src/driver/vehicle-driver.ts` (hooks into `setSteering`, `setSpeed`, brake, IMU telemetry and safety paths, plus speed-cal centring power), `src/driver/calibration.ts` (post-homing hold power), `src/session/vehicle-session.ts`, `src/bench/BenchApp.tsx`.
- **Tests**: co-located unit tests (`heading-hold.test.ts`, `vehicle-driver.test.ts`, `calibration-braking.test.ts`, `vehicle-session.test.ts`, `BenchApp.test.tsx`) and a `src/__integration__/` regression based on the drift pattern in the 2026-12-08 bench trace.
- **Hardware/protocol**: only existing volatile `GoToAbsolutePosition` steering writes. No new LWP messages and nothing persisted on the hub.
- **Sequencing/dependencies**: requires `imu-calibration-flow`'s IMU heading, plus physical confirmation of `imuYawPolarity` (its task 5.2). `autonomous-u-turn` must suspend the hold while a maneuver owns steering.
