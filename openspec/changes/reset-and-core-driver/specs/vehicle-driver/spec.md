# Spec Delta

## Purpose

Defines the vehicle runtime state machine, calibration workflows, closed-loop speed and steering mappings, progressive braking, telemetry watchdog, emergency stop, and low-battery protection.

## ADDED Requirements

### Requirement: Calibration tuning constants
The driver SHALL export and enforce the calibration tuning constants `STALL_SPEED_DEG_S = 5`, `STALL_HOLD_MS = 250`, `CALIBRATION_STALL_TIMEOUT_MS = 5000`, `STEER_CAL_SPEED = 30`, `STEER_CAL_MAX_POWER = 40`, `MIN_STEER_SPAN_DEG = 20`, `SPEED_CAL_TARGET_METERS = 1.0`, `SPEED_CAL_DRIVE_SPEED = 40`, and `SPEED_CAL_TIMEOUT_MS = 10000`.

#### Scenario: Calibration constants are exported by name
- **WHEN** consumer modules or unit tests import driver calibration constants
- **THEN** every calibration constant matches its specified canonical name and value

### Requirement: Control and safety tuning constants
The driver SHALL export and enforce the control and safety tuning constants `BRAKE_TICK_HZ = 20`, `BRAKE_MAX_DECEL_MPS2 = 2.0`, `HOLD_BRAKE_SPEED_MPS = 0.05`, `WATCHDOG_TIMEOUT_MS = 1000`, `WATCHDOG_POLL_HZ = 5`, `LOW_BATTERY_CUTOFF_PCT = 10`, and `LOW_BATTERY_WARNING_PCT = 20`.

#### Scenario: Control and safety constants are exported by name
- **WHEN** consumer modules or unit tests import driver control and safety constants
- **THEN** every constant matches its specified canonical name and value

### Requirement: Connection handshake and volatile session initialization
Upon `connect()`, `VehicleDriver` SHALL transition from `DISCONNECTED` through `CONNECTING`, query Hub Properties `0x01..0x0D` read-only, enable Battery (`0x06`) updates, load or create the `HubProfile`, set the Hub LED (`0x32`) to `profile.ledColor`, subscribe to drive and steer encoder positions (Mode `0x02`) and Hub Temperature (`0x3D`, Mode `0x00`), track Attached I/O (`0x04`), and enter `READY`.

#### Scenario: Successful connection initializes profile and telemetry subscriptions
- **WHEN** `driver.connect()` completes on a connected `HubAdapter`
- **THEN** `driver.getState()` becomes `READY`, `driver.getHubProfile()` returns the active `HubProfile`, Hub LED is set, and property/port subscriptions have been sent

#### Scenario: Failed handshake disconnects cleanly
- **WHEN** an error occurs during the initialization handshake after GATT connection
- **THEN** the driver disconnects the adapter and returns to `DISCONNECTED`

### Requirement: Steering auto-homing calibration
`calibrateSteering()` SHALL enter `CALIBRATING`, drive the steer motor in both directions at `STEER_CAL_SPEED` / `STEER_CAL_MAX_POWER` (respecting `steerPolarity`) until stall (`|deg/s| < STALL_SPEED_DEG_S` for `STALL_HOLD_MS`) or `CALIBRATION_STALL_TIMEOUT_MS` timeout, validate span `>= MIN_STEER_SPAN_DEG`, center to `Math.round((leftLimit + rightLimit) / 2)`, persist limits, and return to `READY`.

#### Scenario: Successful steering calibration computes center and persists limits
- **WHEN** `calibrateSteering()` detects left stall at `-110` and right stall at `+90`
- **THEN** it computes `centerPos = -10`, commands `GoToAbsolutePosition` to `-10`, persists `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }`, and transitions to `READY`

#### Scenario: Steering calibration times out if no stall occurs
- **WHEN** the steering motor fails to stall within `CALIBRATION_STALL_TIMEOUT_MS`
- **THEN** the driver stops the steering motor, aborts calibration, rejects the promise, and leaves stored calibration unchanged

#### Scenario: Steering calibration rejects zero-span mechanical jam
- **WHEN** `Math.abs(rightLimit - leftLimit) < MIN_STEER_SPAN_DEG`
- **THEN** calibration fails without overwriting stored limits and restores `READY` (or `EMERGENCY_STOP` on fault)

### Requirement: Speed calibration run
`startSpeedCalRun()` SHALL bind to the active `tireDiameterMm`, enter `CALIBRATING`, drive forward (`SPEED_CAL_DRIVE_SPEED * drivePolarity`) until `Math.abs(currentAngleDeg - startAngleDeg) >= targetDeg` (`SPEED_CAL_TARGET_METERS`), then stop. On drive stall (`|deg/s| < STALL_SPEED_DEG_S` for `STALL_HOLD_MS`) or `SPEED_CAL_TIMEOUT_MS` timeout, it SHALL stop the motor, abort without saving, reject, and return to `READY`.

