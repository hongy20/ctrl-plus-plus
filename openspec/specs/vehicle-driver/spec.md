# vehicle-driver Specification

## Purpose

Defines the declarative `DRIVER_STATES` state machine, connection handshake, closed-loop speed and steering mappings, progressive braking, telemetry watchdog, emergency stop, and low-battery protection.

## Requirements

### Requirement: Declarative driver state machine
`src/driver/state-machine.ts` SHALL define exhaustive `DRIVER_ACTIONS` (`as const`), `ALLOWED_ACTIONS: Record<DriverState, ReadonlySet<DriverAction>>`, `VALID_TRANSITIONS: Record<DriverState, readonly DriverState[]>`, `canPerformAction(state, action)`, `canTransition(from, to)`, and `assertActionAllowed(state, action)` as the single source of truth gating driver and session actions.

#### Scenario: State machine permits and rejects actions per DRIVER_STATES
- **WHEN** `canPerformAction(state, action)` is queried across all `DRIVER_STATES`
- **THEN** `CALIBRATING` forbids `setSpeed`/`setSteering`/`brake`, `DRIVING` forbids calibration, `DISCONNECTED` allows only `connect` and `emergencyStop`, and `EMERGENCY_STOP` allows `resetEmergencyStop` and `disconnect`

### Requirement: Control and safety tuning constants
The driver SHALL export canonical braking, watchdog, low-battery, speed deadband (`SPEED_ZERO_DEADBAND_MPS`), Hub telemetry (`HUB_TEMP_PORT`, `HUB_VOLTAGE_PORT`), drive ramp (`DRIVE_ACC_TIME_MS`, `DRIVE_DEC_TIME_MS`), and steering tuning constants (`STEER_SPEED`, `STEER_MAX_POWER`, `STEER_END_STATE`, `LWP_USE_PROFILE_BOTH`).

#### Scenario: Control and safety constants are exported by name
- **WHEN** consumer modules or unit tests import driver control and safety constants
- **THEN** `src/core/constants.ts` exports `BRAKE_TICK_HZ = 20`, `BRAKE_MAX_DECEL_MPS2 = 0.8`, `HOLD_BRAKE_SPEED_MPS = 0.05`, `SPEED_ZERO_DEADBAND_MPS = 0.01`, `WATCHDOG_TIMEOUT_MS = 1000`, `WATCHDOG_POLL_HZ = 5`, `LOW_BATTERY_CUTOFF_PCT = 10`, `LOW_BATTERY_WARNING_PCT = 20`, `HUB_TEMP_PORT = 0x60`, `HUB_TEMP_DELTA_DECI_C = 10`, `HUB_VOLTAGE_PORT = 0x3c`, `HUB_VOLTAGE_DELTA_RAW = 40`, `HUB_VOLTAGE_RAW_MAX = 3893`, `HUB_VOLTAGE_SCALE_MV = 9600`, `DRIVE_ACC_TIME_MS = 2000`, `DRIVE_DEC_TIME_MS = 2000`, `STEER_SPEED = 12`, `STEER_MAX_POWER = 75`, `STEER_END_STATE = 127`, and `LWP_USE_PROFILE_BOTH = 0x03`

### Requirement: Connection handshake and volatile session initialization
Upon `connect()`, `VehicleDriver` SHALL query Hub Properties `0x01..0x0D`, enable Battery (`0x06`) updates, load `HubProfile`, set Hub LED (`0x32`), configure drive `SetAccTime`/`SetDecTime`, subscribe encoders (`0x02`), Hub Temp (`0x60`), and Hub Voltage (`0x3c`) with initial reads, reset `isSteeringReady()` false, and await fresh Battery before `READY`.

#### Scenario: Successful connection initializes profile and telemetry subscriptions
- **WHEN** `driver.connect()` completes on a connected `HubAdapter` and receives a fresh Battery (`0x06`) reading `>= LOW_BATTERY_CUTOFF_PCT`
- **THEN** `driver.getState()` becomes `READY`, `driver.getHubProfile()` returns the active `HubProfile`, Hub LED is set, and property/port subscriptions have been sent

#### Scenario: Reconnect waits for fresh battery reading before READY
- **WHEN** a hub with prior low-battery history disconnects and reconnects before a new Battery (`0x06`) reading arrives
- **THEN** `connect()` resets any stale battery latch and does not enter `READY` or accept drive commands until a fresh Battery reading for that session arrives

#### Scenario: Failed handshake disconnects cleanly
- **WHEN** an error occurs during the initialization handshake after GATT connection
- **THEN** the driver disconnects the adapter and returns to `DISCONNECTED`

