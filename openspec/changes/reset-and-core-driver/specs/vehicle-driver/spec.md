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
Upon `connect()`, `VehicleDriver` SHALL query Hub Properties `0x01..0x0D` read-only, enable Battery (`0x06`) updates, load `HubProfile`, set Hub LED (`0x32`), subscribe to drive/steer encoders (Mode `0x02`) and Hub Temp (`0x3D`, Mode `0x00`), reset `isSteeringReady()` false, and await a fresh session Battery reading (entering low-battery cutoff if `< LOW_BATTERY_CUTOFF_PCT` or failing on timeout) before entering `READY`.

#### Scenario: Successful connection initializes profile and telemetry subscriptions
- **WHEN** `driver.connect()` completes on a connected `HubAdapter` and receives a fresh Battery (`0x06`) reading `>= LOW_BATTERY_CUTOFF_PCT`
- **THEN** `driver.getState()` becomes `READY`, `driver.getHubProfile()` returns the active `HubProfile`, Hub LED is set, and property/port subscriptions have been sent

#### Scenario: Reconnect waits for fresh battery reading before READY
- **WHEN** a hub with prior low-battery history disconnects and reconnects before a new Battery (`0x06`) reading arrives
- **THEN** `connect()` resets any stale battery latch and does not enter `READY` or accept drive commands until a fresh Battery reading for that session arrives

#### Scenario: Failed handshake disconnects cleanly
- **WHEN** an error occurs during the initialization handshake after GATT connection
- **THEN** the driver disconnects the adapter and returns to `DISCONNECTED`

### Requirement: Steering auto-homing calibration
`runSteeringCalibration()` SHALL require `state === 'READY'`, capture hub epoch, enter `CALIBRATING`, drive steer motor both ways at `STEER_CAL_SPEED` / `STEER_CAL_MAX_POWER` until stall or `CALIBRATION_STALL_TIMEOUT_MS`, store ordered stops `leftLimit < rightLimit` (`span >= MIN_STEER_SPAN_DEG`), center, atomically validate epoch and persist limits under per-hub Web Lock, set `isSteeringReady()` `true`, and return `READY`.

#### Scenario: Successful steering calibration computes center and persists limits
- **WHEN** `runSteeringCalibration()` detects left stall at `-110` and right stall at `+90`
- **THEN** it computes `centerPos = -10`, commands `GoToAbsolutePosition` to `-10`, persists `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }`, sets `isSteeringReady()` to `true`, and transitions to `READY`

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
`startSpeedCalibration()` SHALL require `state === 'READY'`, bind `tireDiameterMm`/`driveGearRatio`, reject before driving if `targetDeg < 1`, enter `CALIBRATING`, and drive forward (`SPEED_CAL_DRIVE_SPEED * drivePolarity`) until `|currentAngleDeg - startAngleDeg| >= targetDeg` (`SPEED_CAL_TARGET_METERS`), then stop. On stall (`|deg/s| < STALL_SPEED_DEG_S` for `STALL_HOLD_MS`) or `SPEED_CAL_TIMEOUT_MS`, it SHALL stop, abort without saving, reject, and return `READY`.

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

### Requirement: Save or cancel empirical speed calibration
`saveSpeedCalibration(measuredMeters)` SHALL require `state === 'CALIBRATING'`, active connection, completed run, finite `measuredMeters > 0`, and matching `tireDiameterMm`, atomically validating epoch and persisting `kCal` under per-hub Web Lock before returning `READY`; `emergencyStop()` and disconnect clear pending runs. `cancelSpeedCalibration()` aborts the run, clears its timeout/callbacks, cuts power if connected, and returns `READY` only from connected `CALIBRATING`.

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

### Requirement: Runtime calibrated steering control
In `READY` or `DRIVING`, `setSteering(angleNorm)` SHALL reject unless `isSteeringReady()` is `true` and `leftLimit`, `rightLimit`, and `centerPos` are non-null; otherwise it SHALL apply `signedNorm = clamp(angleNorm, -1.0, +1.0) * steerPolarity` around `centerPos` within `[leftLimit, rightLimit]` scaled by `steeringClampRatio`, and send `GoToAbsolutePosition`.

#### Scenario: Uncalibrated steering rejects teleop steering
- **WHEN** `setSteering(0.5)` is called while `calibration.centerPos === null`
- **THEN** the call rejects and sends no steering command

