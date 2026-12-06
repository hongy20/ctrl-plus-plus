# vehicle-calibration Specification

## Purpose

Defines steering auto-homing calibration, two-step 1-meter empirical speed calibration, calibration epoch invalidation, and actuator interlocks during calibration.

## Requirements

### Requirement: Calibration tuning constants
The driver SHALL export and enforce the calibration tuning constants `STALL_SPEED_DEG_S = 5`, `STALL_HOLD_MS = 250`, `CALIBRATION_STALL_TIMEOUT_MS = 5000`, `STEER_CAL_SPEED = 30`, `STEER_CAL_MAX_POWER = 40`, `MIN_STEER_SPAN_DEG = 20`, `SPEED_CAL_TARGET_METERS = 1.0`, `SPEED_CAL_DRIVE_SPEED = 40`, and `SPEED_CAL_TIMEOUT_MS = 10000`.

#### Scenario: Calibration constants are exported by name
- **WHEN** consumer modules or unit tests import driver calibration constants
- **THEN** every calibration constant matches its specified canonical name and value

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

### Requirement: Save or cancel empirical speed calibration
`saveSpeedCalibration(measuredMeters)` SHALL require `state === 'CALIBRATING'`, active connection, completed run, finite `measuredMeters > 0`, and matching `tireDiameterMm`, atomically validating epoch and persisting `kCal` under per-hub lock before returning `READY`; `emergencyStop()` and disconnect clear pending runs. `cancelSpeedCalibration()` aborts the run, clears its timeout/callbacks, cuts power if connected, and returns `READY` only from connected `CALIBRATING`.

#### Scenario: Completed speed calibration run saves empirical kCal
- **WHEN** `startSpeedCalibration()` completes its target encoder travel and `saveSpeedCalibration(1.08)` is called
- **THEN** `kCal` is updated to `1.08 / theoreticalMeters` (`theoreticalMeters = (targetDeg / 360 / driveGearRatio) * Math.PI * (tireDiameterMm / 1000)`), persisted in the active `HubProfile`, and state returns to `READY`

#### Scenario: Early save before run completion is rejected
- **WHEN** `saveSpeedCalibration(1.0)` is called while `startSpeedCalibration()` is still in progress and has not reached `targetDeg`
- **THEN** `saveSpeedCalibration()` rejects without persisting `kCal`, motor calibration state remains governed by the active run, and the driver does not enter `READY` prematurely

#### Scenario: Save after tire diameter change is rejected
- **WHEN** `tireDiameterMm` changes after `startSpeedCalibration()` starts and `saveSpeedCalibration(1.0)` is subsequently called
- **THEN** `saveSpeedCalibration()` rejects without persisting a stale `kCal`

#### Scenario: Save after calibration reset with unchanged diameter is rejected
- **WHEN** `resetHubCalibration()` clears calibration after `startSpeedCalibration()` starts or completes (even with `tireDiameterMm` unchanged) and `saveSpeedCalibration(1.0)` is called
- **THEN** `saveSpeedCalibration()` rejects without persisting a stale `kCal`

#### Scenario: Save after forgetting hub is rejected even if profile is recreated
- **WHEN** `forgetHub()` deletes the hub after `startSpeedCalibration()` starts or completes, the same `hubId` is recreated, and `saveSpeedCalibration(1.0)` is called
- **THEN** `saveSpeedCalibration()` rejects without persisting a stale `kCal`

#### Scenario: Canceling speed calibration restores READY without saving
- **WHEN** `cancelSpeedCalibration()` is called during or after `startSpeedCalibration()` while `getState() === 'CALIBRATING'` and BLE is connected
- **THEN** the active run aborts, its `SPEED_CAL_TIMEOUT_MS` timeout and callbacks are cleared/ignored, motor power cuts to `0`, `kCal` is unchanged, and state returns to `READY`

#### Scenario: Canceled speed calibration timer cannot interfere with a later drive
- **WHEN** `startSpeedCalibration()` is canceled via `cancelSpeedCalibration()`, the user immediately begins driving via `setSpeed()`, and `SPEED_CAL_TIMEOUT_MS` later elapses
- **THEN** no stale timeout or callback from the canceled run stops the drive motor or alters driver state

#### Scenario: Canceling speed calibration after emergency stop or disconnect preserves safety state
- **WHEN** `emergencyStop()` or BLE disconnect occurs after `startSpeedCalibration()`, and `cancelSpeedCalibration()` is subsequently called
- **THEN** pending speed calibration state clears without modifying `kCal`, and `EMERGENCY_STOP` or `DISCONNECTED` is preserved without enabling drive commands

#### Scenario: Stale speed save after emergency stop or disconnect is rejected
- **WHEN** `startSpeedCalibration()` finishes, `emergencyStop()` or BLE disconnect occurs, and `saveSpeedCalibration(1.0)` is then called
- **THEN** `saveSpeedCalibration()` rejects without modifying `kCal`, and `EMERGENCY_STOP` or `DISCONNECTED` remains active

### Requirement: Calibration control interlock
While in `CALIBRATING`, `VehicleDriver` SHALL reject `setSpeed()`, `setSteering()`, and `brake()` calls so calibration routines retain exclusive actuator control.

#### Scenario: Teleop commands rejected during calibration
- **WHEN** `setSpeed(0.5)`, `setSteering(0.2)`, or `brake()` is called while `getState() === 'CALIBRATING'`
- **THEN** the call rejects with an error and emits no teleop motor commands
