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
`runSteeringCalibration()` SHALL require `READY`, capture epoch/run ID, enter `CALIBRATING`, reset `isSteeringReady()` false, home stops (`< 2°` chatter for `STALL_HOLD_MS`, `span >= MIN_STEER_SPAN_DEG`) into fixed `[leftLimit, rightLimit]` and `rawCenterPos`, run IMU roll trim if heading exists (else `rawCenterPos`), commit under `withHubLock` (`beforeCommit`), mark `isSteeringReady()` true, enter `READY`, and return `SteeringCalibrationResult`.

#### Scenario: Successful steering calibration computes center and persists limits
- **WHEN** `runSteeringCalibration()` detects left stall at `-110` and right stall at `+90` without IMU heading telemetry
- **THEN** it computes `rawCenterPos = -10`, commands `GoToAbsolutePosition` to `-10`, commits `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }` with `beforeCommit` under `withHubLock`, sets `isSteeringReady()` to `true`, transitions to `READY`, and returns `{ mode: 'homing-fallback', rawCenterPos: -10, finalCenterPos: -10, attempts: 0 }`

#### Scenario: Steering calibration detects stall despite ±1° mechanical stop chatter
- **WHEN** the steering motor hits a mechanical stop at `-33°` and alternates `-32° ↔ -33°` every ~45 ms with noisy velocity spikes
- **THEN** calibration detects the stall within `STALL_HOLD_MS` (+ polling interval) without waiting for `CALIBRATION_STALL_TIMEOUT_MS`, reverses for pass 2, and completes normally

#### Scenario: Steering calibration rejects stale completion after profile reset or forget
- **WHEN** `resetHubCalibration()`, `forgetHub()`, or a preset change advances the hub calibration epoch while `runSteeringCalibration()` is running
- **THEN** steering calibration stops the active motor without persisting stale limits or setting `isSteeringReady()` to `true`, returns connected `CALIBRATING` to `READY`, and rejects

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
`startSpeedCalibration()` SHALL require `READY` and `isSteeringReady()`, bind `tireDiameterMm`/`driveGearRatio`, reject if `targetDeg < 1`, enter `CALIBRATING`, wait for steering centering, drive (`SPEED_CAL_DRIVE_SPEED * drivePolarity`) until `|Δangle| >= targetDeg`, brake (`127`), wait for coast stop, and release (`0`). On stall or timeout, it SHALL brake (`127`), release (`0`), abort unsaved, reject, and return `READY`.

#### Scenario: Speed calibration rejects while driving
- **WHEN** `startSpeedCalibration()` is invoked while `getState() === 'DRIVING'`
- **THEN** the call rejects without entering `CALIBRATING`

#### Scenario: Non-positive computed calibration target rejects before driving
- **WHEN** `startSpeedCalibration()` computes `targetDeg < 1` (e.g. from an extreme `tireDiameterMm`)
- **THEN** the call rejects before starting the drive motor, state remains `READY`, and no motor command is sent

#### Scenario: Either drive polarity stops at the target encoder displacement
- **WHEN** steering is ready and the drive encoder moves by `+targetDeg` or `-targetDeg` (`targetDeg = Math.round((SPEED_CAL_TARGET_METERS / (Math.PI * tireDiameterMm / 1000)) * 360 * driveGearRatio)`) from its starting angle during a speed calibration run
- **THEN** the drive motor brakes (`StartPower(drivePort, 127)`), waits for drive coasting to settle, and releases to coast (`StartPower(drivePort, 0)`) in either case

#### Scenario: Speed calibration aborts on drive stall or timeout
- **WHEN** steering is ready and the drive motor stalls for `STALL_HOLD_MS` or fails to reach `targetDeg` within `SPEED_CAL_TIMEOUT_MS`
- **THEN** the drive motor brakes (`StartPower(drivePort, 127)`) and releases (`StartPower(drivePort, 0)`), calibration aborts without modifying `kCal`, the run rejects, and state returns to `READY`

