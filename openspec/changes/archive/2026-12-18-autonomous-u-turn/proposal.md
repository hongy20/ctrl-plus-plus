# Proposal

## Why

Executing a clean 180° U-turn manually in a narrow hallway or room is tedious on touch controls, requiring repeated full-lock forward and reverse cycles without slamming into walls. With calibrated steering and continuous Hub IMU yaw heading (`imu-calibration-flow`) plus drive stall awareness (`drive-stall-detection`), the buggy can execute a closed-loop multi-point U-turn automatically—completing smoothly in one arc in open space, switching to a multi-point K-turn when a leg detects a wall stall in narrow spaces, and aborting safely if trapped in an impassable corridor.

## What Changes

- Add a closed-loop `UTurnController` (`src/driver/maneuvers.ts`), `UTurnDirection`, and `UTurnResult` (`src/core/contracts.ts`) exposed via `VehicleDriver.runUTurn(direction?: UTurnDirection)` operating inside `DRIVING` (starting from connected `READY` with `isSteeringReady()` and live IMU heading telemetry).
- Alternate forward full-lock `direction` legs and reverse opposite-lock legs (up to `UTURN_MAX_LEGS = 7`) at low speed (`UTURN_SPEED_MPS = 0.25`, `useProfile = 0` for crisp start/stop), advancing to the next leg on `UTURN_MAX_LEG_METERS` (`0.6 m`), `UTURN_LEG_TIMEOUT_MS` (`6000 ms`), or short-grace obstacle stall (`UTURN_STALL_GRACE_MS = 350`, `UTURN_STALL_WINDOW_MS = 250` with signed direction progress and `< 2°` chatter deadband), and finishing once cumulative signed yaw progress reaches `UTURN_TARGET_YAW_DEG - UTURN_YAW_TOLERANCE_DEG` (`172°`) by braking to zero and centering steering.
- Add a trapped-corridor safeguard: two consecutive stalled legs making less than `UTURN_TRAPPED_MIN_YAW_DEG` (`5°`) yaw progress and `UTURN_TRAPPED_MIN_METERS` (`0.05 m`) wheel travel abort cleanly (`reason: 'trapped'`) rather than grinding indefinitely against obstacles.
- Guarantee instant human/safety override: `setSpeed()`, `setSteering()`, `brake()`, `emergencyStop()`, `disconnect()`, low-battery cutoff, watchdog silence, and hub epoch rotation abort any active U-turn synchronously without stale maneuver packets (`reason: 'aborted'`).
- Expose `session.drive.runUTurn(direction?)`, `session.drive.isManeuverActive()`, and `SessionCapabilities.canRunUTurn`, plus `U-Turn Left` and `U-Turn Right` controls with status readout in `BenchApp`.

## Capabilities

### New Capabilities

- `autonomous-u-turn`: Closed-loop multi-point U-turn maneuver using calibrated steering, calibrated wheel travel, stall-assisted wall reversal, trapped-corridor protection, and continuous Hub IMU yaw heading.

### Modified Capabilities

_None._ (Additive capability layered cleanly on `imu-calibration-flow` and `drive-stall-detection`.)

## Impact

- **Code**: `src/core/constants.ts`, `src/core/contracts.ts`, `src/driver/maneuvers.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`, `src/bench/BenchApp.tsx`.
- **Tests**: Co-located unit/component tests (`src/driver/maneuvers.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/bench/BenchApp.test.tsx`) plus integration regressions in `src/__integration__/driver-lifecycle.test.ts`.
- **Sequencing**: Apply after `imu-calibration-flow` and `drive-stall-detection`.