#### Scenario: Reconnected hub rejects steering until calibrated in current session
- **WHEN** a hub reconnects with previously persisted `leftLimit`, `rightLimit`, and `centerPos` and `setSteering(0.5)` is called before `runSteeringCalibration()` runs in the new session
- **THEN** the call rejects (`isSteeringReady() === false`) and sends no steering command until session steering calibration completes

#### Scenario: Calibrated steering maps normalized input with clamp ratio
- **WHEN** `leftLimit = -100`, `rightLimit = 100`, `centerPos = 0`, `steeringClampRatio = 0.9`, `steerPolarity = 1`, and `setSteering(1.0)` is called
- **THEN** the driver sends `GoToAbsolutePosition` for position `90` on `steerPort`

#### Scenario: Negative steerPolarity homes ordered bounds and maps steering direction
- **WHEN** `steerPolarity = -1`, homing stops at encoder `90` (left) and `-110` (right), and `setSteering(1.0)` is called with `steeringClampRatio = 1.0`
- **THEN** calibration persists ordered bounds `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }` and `setSteering(1.0)` commands `GoToAbsolutePosition` toward `-110` (physical right)

### Requirement: Runtime speed control
In `READY` or `DRIVING`, `setSpeed(targetMps)` SHALL cancel any active brake ramp, compute `maxSpeedMps = ((motorMaxRpm / 60) / driveGearRatio) * Math.PI * (tireDiameterMm / 1000) * kCal`, map `targetMps` to integer `[-100, +100]` respecting `drivePolarity`, send `StartSpeed`, and—if still the current command epoch—set `DRIVING` (non-zero) or `READY` (`0`).

#### Scenario: Non-zero speed enters DRIVING with polarity applied
- **WHEN** `setSpeed(maxSpeedMps)` is called on a `42124` vehicle (`drivePolarity: -1`)
- **THEN** the driver sends `StartSpeed(0x00, -100)` and transitions to `DRIVING`

#### Scenario: Setting speed to zero supersedes brake ramp and enters READY
- **WHEN** `setSpeed(0)` is called while driving or braking
- **THEN** any active brake interval is canceled, `StartSpeed(drivePort, 0)` is sent, and state becomes `READY`

### Requirement: Progressive braking for full stop and partial slowdown
`brake(intensity?, targetSpeedMps = 0)` SHALL reject non-zero targets exceeding `max(|current|, |commanded|)` or opposing direction, supersede active `brake()` (`{ completed: false }`), and resolve `{ completed: true }` on completion. If `|current| <= |targetSpeedMps|`, it clamps to `current` without accelerating; else it ramps at `BRAKE_TICK_HZ` (`[0.01, 1.0]` intensity * `BRAKE_MAX_DECEL_MPS2`), sending `StartPower(drivePort, 127)` (`READY`) at `0` below `HOLD_BRAKE_SPEED_MPS`.

#### Scenario: Full progressive brake engages electrical brake near zero
- **WHEN** `brake()` is called while driving at `1.0` m/s
- **THEN** speed ramps down at `BRAKE_TICK_HZ` along `intensity * BRAKE_MAX_DECEL_MPS2`, sends electrical brake `StartPower(drivePort, 127)` once below `HOLD_BRAKE_SPEED_MPS`, transitions to `READY`, and resolves `{ completed: true }`

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** `brake(0.6, 0.4)` is called while driving at `1.0` m/s
- **THEN** speed ramps down to `0.4` m/s, remains in `DRIVING` without sending electrical brake `StartPower(127)`, and resolves `{ completed: true }`

#### Scenario: Partial brake while accelerating clamps safely without accelerating
- **WHEN** active commanded speed is `1.0` m/s while live `currentSpeedMps` is `0.2` m/s and `brake(0.6, 0.8)` is called
- **THEN** the call is accepted (not rejected), clamps commanded speed to `0.2` m/s without accelerating (or engages electrical brake / `READY` if `|current| < HOLD_BRAKE_SPEED_MPS`), and resolves `{ completed: true }`

#### Scenario: Brake rejects targets that accelerate or reverse direction
- **WHEN** driving at `1.0` m/s and `brake(0.6, 2.0)` or `brake(0.6, -0.5)` is called
- **THEN** `brake()` rejects without changing target speed or sending motor commands

#### Scenario: Superseded brake ramp resolves incomplete
- **WHEN** an active `brake(0.6, 0.4)` ramp is superseded by a newer `brake()`, `setSpeed(0.8)`, or `emergencyStop()` before reaching `0.4` m/s
- **THEN** the interrupted `brake()` promise resolves `{ completed: false }` rather than `{ completed: true }`

