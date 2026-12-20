# Proposal

## Why

Issue #57 reports that steering moves commanded while the car is parked on the ground stall against tire scrub or stop short of their target, and then fail to correct once driving begins. In the attached debug trace (`GoToAbsolutePosition` at speed `12`, max power `75`), target `+27` stayed at `7-8°`, target `+45` moved only from `8°` to `9°`, and targets `-7` and `+9` settled at `-9°` and `+7°`; after `250 ms` the stall-settle release cut steering power and forgot the target, so starting to drive never re-sent it and the car steered off course.

## What Changes

- Define steering target completion as within `±1°` of the commanded target angle; a `2°` offset (such as `-9°` vs `-7°` or `+7°` vs `+9°`) counts as a miss.
- Remember the latest commanded steering target across manual steering, heading hold corrections, U-turn steering, and post-stop recentering, and keep it across passive-brake release in `READY`.
- Keep the existing `250 ms` settle/stall and `1500 ms` fallback release to silent passive braking in `READY` so the steering motor does not buzz while parked.
- Hold steering continuously while in `DRIVING`: suppress stall-settle release during `DRIVING`, and re-send the remembered target (simple re-send, without overshoot-and-return) whenever measured steering angle differs from the target by more than `1°`, rate-limited to at most once every `150 ms`.
- Use heading hold's latest steering correction as the remembered target when heading hold is engaged so the correction loop never fights heading hold.
- Resume post-stop settle release when returning from `DRIVING` to `READY` (clean stop, full brake to stop, drive stall `Blocked`, or U-turn end), and disable corrections during `CALIBRATING`, `EMERGENCY_STOP`, `DISCONNECTED`, low-battery cutoff, or disconnect.
- Raise steering positioning speed (`STEER_SPEED = 50`), pause `steer:correct` while steering is actively moving toward target or while heading hold is engaged, and add filtered PID yaw-rate damping with softer integral gain and saturation anti-windup to heading hold to eliminate left-right oscillation while driving forward and in reverse.
- Clear the remembered target whenever session steering calibration is cleared.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `vehicle-driver`: Replaces `Full-range calibrated steering control` with `Calibrated steering range and parked release` (Ready-only release) and `Steering target hold while driving` (`±1°` reached, remembered target, non-interrupting rate-limited re-send while Driving, paused during heading hold).
- `heading-hold`: Updates `Direction-aware steering correction` to include filtered derivative yaw-rate damping and saturation anti-windup alongside proportional and steady-bias terms.

## Impact

- **Driver & constants**: `src/driver/vehicle-driver.ts`, `src/driver/steering-release.ts`, `src/core/constants.ts`.
- **Tests**: Co-located unit tests (`src/driver/vehicle-driver.test.ts`, `src/driver/steering-release.test.ts`) and an integration regression under `src/__integration__/steering-target-hold.test.ts` replaying the issue #57 trace pattern against `MockHubAdapter`.
- **Hardware verification**: Physical LEGO Technic `42124` bench check to confirm rolling recovery and observe whether the hub's internal position window ignores re-sends of `2°` misses.
- **Scope separation**: Independent of the in-progress `mobile-cockpit-ui` change; UI steering actual-vs-target gauge and any aim-past-and-return workaround remain out of scope.
- **Session-only BLE**: Uses only volatile `GoToAbsolutePosition` and `StartPower` commands; never persists Hub properties or modifies hub firmware.