#### Scenario: Speed calibration aborts on drive stall despite ±1° encoder chatter
- **WHEN** steering is ready and the drive motor stalls against an obstacle and reports `±1°` encoder chatter (`< 2°` from the stall anchor) with non-zero velocity spikes
- **THEN** speed calibration aborts within `STALL_HOLD_MS` (+ polling interval), sends brake (`StartPower(drivePort, 127)`) followed by coast release (`StartPower(drivePort, 0)`), and rejects without modifying `kCal`

#### Scenario: Speed calibration rejects before steering is calibrated
- **WHEN** `startSpeedCalibration()` is invoked in `READY` while `isSteeringReady()` is `false` (or `centerPos === null`)
- **THEN** the call rejects immediately without entering `CALIBRATING` or sending any motor command

#### Scenario: Speed calibration centers steering before driving
- **WHEN** `startSpeedCalibration()` starts after steering calibration saved `{ leftLimit: -110, rightLimit: 90, centerPos: -6 }`
- **THEN** the driver commands `GoToAbsolutePosition` to `-6` on `steerPort` and waits until steering settles near `-6` (or `STEER_ROLL_TRIM_SETTLE_MS` when telemetry is absent) before starting the 1m drive motor sweep

### Requirement: Calibration control interlock
While in `CALIBRATING`, `VehicleDriver` SHALL reject `setSpeed()`, `setSteering()`, and `brake()` calls so calibration routines retain exclusive actuator control.

#### Scenario: Teleop commands rejected during calibration
- **WHEN** `setSpeed(0.5)`, `setSteering(0.2)`, or `brake()` is called while `getState() === 'CALIBRATING'`
- **THEN** the call rejects with an error and emits no teleop motor commands

### Requirement: IMU straight-roll steering trim constants
`src/core/constants.ts` SHALL export canonical `STEER_ROLL_TRIM_*` constants: `METERS = 0.4`, `MIN_METERS = 0.2`, `SHRINK_RATIO = 0.75`, `MAX_STALL_RETRIES = 2`, `EARLY_YAW_DEG = 15`, `SPEED = 35`, `TIMEOUT_MS = 6000`, `SETTLE_MS = 250`, `DEADBAND_DEG = 2.0`, `GAIN = 0.35`, `MAX_STEP_DEG = 8`, `MAX_ATTEMPTS = 3`, and `MAX_OFFSET_RATIO = 0.5`.

#### Scenario: IMU straight-roll trim constants match canonical values
- **WHEN** driver modules or unit tests import `STEER_ROLL_TRIM_METERS` (0.4), `STEER_ROLL_TRIM_MIN_METERS` (0.2), `STEER_ROLL_TRIM_SHRINK_RATIO` (0.75), `STEER_ROLL_TRIM_MAX_STALL_RETRIES` (2), `STEER_ROLL_TRIM_EARLY_YAW_DEG` (15), `STEER_ROLL_TRIM_SPEED` (35), `STEER_ROLL_TRIM_TIMEOUT_MS` (6000), `STEER_ROLL_TRIM_SETTLE_MS` (250), `STEER_ROLL_TRIM_DEADBAND_DEG` (2.0), `STEER_ROLL_TRIM_GAIN` (0.35), `STEER_ROLL_TRIM_MAX_STEP_DEG` (8), `STEER_ROLL_TRIM_MAX_ATTEMPTS` (3), and `STEER_ROLL_TRIM_MAX_OFFSET_RATIO` (0.5)
- **THEN** every exported constant matches its specified canonical name and numeric value

### Requirement: IMU straight-roll steering trim
When IMU heading exists, `runSteeringCalibration()` SHALL wait for steering center, run up to `3` forward rolls (`<= 0.4 m` cap, `15°` early-yaw), wait for drive coast stop before sampling yaw and post-coast `actualDeg` return-reverse, shrink cap `0.75×` on forward stall (`>= 0.2 m`, `<= 2` retries), pick best `|Δyaw|`, release drive (`0`), or abort unsaved.