### Requirement: Telemetry heartbeat polling and watchdog
While `DRIVING` or `CALIBRATING`, `VehicleDriver` SHALL poll the monitored port (drive port when `DRIVING`, active calibration port when `CALIBRATING`) via `PortValueRequest` at `WATCHDOG_POLL_HZ` and bound regular outbound `HubAdapter` writes to the remaining `WATCHDOG_TIMEOUT_MS` budget. Only monitored-port telemetry resets `WATCHDOG_TIMEOUT_MS`; timeout triggers `emergencyStop()`.

#### Scenario: Telemetry silence triggers emergency stop
- **WHEN** the driver is `DRIVING` or `CALIBRATING` and no telemetry from the monitored port arrives for `WATCHDOG_TIMEOUT_MS`
- **THEN** `emergencyStop()` is triggered automatically even if another port, such as steering during `DRIVING`, continues reporting telemetry

#### Scenario: Regular poll responses keep watchdog armed
- **WHEN** telemetry notifications from the monitored port arrive within `WATCHDOG_TIMEOUT_MS` while `DRIVING` or `CALIBRATING`
- **THEN** the watchdog timer resets and no spurious emergency stop occurs

### Requirement: Emergency stop
In `DISCONNECTED`, `emergencyStop()` SHALL clear local state and stay `DISCONNECTED` without GATT writes. Otherwise, it SHALL synchronously latch `EMERGENCY_STOP`, advance the command epoch so any in-flight command completion cannot alter state, and abort routines BEFORE sending drive electrical brake (`127`) and steer coast (`0`) (rejecting motor/calibration calls while pending) using full `GATT_WRITE_TIMEOUT_MS`.

#### Scenario: Emergency stop while disconnected preserves DISCONNECTED without GATT writes
- **WHEN** `emergencyStop()` is called while `getState() === 'DISCONNECTED'`
- **THEN** local speed/calibration state clears, no drive or steer GATT writes are attempted, and state remains `DISCONNECTED`

#### Scenario: Emergency stop halts motors immediately
- **WHEN** `emergencyStop()` is invoked during driving or calibration
- **THEN** active timers/routines abort, `StartPower(drivePort, 127)` and `StartPower(steerPort, 0)` are sent, and state becomes `EMERGENCY_STOP`

#### Scenario: Emergency stop latches EMERGENCY_STOP synchronously before awaiting writes
- **WHEN** `emergencyStop()` is invoked while driving and `setSpeed(0.5)` is called before the stop writes settle
- **THEN** `getState()` is already `EMERGENCY_STOP` before the stop writes resolve, `setSpeed(0.5)` rejects immediately, and no post-brake drive command can execute

#### Scenario: In-flight setSpeed completion cannot overwrite EMERGENCY_STOP
- **WHEN** `setSpeed(0.5)` has an in-flight write when `emergencyStop()` latches `EMERGENCY_STOP`, and that `setSpeed(0.5)` write subsequently settles
- **THEN** the stale command completion does not transition state to `DRIVING` or restart the watchdog, and `getState()` remains `EMERGENCY_STOP` until an allowed `resetEmergencyStop()`

#### Scenario: Watchdog-triggered emergency stop uses full write deadline when session is valid
- **WHEN** `WATCHDOG_TIMEOUT_MS` expires (`0` ms remaining watchdog budget) while the GATT session is still valid/connected and triggers `emergencyStop()`
- **THEN** drive electrical brake and steer coast writes each execute with the full `GATT_WRITE_TIMEOUT_MS` per-write deadline (whereas a simultaneous ordinary-write timeout invalidates GATT first and transitions to `DISCONNECTED` via link-loss cutoff without post-invalidation writes)

### Requirement: Emergency stop resume
`resetEmergencyStop()` SHALL reject while `emergencyStop()` writes are pending, if BLE is disconnected, or if battery < `LOW_BATTERY_CUTOFF_PCT`, returning to `READY` only once stop writes settle while connected with battery >= `LOW_BATTERY_CUTOFF_PCT`.

#### Scenario: Reset rejected while emergency-stop writes are pending
- **WHEN** `emergencyStop()` is in progress with brake/coast writes still pending and `resetEmergencyStop()` is called
- **THEN** `resetEmergencyStop()` rejects without transitioning to `READY`, preventing any subsequent `setSpeed()` from queuing before the stop completes