#### Scenario: Either drive polarity stops at the target encoder displacement
- **WHEN** the drive encoder moves by `+targetDeg` or `-targetDeg` (`targetDeg = Math.round((SPEED_CAL_TARGET_METERS / (Math.PI * tireDiameterMm / 1000)) * 360)`) from its starting angle during a speed calibration run
- **THEN** the drive motor stops in either case

#### Scenario: Speed calibration aborts on drive stall or timeout
- **WHEN** the drive motor stalls for `STALL_HOLD_MS` or fails to reach `targetDeg` within `SPEED_CAL_TIMEOUT_MS`
- **THEN** the drive motor stops, calibration aborts without modifying `kCal`, the run rejects, and state returns to `READY`

### Requirement: Save or cancel empirical speed calibration
`saveSpeedCal(measuredMeters)` SHALL reject without modifying `kCal` or exiting `CALIBRATING` if the run is incomplete, `measuredMeters` is not positive and finite, `tireDiameterMm` changed, or calibration was reset since `startSpeedCalRun()`; otherwise it SHALL persist `kCal = measuredMeters / theoreticalMeters` and return to `READY`. `cancelSpeedCal()` SHALL stop the motor and return to `READY`.

#### Scenario: Completed speed calibration run saves empirical kCal
- **WHEN** `startSpeedCalRun()` completes its target encoder travel and `saveSpeedCal(1.08)` is called
- **THEN** `kCal` is updated to `1.08 / theoreticalMeters`, persisted in the active `HubProfile`, and state returns to `READY`

#### Scenario: Early save before run completion is rejected
- **WHEN** `saveSpeedCal(1.0)` is called while `startSpeedCalRun()` is still in progress and has not reached `targetDeg`
- **THEN** `saveSpeedCal()` rejects without persisting `kCal`, motor calibration state remains governed by the active run, and the driver does not enter `READY` prematurely

#### Scenario: Save after tire diameter change is rejected
- **WHEN** `tireDiameterMm` changes after `startSpeedCalRun()` starts and `saveSpeedCal(1.0)` is subsequently called
- **THEN** `saveSpeedCal()` rejects without persisting a stale `kCal`

#### Scenario: Save after calibration reset with unchanged diameter is rejected
- **WHEN** `resetHubCalibration()` clears calibration after `startSpeedCalRun()` starts or completes (even with `tireDiameterMm` unchanged) and `saveSpeedCal(1.0)` is called
- **THEN** `saveSpeedCal()` rejects without persisting a stale `kCal`

#### Scenario: Canceling speed calibration restores READY without saving
- **WHEN** `cancelSpeedCal()` is called during or after `startSpeedCalRun()` before saving
- **THEN** motor power is cut to `0`, `kCal` is not modified, and state returns to `READY`

### Requirement: Calibration control interlock
While in `CALIBRATING`, `VehicleDriver` SHALL reject `setSpeed()`, `setSteering()`, and `brake()` calls so calibration routines retain exclusive actuator control.

#### Scenario: Teleop commands rejected during calibration
- **WHEN** `setSpeed(0.5)`, `setSteering(0.2)`, or `brake()` is called while `getState() === 'CALIBRATING'`
- **THEN** the call rejects with an error and emits no teleop motor commands

### Requirement: Runtime calibrated steering control
In `READY` or `DRIVING`, `setSteering(angleNorm)` SHALL reject if `leftLimit`, `rightLimit`, or `centerPos` is `null`; otherwise it SHALL clamp `angleNorm` to `[-1.0, +1.0]`, map around `centerPos` within `[leftLimit, rightLimit]` scaled by `steeringClampRatio`, and send `GoToAbsolutePosition` to the steer port.

#### Scenario: Uncalibrated steering rejects teleop steering
- **WHEN** `setSteering(0.5)` is called while `calibration.centerPos === null`
- **THEN** the call rejects and sends no steering command

#### Scenario: Calibrated steering maps normalized input with clamp ratio
- **WHEN** `leftLimit = -100`, `rightLimit = 100`, `centerPos = 0`, `steeringClampRatio = 0.9`, and `setSteering(1.0)` is called
- **THEN** the driver sends `GoToAbsolutePosition` for position `90` on `steerPort`

### Requirement: Runtime speed control
In `READY` or `DRIVING`, `setSpeed(targetMps)` SHALL cancel any active brake ramp, compute `maxSpeedMps = (motorMaxRpm / 60) * Math.PI * (tireDiameterMm / 1000) * kCal`, map `targetMps` to clamped integer percentage `[-100, +100]` respecting `drivePolarity`, send `StartSpeed`, and set state to `DRIVING` when non-zero or `READY` when `0`.

#### Scenario: Non-zero speed enters DRIVING with polarity applied
- **WHEN** `setSpeed(maxSpeedMps)` is called on a `42124` vehicle (`drivePolarity: -1`)
- **THEN** the driver sends `StartSpeed(0x00, -100)` and transitions to `DRIVING`

#### Scenario: Setting speed to zero supersedes brake ramp and enters READY
- **WHEN** `setSpeed(0)` is called while driving or braking
- **THEN** any active brake interval is canceled, `StartSpeed(drivePort, 0)` is sent, and state becomes `READY`