#### Scenario: Converges straight tracking across forward roll and return pass
- **WHEN** homing finds `[-110, 90]` (`rawCenterPos = -10`), forward roll 1 drifts `+12°` clockwise, return reverse repositions the car by exact post-coast `actualDeg`, and forward roll 2 at trimmed center `-14` (`step = round(-12 * 0.35) = -4`) drifts `+1.0°`
- **THEN** loop stops early inside `STEER_ROLL_TRIM_DEADBAND_DEG`, releases `StartPower(drivePort, 0)`, moves steering to `-14`, commits `{ leftLimit: -110, rightLimit: 90, centerPos: -14 }`, marks `isSteeringReady()` true, enters `READY`, and returns `mode: 'imu-roll'` with `attempts: 2`

#### Scenario: Finishes in one roll when initial homing is already within deadband
- **WHEN** forward roll 1 at `rawCenterPos` finishes `rollTargetDeg` (`0.4 m` nominal) with settled `|Δyaw| <= STEER_ROLL_TRIM_DEADBAND_DEG`
- **THEN** no return reverse or additional roll runs, drive brake hold is released (`StartPower(drivePort, 0)`), `finalCenterPos` equals `rawCenterPos`, and `SteeringCalibrationResult` resolves with `attempts: 1`

#### Scenario: Selects best measured center if yaw drift worsens or fails to converge
- **WHEN** forward roll 1 at `rawCenterPos` drifts `+6°`, and roll 2/3 at candidate centers drift `+14°` and `+10°`
- **THEN** `runSteeringCalibration()` selects `rawCenterPos` (lowest `|Δyaw|` = `6°`), releases `StartPower(drivePort, 0)`, commands `GoToAbsolutePosition` to that center, and persists it without applying a worse center

#### Scenario: Falls back to homing midpoint when Hub IMU telemetry is absent
- **WHEN** `runSteeringCalibration()` finishes stop-to-stop homing and `getHeadingDeg()` is `null`
- **THEN** no drive roll is executed, `{ leftLimit, rightLimit, centerPos: rawCenterPos }` commits cleanly, and `SteeringCalibrationResult` returns `mode: 'homing-fallback'`

#### Scenario: Shrinks roll cap on forward stall when enough clear space remains and discards stalled yaw
- **WHEN** forward attempt 1 stalls after traveling `actualDeg` such that `floor(actualDeg * 0.75) >= minRollTargetDeg` (even with huge impact-skewed yaw drift)
- **THEN** the driver brakes, discards the stalled pass yaw, waits for drive coast stop, shrinks the roll cap to `floor(actualDeg * 0.75)`, centers steering for the retry, reverses by exact post-coast `actualDeg`, and retries attempt 1 without consuming a trim attempt

#### Scenario: Aborts without saving when shrunk distance falls below minimum threshold or stall retries exhaust
- **WHEN** a forward roll stalls with `floor(actualDeg * 0.75) < minRollTargetDeg` (`STEER_ROLL_TRIM_MIN_METERS`) or exceeds `STEER_ROLL_TRIM_MAX_STALL_RETRIES`
- **THEN** the drive motor brakes (`StartPower(drivePort, 127)`) and releases (`StartPower(drivePort, 0)`), stored calibration is left unchanged, `isSteeringReady()` remains `false`, `CALIBRATING` returns to `READY`, and `runSteeringCalibration()` rejects with an insufficient clear-space error

#### Scenario: Stops forward roll early on excessive yaw drift and reverses exact actualDeg
- **WHEN** live `|Δyaw|` reaches `STEER_ROLL_TRIM_EARLY_YAW_DEG` (`15°`) mid-roll at partial displacement `actualDeg < rollTargetDeg`
- **THEN** the forward roll brakes early, waits for drive coasting to stop, trims steering using settled `deltaYaw`, and return-reverses by exact post-coast `actualDeg` rather than full `rollTargetDeg` before attempt 2

#### Scenario: Aborts without saving if return-reverse stalls or straight roll times out
- **WHEN** the drive motor stalls during a return-reverse pass or exceeds `STEER_ROLL_TRIM_TIMEOUT_MS` during any roll
- **THEN** the drive motor brakes (`StartPower(drivePort, 127)`) and releases (`StartPower(drivePort, 0)`), stored calibration is left unchanged, `isSteeringReady()` remains `false`, `CALIBRATING` returns to `READY`, and `runSteeringCalibration()` rejects