#### Scenario: Resume blocked when BLE is disconnected
- **WHEN** `resetEmergencyStop()` is called while BLE is disconnected (`DISCONNECTED`)
- **THEN** `resetEmergencyStop()` rejects and state remains `DISCONNECTED`

#### Scenario: Resume blocked while connected below low-battery cutoff
- **WHEN** `resetEmergencyStop()` is called while BLE is connected and battery is below `LOW_BATTERY_CUTOFF_PCT`
- **THEN** `resetEmergencyStop()` rejects and state remains `EMERGENCY_STOP`

### Requirement: Low-battery cutoff protection
When reported Hub Battery Level drops below `LOW_BATTERY_CUTOFF_PCT` while connected, `VehicleDriver` SHALL immediately invoke `emergencyStop()`, latch the low-battery cutoff state, and reject drive, steering, calibration, and `resetEmergencyStop()` calls until battery recovers to at least `LOW_BATTERY_CUTOFF_PCT` or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a Hub Property `0x06` notification reports battery `9` (`< LOW_BATTERY_CUTOFF_PCT`)
- **THEN** `emergencyStop()` fires immediately and subsequent `setSpeed()`, `setSteering()`, `runSteeringCalibration()`, and `resetEmergencyStop()` calls reject

### Requirement: Volatile Hub LED control
`VehicleDriver` SHALL expose `setHubLed(color)` (integer `1..10`) to send the volatile Hub LED command through the active `HubAdapter` while connected, rejecting out-of-range/non-integer colors or calls while `DISCONNECTED`, so UI views never invoke lower-level LWP encoders directly.

#### Scenario: Valid LED color updates hub LED while connected
- **WHEN** `driver.setHubLed(5)` is called while `VehicleDriver` is connected
- **THEN** the driver sends volatile `SetHubLed(5)` through the active `HubAdapter`

#### Scenario: Invalid LED color or disconnected state rejects without sending
- **WHEN** `driver.setHubLed(0)`, `driver.setHubLed(5.5)`, or `driver.setHubLed(5)` while `DISCONNECTED` is called
- **THEN** the call rejects without sending an LWP packet

### Requirement: Clean BLE disconnect handling
On explicit `disconnect()` while connected, `VehicleDriver` SHALL latch a disconnecting interlock (rejecting motor/calibration calls), send emergency drive brake (`127`) and steer coast (`0`) (`GATT_WRITE_TIMEOUT_MS`), wait while moving until speed `< HOLD_BRAKE_SPEED_MPS` (capped at `WATCHDOG_TIMEOUT_MS` or link error), then close GATT (`DISCONNECTED`). Unexpected disconnect clears ops, enters `DISCONNECTED`, and sets `hasUnexpectedDisconnect()` if `DRIVING`/`CALIBRATING`.

#### Scenario: Explicit disconnect supersedes queued commands to brake drive and coast steer
- **WHEN** `disconnect()` is called while connected in `DRIVING` or `READY` with ordinary motor commands queued
- **THEN** active operations abort, queued ordinary motor writes are superseded, `StartPower(drivePort, 127)` and `StartPower(steerPort, 0)` run before closing GATT, and state becomes `DISCONNECTED` with `hasUnexpectedDisconnect()` false

#### Scenario: Explicit disconnect while moving holds electrical brake until stopped
- **WHEN** `disconnect()` is called while the vehicle is moving (`|speed| >= HOLD_BRAKE_SPEED_MPS`) and the brake write succeeds
- **THEN** `StartPower(drivePort, 127)` and `StartPower(steerPort, 0)` execute and GATT stays open under the disconnecting interlock until drive speed drops below `HOLD_BRAKE_SPEED_MPS` (or `WATCHDOG_TIMEOUT_MS` / link error occurs), then closes GATT and enters `DISCONNECTED`

#### Scenario: Disconnect interlock rejects concurrent motor commands before GATT closes
- **WHEN** `disconnect()` starts and `setSpeed(0.5)` or `runSteeringCalibration()` is called before GATT finishes closing
- **THEN** the concurrent call rejects immediately without restarting the motor or bypassing the pending disconnect

#### Scenario: Unexpected BLE drop while driving allows direct reconnect
- **WHEN** `gattserverdisconnected` fires while `DRIVING`
- **THEN** active routines/timers clear, state becomes `DISCONNECTED`, `hasUnexpectedDisconnect()` is `true`, and `connect()` can be invoked immediately