### Requirement: Progressive braking for full stop and partial slowdown
`brake(intensity?, targetSpeedMps = 0)` SHALL ramp speed from current speed toward `targetSpeedMps` at `BRAKE_TICK_HZ` using deceleration `clamp(intensity ?? defaultBrakeIntensity, 0.01, 1.0) * BRAKE_MAX_DECEL_MPS2`; when `targetSpeedMps === 0` and `|speed| < HOLD_BRAKE_SPEED_MPS`, it SHALL send hold-brake `StartPower(drivePort, 127)` and enter `READY`, whereas when `targetSpeedMps !== 0` it SHALL ramp to `targetSpeedMps` and remain in `DRIVING`.

#### Scenario: Full progressive brake engages hold-brake near zero
- **WHEN** `brake()` is called while driving at `1.0` m/s
- **THEN** speed ramps down at `BRAKE_TICK_HZ` along `intensity * BRAKE_MAX_DECEL_MPS2` and sends `StartPower(drivePort, 127)` once below `HOLD_BRAKE_SPEED_MPS`, transitioning to `READY`

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** `brake(0.6, 0.4)` is called while driving at `1.0` m/s
- **THEN** speed ramps down to `0.4` m/s, remains in `DRIVING`, and does not send hold-brake `StartPower(127)`

### Requirement: Telemetry heartbeat polling and watchdog
While `DRIVING` or `CALIBRATING`, `VehicleDriver` SHALL poll the monitored port (drive port when `DRIVING`, active calibration port when `CALIBRATING`) via `PortValueRequest` at `WATCHDOG_POLL_HZ` and bound outbound `HubAdapter` writes to the remaining `WATCHDOG_TIMEOUT_MS` budget. Only monitored-port telemetry resets `WATCHDOG_TIMEOUT_MS`; timeout triggers `emergencyStop()`.

#### Scenario: Telemetry silence triggers emergency stop
- **WHEN** the driver is `DRIVING` or `CALIBRATING` and no telemetry from the monitored port arrives for `WATCHDOG_TIMEOUT_MS`
- **THEN** `emergencyStop()` is triggered automatically even if another port, such as steering during `DRIVING`, continues reporting telemetry

#### Scenario: Regular poll responses keep watchdog armed
- **WHEN** telemetry notifications from the monitored port arrive within `WATCHDOG_TIMEOUT_MS` while `DRIVING` or `CALIBRATING`
- **THEN** the watchdog timer resets and no spurious emergency stop occurs

### Requirement: Emergency stop and resume
`emergencyStop()` from any state SHALL abort all active routines, send active hold-brake `StartPower(drivePort, 127)` and coast `StartPower(steerPort, 0)`, and enter `EMERGENCY_STOP`; `resetEmergencyStop()` SHALL return to `READY` only if BLE is connected and battery is not below `LOW_BATTERY_CUTOFF_PCT`.

#### Scenario: Emergency stop halts motors immediately
- **WHEN** `emergencyStop()` is invoked during driving or calibration
- **THEN** active timers/routines abort, `StartPower(drivePort, 127)` and `StartPower(steerPort, 0)` are sent, and state becomes `EMERGENCY_STOP`

#### Scenario: Resume blocked while disconnected or low battery
- **WHEN** `resetEmergencyStop()` is called while BLE is disconnected or battery is below `LOW_BATTERY_CUTOFF_PCT`
- **THEN** `resetEmergencyStop()` rejects and state remains `EMERGENCY_STOP`

### Requirement: Low-battery cutoff protection
When reported Hub Battery Level drops below `LOW_BATTERY_CUTOFF_PCT` while connected, `VehicleDriver` SHALL immediately invoke `emergencyStop()`, latch the low-battery cutoff state, and reject drive, steering, calibration, and `resetEmergencyStop()` calls until battery recovers to at least `LOW_BATTERY_CUTOFF_PCT` or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a Hub Property `0x06` notification reports battery `9` (`< LOW_BATTERY_CUTOFF_PCT`)
- **THEN** `emergencyStop()` fires immediately and subsequent `setSpeed()`, `setSteering()`, `calibrateSteering()`, and `resetEmergencyStop()` calls reject

### Requirement: Clean BLE disconnect handling
Upon explicit `disconnect()` or unexpected `gattserverdisconnected`, `VehicleDriver` SHALL abort active operations, clear timers, reset speed state, and transition to `DISCONNECTED` so the user can reconnect directly; if disconnect was unexpected during `DRIVING` or `CALIBRATING`, it SHALL flag `hasUnexpectedDisconnect()` until the next `connect()` or `clearUnexpectedDisconnect()`.

#### Scenario: Unexpected BLE drop while driving allows direct reconnect
- **WHEN** `gattserverdisconnected` fires while `DRIVING`
- **THEN** active routines/timers clear, state becomes `DISCONNECTED`, `hasUnexpectedDisconnect()` is `true`, and `connect()` can be invoked immediately