### Requirement: Save empirical speed calibration
`saveSpeedCalibration(measuredMeters)` SHALL require connected `CALIBRATING`, completed speed run, finite `measuredMeters > 0`, and matching `tireDiameterMm`, validating epoch and locked `beforeCommit` inside `withHubLock` before saving `kCal` and returning `READY`. `emergencyStop()`, disconnect, and epoch rotations clear pending runs (epoch rotation returns connected `CALIBRATING` to `READY`).

#### Scenario: Completed speed calibration run saves empirical kCal
- **WHEN** `startSpeedCalibration()` completes its target encoder travel and `saveSpeedCalibration(1.08)` is called
- **THEN** `kCal` is updated to `1.08 / theoreticalMeters` (`theoreticalMeters = (targetDeg / 360 / driveGearRatio) * Math.PI * (tireDiameterMm / 1000)`), persisted in the active `HubProfile`, and state returns to `READY`

#### Scenario: Early save before run completion is rejected
- **WHEN** `saveSpeedCalibration(1.0)` is called while `startSpeedCalibration()` is still in progress and has not reached `targetDeg`
- **THEN** `saveSpeedCalibration()` rejects without persisting `kCal`, motor calibration state remains governed by the active run, and the driver does not enter `READY` prematurely

#### Scenario: Save after tire diameter change is rejected
- **WHEN** `tireDiameterMm` changes after `startSpeedCalibration()` starts or completes and `saveSpeedCalibration(1.0)` is subsequently called
- **THEN** the epoch rotation clears the pending speed run, returns connected `CALIBRATING` to `READY`, and `saveSpeedCalibration(1.0)` rejects without persisting a stale `kCal`

#### Scenario: Save after calibration reset with unchanged diameter is rejected
- **WHEN** `resetHubCalibration()` clears calibration after `startSpeedCalibration()` starts or completes (even with `tireDiameterMm` unchanged) and `saveSpeedCalibration(1.0)` is called
- **THEN** the pending speed run clears, connected `CALIBRATING` returns to `READY`, and `saveSpeedCalibration(1.0)` rejects without persisting a stale `kCal`

#### Scenario: Save after forgetting hub is rejected even if profile is recreated
- **WHEN** `forgetHub()` deletes the hub after `startSpeedCalibration()` starts or completes, the same `hubId` is recreated, and `saveSpeedCalibration(1.0)` is called
- **THEN** saving the stale run's `kCal` is rejected without overwriting the recreated profile

#### Scenario: Stale speed save after emergency stop or disconnect is rejected
- **WHEN** `startSpeedCalibration()` finishes, `emergencyStop()` or BLE disconnect occurs, and `saveSpeedCalibration(1.0)` is then called
- **THEN** `saveSpeedCalibration()` rejects without modifying `kCal`, and `EMERGENCY_STOP` or `DISCONNECTED` remains active

### Requirement: Speed calibration theoretical distance readout
`getSpeedCalibrationTheoreticalMeters()` SHALL return the theoretical floor distance in meters for the active or completed speed calibration run's bound `(targetDeg, tireDiameterMm, driveGearRatio)`, or for the active profile's current `(tireDiameterMm, driveGearRatio)` and `SPEED_CAL_TARGET_METERS` when no speed run is pending.

#### Scenario: Completed speed run reports bound theoretical meters
- **WHEN** `startSpeedCalibration()` completes for `tireDiameterMm` and `driveGearRatio`
- **THEN** `getSpeedCalibrationTheoreticalMeters()` returns the exact `theoreticalMeters` denominator used by `saveSpeedCalibration(measuredMeters)`

#### Scenario: Idle session reports theoretical meters from active profile
- **WHEN** no speed calibration run is pending and `getSpeedCalibrationTheoreticalMeters()` is called
- **THEN** it returns `(computeSpeedCalTargetDeg(tireDiameterMm, driveGearRatio) / 360 / driveGearRatio) * Math.PI * (tireDiameterMm / 1000)` for the active profile
