# Spec Delta

## MODIFIED Requirements

### Requirement: Steering auto-homing calibration
`runSteeringCalibration()` SHALL require `state === 'READY'`, capture hub epoch, enter `CALIBRATING`, drive both ways at `STEER_CAL_SPEED` / `STEER_CAL_MAX_POWER` until stall (ignoring `< 2°` chatter around the stall anchor for `STALL_HOLD_MS`) or `CALIBRATION_STALL_TIMEOUT_MS`, validate `leftLimit < rightLimit` (`span >= MIN_STEER_SPAN_DEG`), center, atomically persist limits with epoch check, set `isSteeringReady()` `true`, and return `READY`.

#### Scenario: Successful steering calibration computes center and persists limits
- **WHEN** `runSteeringCalibration()` detects left stall at `-110` and right stall at `+90`
- **THEN** it computes `centerPos = -10`, commands `GoToAbsolutePosition` to `-10`, persists `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }`, sets `isSteeringReady()` to `true`, and transitions to `READY`

#### Scenario: Steering calibration detects stall despite ±1° mechanical stop chatter
- **WHEN** the steering motor hits a mechanical stop at `-33°` and alternates `-32° ↔ -33°` every ~45 ms with noisy velocity spikes
- **THEN** calibration detects the stall within `STALL_HOLD_MS` (+ polling interval) without waiting for `CALIBRATION_STALL_TIMEOUT_MS`, reverses for pass 2, and completes normally

#### Scenario: Steering calibration rejects stale completion after profile reset or forget
- **WHEN** `resetHubCalibration()`, `forgetHub()`, or a preset change advances the hub calibration epoch while `runSteeringCalibration()` is running
- **THEN** steering calibration stops without persisting stale limits or setting `isSteeringReady()` to `true`, and rejects

#### Scenario: Steering calibration rejects while driving
- **WHEN** `runSteeringCalibration()` is invoked while `getState() === 'DRIVING'`
- **THEN** the call rejects without stopping the active drive or switching the watchdog away from drive telemetry

#### Scenario: Steering calibration times out if no stall occurs
- **WHEN** the steering motor fails to stall within `CALIBRATION_STALL_TIMEOUT_MS`
- **THEN** the driver stops the steering motor, aborts calibration, rejects the promise, and leaves stored calibration unchanged

#### Scenario: Steering calibration rejects zero-span mechanical jam
- **WHEN** `Math.abs(rightLimit - leftLimit) < MIN_STEER_SPAN_DEG`
- **THEN** calibration fails without overwriting stored limits and restores `READY` (or `EMERGENCY_STOP` on fault)

### Requirement: Speed calibration run
`startSpeedCalibration()` SHALL require `state === 'READY'`, bind `tireDiameterMm`/`driveGearRatio`, reject if `targetDeg < 1`, enter `CALIBRATING`, and drive (`SPEED_CAL_DRIVE_SPEED * drivePolarity`) until `|Δangle| >= targetDeg` (`SPEED_CAL_TARGET_METERS`), then stop. On stall (`|deg/s| < STALL_SPEED_DEG_S` or `< 2°` from stall anchor for `STALL_HOLD_MS`) or `SPEED_CAL_TIMEOUT_MS`, it SHALL stop, abort without saving, reject, and return `READY`.

#### Scenario: Speed calibration rejects while driving
- **WHEN** `startSpeedCalibration()` is invoked while `getState() === 'DRIVING'`
- **THEN** the call rejects without entering `CALIBRATING`

#### Scenario: Non-positive computed calibration target rejects before driving
- **WHEN** `startSpeedCalibration()` computes `targetDeg < 1` (e.g. from an extreme `tireDiameterMm`)
- **THEN** the call rejects before starting the drive motor, state remains `READY`, and no motor command is sent

#### Scenario: Either drive polarity stops at the target encoder displacement
- **WHEN** the drive encoder moves by `+targetDeg` or `-targetDeg` (`targetDeg = Math.round((SPEED_CAL_TARGET_METERS / (Math.PI * tireDiameterMm / 1000)) * 360 * driveGearRatio)`) from its starting angle during a speed calibration run
- **THEN** the drive motor stops in either case

#### Scenario: Speed calibration aborts on drive stall or timeout
- **WHEN** the drive motor stalls for `STALL_HOLD_MS` or fails to reach `targetDeg` within `SPEED_CAL_TIMEOUT_MS`
- **THEN** the drive motor stops, calibration aborts without modifying `kCal`, the run rejects, and state returns to `READY`

#### Scenario: Speed calibration aborts on drive stall despite ±1° encoder chatter
- **WHEN** the drive motor stalls against an obstacle and reports `±1°` encoder chatter (`< 2°` from the stall anchor) with non-zero velocity spikes
- **THEN** speed calibration aborts within `STALL_HOLD_MS` (+ polling interval), sends brake (`StartPower(drivePort, 127)`), and rejects without modifying `kCal`
