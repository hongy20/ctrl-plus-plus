# Spec Delta

## MODIFIED Requirements

### Requirement: Declarative driver state machine
`src/driver/state-machine.ts` SHALL define `DRIVER_ACTIONS` (`as const`, replacing `runSteeringCalibration` with `startSteeringCalibration`, `previewSteeringCenter`, `saveSteeringCalibration`, and removing `cancelSpeedCalibration`), `ALLOWED_ACTIONS`, `VALID_TRANSITIONS`, `canPerformAction()`, `canTransition()`, and `assertActionAllowed()` gating driver actions (`startSteeringCalibration` in `READY`; `previewSteeringCenter` and `saveSteeringCalibration` in `CALIBRATING`).

#### Scenario: State machine permits and rejects actions per DRIVER_STATES
- **WHEN** `canPerformAction(state, action)` is queried across all `DRIVER_STATES`
- **THEN** `CALIBRATING` forbids `setSpeed`/`setSteering`/`brake`/`startSteeringCalibration`/`startSpeedCalibration` and permits `disconnect`, `previewSteeringCenter`, `saveSteeringCalibration`, `saveSpeedCalibration`, and `emergencyStop`, `DRIVING` forbids calibration, `DISCONNECTED` allows only `connect` and `emergencyStop`, and `EMERGENCY_STOP` allows `resetEmergencyStop` and `disconnect`

#### Scenario: Two-step steering actions are gated between READY and CALIBRATING
- **WHEN** `canPerformAction(state, action)` is evaluated across `DRIVER_STATES` for `startSteeringCalibration`, `previewSteeringCenter`, and `saveSteeringCalibration`
- **THEN** `startSteeringCalibration` is permitted only in `'READY'`, while `previewSteeringCenter` and `saveSteeringCalibration` are permitted only in `'CALIBRATING'`

### Requirement: Runtime calibrated steering control
In `READY` or `DRIVING`, `setSteering(angleNorm)` SHALL reject unless `isSteeringReady()` is `true` and `leftLimit`, `rightLimit`, and `centerPos` are non-null; otherwise it SHALL apply `signedNorm = clamp(angleNorm, -1.0, +1.0) * steerPolarity` around `centerPos` within `[leftLimit, rightLimit]` scaled by `steeringClampRatio`, and send `GoToAbsolutePosition` with `STEER_SPEED`, `STEER_MAX_POWER`, `STEER_END_STATE`, and `useProfile = 0`.

#### Scenario: Uncalibrated steering rejects teleop steering
- **WHEN** `setSteering(0.5)` is called while `calibration.centerPos === null`
- **THEN** the call rejects and sends no steering command

#### Scenario: Reconnected hub rejects steering until calibrated in current session
- **WHEN** a hub reconnects with previously persisted `leftLimit`, `rightLimit`, and `centerPos` and `setSteering(0.5)` is called before `startSteeringCalibration()` and `saveSteeringCalibration()` complete in the new session
- **THEN** the call rejects (`isSteeringReady() === false`) and sends no steering command until session steering calibration saves

#### Scenario: Calibrated steering maps normalized input with clamp ratio
- **WHEN** `leftLimit = -100`, `rightLimit = 100`, `centerPos = 0`, `steeringClampRatio = 0.9`, `steerPolarity = 1`, and `setSteering(1.0)` is called
- **THEN** the driver sends `GoToAbsolutePosition` for position `90` on `steerPort`

#### Scenario: Negative steerPolarity homes ordered bounds and maps steering direction
- **WHEN** `steerPolarity = -1`, homing stops at encoder `90` (left) and `-110` (right), and `setSteering(1.0)` is called with `steeringClampRatio = 1.0`
- **THEN** calibration persists ordered bounds `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }` and `setSteering(1.0)` commands `GoToAbsolutePosition` toward `-110` (physical right)

### Requirement: Low-battery cutoff protection
When reported Hub Battery Level drops below `LOW_BATTERY_CUTOFF_PCT` while connected, `VehicleDriver` SHALL immediately invoke `emergencyStop()`, latch the low-battery cutoff state, and reject drive, steering, calibration, and `resetEmergencyStop()` calls until battery recovers to at least `LOW_BATTERY_CUTOFF_PCT` or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a Hub Property `0x06` notification reports battery `9` (`< LOW_BATTERY_CUTOFF_PCT`)
- **THEN** `emergencyStop()` fires immediately and subsequent `setSpeed()`, `setSteering()`, `startSteeringCalibration()`, and `resetEmergencyStop()` calls reject

### Requirement: Clean BLE disconnect handling
On explicit `disconnect()` while connected, `VehicleDriver` SHALL latch a disconnecting interlock (rejecting motor/calibration calls), send emergency drive brake (`127`) and steer coast (`0`) (`GATT_WRITE_TIMEOUT_MS`), wait while moving until speed `< HOLD_BRAKE_SPEED_MPS` (capped at `WATCHDOG_TIMEOUT_MS` or link error), then close GATT (`DISCONNECTED`). Unexpected disconnect clears ops, enters `DISCONNECTED`, and sets `hasUnexpectedDisconnect()` if `DRIVING`/`CALIBRATING`.

#### Scenario: Explicit disconnect supersedes queued commands to brake drive and coast steer
- **WHEN** `disconnect()` is called while connected in `DRIVING` or `READY` with ordinary motor commands queued
- **THEN** active operations abort, queued ordinary motor writes are superseded, `StartPower(drivePort, 127)` and `StartPower(steerPort, 0)` run before closing GATT, and state becomes `DISCONNECTED` with `hasUnexpectedDisconnect()` false

#### Scenario: Explicit disconnect while moving holds electrical brake until stopped
- **WHEN** `disconnect()` is called while the vehicle is moving (`|speed| >= HOLD_BRAKE_SPEED_MPS`) and the brake write succeeds
- **THEN** `StartPower(drivePort, 127)` and `StartPower(steerPort, 0)` execute and GATT stays open under the disconnecting interlock until drive speed drops below `HOLD_BRAKE_SPEED_MPS` (or `WATCHDOG_TIMEOUT_MS` / link error occurs), then closes GATT and enters `DISCONNECTED`

#### Scenario: Disconnect interlock rejects concurrent motor commands before GATT closes
- **WHEN** `disconnect()` starts and `setSpeed(0.5)` or `startSteeringCalibration()` is called before GATT finishes closing
- **THEN** the concurrent call rejects immediately without restarting the motor or bypassing the pending disconnect

#### Scenario: Unexpected BLE drop while driving allows direct reconnect
- **WHEN** `gattserverdisconnected` fires while `DRIVING`
- **THEN** active routines/timers clear, state becomes `DISCONNECTED`, `hasUnexpectedDisconnect()` is `true`, and `connect()` can be invoked immediately