### Requirement: Runtime calibrated steering control
In `READY` or `DRIVING`, `setSteering(angleNorm)` SHALL reject unless `isSteeringReady()` is `true` and `leftLimit`, `rightLimit`, and `centerPos` are non-null; otherwise it SHALL apply `signedNorm = clamp(angleNorm, -1.0, +1.0) * steerPolarity` around `centerPos` within `[leftLimit, rightLimit]` scaled by `steeringClampRatio`, and send `GoToAbsolutePosition` with `STEER_SPEED`, `STEER_MAX_POWER`, `STEER_END_STATE`, and `useProfile = 0`.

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
In `READY` or `DRIVING`, `setSpeed(targetMps)` SHALL cancel any active brake ramp, compute `maxSpeedMps = ((motorMaxRpm / 60) / driveGearRatio) * Math.PI * (tireDiameterMm / 1000) * kCal`, map `targetMps` to integer `[-100, +100]` respecting `drivePolarity`, send `StartSpeed` with `useProfile = LWP_USE_PROFILE_BOTH`, and—if still the current command epoch—set `DRIVING` (non-zero) or `READY` (`0`).

#### Scenario: Non-zero speed enters DRIVING with polarity applied
- **WHEN** `setSpeed(maxSpeedMps)` is called on a `42124` vehicle (`drivePolarity: -1`)
- **THEN** the driver sends `StartSpeed(0x00, -100)` and transitions to `DRIVING`

#### Scenario: Setting speed to zero supersedes brake ramp and enters READY
- **WHEN** `setSpeed(0)` is called while driving or braking
- **THEN** any active brake interval is canceled, `StartSpeed(drivePort, 0)` is sent, and state becomes `READY`

### Requirement: Progressive braking for full stop and partial slowdown
`brake(intensity?, targetSpeedMps = 0)` SHALL reject targets opposing motion or exceeding `max(|current|, |commanded|)`, supersede active ramps (`{ completed: false }`), and resolve `{ completed: true }`. Targets `< HOLD_BRAKE_SPEED_MPS` SHALL stop (`StartPower(drivePort, 127)`, `READY`), immediately if `|current| < HOLD_BRAKE_SPEED_MPS`; else clamp to `current` or ramp (`BRAKE_TICK_HZ`, `intensity * BRAKE_MAX_DECEL_MPS2`) omitting duplicate speed packets.

#### Scenario: Full progressive brake engages electrical brake near zero
- **WHEN** `brake()` is called while driving at `1.0` m/s
- **THEN** speed ramps down at `BRAKE_TICK_HZ` along `intensity * BRAKE_MAX_DECEL_MPS2`, sends electrical brake `StartPower(drivePort, 127)` once below `HOLD_BRAKE_SPEED_MPS`, transitions to `READY`, and resolves `{ completed: true }`

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** `brake(0.6, 0.4)` is called while driving at `1.0` m/s
- **THEN** speed ramps down to `0.4` m/s, remains in `DRIVING` without sending electrical brake `StartPower(127)`, and resolves `{ completed: true }`

#### Scenario: Partial brake while accelerating clamps safely without accelerating
- **WHEN** active commanded speed is `1.0` m/s while live `currentSpeedMps` is `0.2` m/s and `brake(0.6, 0.8)` is called
- **THEN** the call is accepted (not rejected), clamps commanded speed to `0.2` m/s without accelerating (or engages electrical brake / `READY` if `|current| < HOLD_BRAKE_SPEED_MPS`), and resolves `{ completed: true }`

#### Scenario: Partial brake target below HOLD_BRAKE_SPEED_MPS snaps cleanly to full stop
- **WHEN** cruising at `0.065` m/s and `brake(undefined, 0.032)` is called (`|targetSpeedMps| < HOLD_BRAKE_SPEED_MPS`)
- **THEN** the ramp proceeds to a full stop, sends `StartPower(drivePort, 127)`, transitions to `READY`, and resolves `{ completed: true }` without leaving the motor at a sub-threshold crawl speed

#### Scenario: Progressive brake deduplicates identical consecutive LWP speed commands
- **WHEN** two consecutive brake ramp ticks map to the same integer LWP speed percentage
- **THEN** only one `StartSpeed` packet is transmitted for that percentage while `commandedSpeedMps` still updates

#### Scenario: Brake rejects targets that accelerate or reverse direction
- **WHEN** driving at `1.0` m/s and `brake(0.6, 2.0)` or `brake(0.6, -0.5)` is called
- **THEN** `brake()` rejects without changing target speed or sending motor commands

#### Scenario: Superseded brake ramp resolves incomplete
- **WHEN** an active `brake(0.6, 0.4)` ramp is superseded by a newer `brake()`, `setSpeed(0.8)`, or `emergencyStop()` before reaching `0.4` m/s
- **THEN** the interrupted `brake()` promise resolves `{ completed: false }` rather than `{ completed: true }`

### Requirement: Telemetry heartbeat polling and watchdog
While `DRIVING` or `CALIBRATING`, `VehicleDriver` SHALL send `PortValueRequest` for the monitored port on `WATCHDOG_POLL_HZ` ticks when no recent monitored-port `0x45` notification has arrived, and bound regular outbound writes to the remaining `WATCHDOG_TIMEOUT_MS` budget. Only monitored-port telemetry resets `WATCHDOG_TIMEOUT_MS`; timeout triggers `emergencyStop()`.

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
