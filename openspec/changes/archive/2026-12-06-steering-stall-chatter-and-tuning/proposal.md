# Proposal

## Why

Physical `42124` bench traces revealed two steering issues: (1) `±1°` encoder chatter at mechanical stops repeatedly reset calibration stall detection for ~2.9 seconds, causing loud motor stalling and voltage sag before reversing; (2) runtime `setSteering(±1)` commanded `±90%` of the flexed calibration limits (`-30°` / `+35°`) past the unstrained physical lock (`~[-26°, +27°]`) while `STEER_END_STATE = 126` (`HOLD`) kept the Hub's internal PID buzzing indefinitely at up to `75%` power.

## What Changes

- Add a `2°` motion deadband (`STALL_MOTION_MIN_DEG = 2`) to calibration stall detection (`runSteeringCalibrationFlow` and `SpeedCalibrationSession`) and evaluate elapsed motionless hold before velocity-based hold so `±1°` chatter at stops settles within `STALL_HOLD_MS`.
- Change `STEER_END_STATE` from `126` (`HOLD`) to `127` (`BRAKE`) in `src/core/constants.ts`.
- Change `42124` `defaultSteeringClampRatio` from `0.9` to `0.75` in `src/core/catalog.ts`.
- Add unit tests and an `src/__integration__/` regression test replaying the recorded `42124` steering chatter trace and asserting `127` end state and `0.75` clamp mapping.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `vehicle-calibration`: Ignore `±1°` encoder chatter (`< 2°` from the stall anchor) when tracking `STALL_HOLD_MS` during steering and speed calibration.
- `vehicle-driver`: Update canonical `STEER_END_STATE` from `126` (`HOLD`) to `127` (`BRAKE`).
- `vehicle-catalog`: Update baseline `42124` `defaultSteeringClampRatio` from `0.9` to `0.75`.

## Impact

- Code: `src/driver/calibration.ts`, `src/core/constants.ts`, `src/core/catalog.ts`, co-located unit tests (`src/driver/calibration-braking.test.ts`, `src/core/catalog.test.ts`, `src/core/storage.test.ts`, `src/driver/vehicle-driver.test.ts`), and `src/__integration__/driver-lifecycle.test.ts`.
- Existing stored `HubProfile` entries in `localStorage` keep their saved `steeringClampRatio` until `resetHubCalibration()` or `forgetHub()` is called.
