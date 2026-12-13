# Spec Delta

## ADDED Requirements

### Requirement: Calibration steering positioning uses driving hold power
After the mechanical-stop homing pushes, every steering `GoToAbsolutePosition` sent by steering or speed calibration SHALL use `STEER_MAX_POWER` with `STEER_END_STATE`, the same hold power as runtime `setSteering`. This covers the homing-fallback centre, roll-trim re-centring before each forward or reverse roll, the final centre, and speed-calibration centring. Only the homing stop-seeking `StartSpeed` pushes SHALL keep using `STEER_CAL_MAX_POWER`.

#### Scenario: Roll-trim centres steering with driving hold power
- **WHEN** `runSteeringCalibration()` re-centres steering to the candidate `centerPos` before an IMU straight roll
- **THEN** the `GoToAbsolutePosition` command uses `STEER_MAX_POWER` and `STEER_END_STATE`

#### Scenario: Homing pushes stay gentle
- **WHEN** `runSteeringCalibration()` seeks the left and right mechanical stops
- **THEN** the `StartSpeed` commands use `STEER_CAL_SPEED` and `STEER_CAL_MAX_POWER`

#### Scenario: Speed calibration centres with driving hold power
- **WHEN** `startSpeedCalibration()` centres steering before the 1m drive
- **THEN** the `GoToAbsolutePosition` command uses `STEER_MAX_POWER` and `STEER_END_STATE`
