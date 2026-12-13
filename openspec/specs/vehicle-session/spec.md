# vehicle-session Specification

## Purpose

Defines the UI-facing `VehicleSession` facade (hub management, calibration, driving, state capabilities) and toggleable structured `DebugLogger` with trace export and replay for integration regression tests.

## Requirements

### Requirement: VehicleSession layered UI facade
`VehicleSession` SHALL wrap a `HubAdapter`, `VehicleDriver`, and `DebugLogger` behind four UI-facing namespaces (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) plus `getState()`, `getCapabilities()`, and `subscribe()`, keeping lower-level LWP and driver internals isolated from UI code.

#### Scenario: Capabilities reflect driver state and readiness
- **WHEN** `VehicleSession` transitions between `DISCONNECTED`, `READY`, `CALIBRATING`, `DRIVING`, and `EMERGENCY_STOP`
- **THEN** `session.getCapabilities()` returns accurate booleans for `canConnect`, `canDisconnect`, `canSetLed`, `canCalibrate`, `canStartSpeedCalibration` (true only when `canCalibrate` and `session.drive.isSteeringReady()` are both true), `canSaveSpeedCalibration`, `canDrive`, `canSteer`, `canBrake`, `canEmergencyStop`, and `canResume`

### Requirement: Volatile Hub LED control on session.hub
`session.hub.setLed(color)` SHALL require an active connection in an allowed state (`canPerformAction(state, 'setHubLed')`), validate that `color` is one of the named `HUB_LED_COLORS`, send volatile `SetHubLed` with that color's LEGO color byte (`pink` `0x01` … `white` `0x0A`) through the wrapped adapter, and update `ledColor` in the stored `HubProfile` when present.

#### Scenario: Valid LED color updates hardware and stored profile
- **WHEN** `session.hub.setLed("cyan")` is called while connected in `READY` or `DRIVING`
- **THEN** volatile `SetHubLed` with color byte `0x05` is sent to the Hub and `ledColor: "cyan"` is persisted in the active `HubProfile`

#### Scenario: Invalid LED color or disallowed state rejects
- **WHEN** `session.hub.setLed("magenta")`, `session.hub.setLed(5)`, or `session.hub.setLed("cyan")` while `DISCONNECTED` is called
- **THEN** the call rejects without sending an LWP packet

### Requirement: Toggleable structured debug logging and trace replay
`DebugLogger` (`session.debugLog`) SHALL default to disabled (`isEnabled() === false`) with zero retained entries; when enabled, it SHALL capture outbound (`tx`), inbound (`rx`), command (`cmd`), state (`state`), and error (`err`) entries in a bounded ring buffer and export JSON traces replayable into `MockHubAdapter` integration tests.

#### Scenario: Disabled logger drops all events
- **WHEN** `DebugLogger` is disabled (default) and packets or commands flow through `VehicleSession`
- **THEN** `session.debugLog.getEntries()` remains empty

#### Scenario: Enabled logger records TX/RX/state and exports replayable JSON trace
- **WHEN** `session.debugLog.setEnabled(true)` is active during connect and driving
- **THEN** `session.debugLog.exportTraceJson()` yields valid JSON containing timestamped hex `tx`/`rx` frames and `state` entries that `replayRxTrace()` can replay into `MockHubAdapter`

### Requirement: Guided calibration controls on session.calibration
`session.calibration` SHALL expose `runSteering()`, `getLastSteeringCalibrationResult()`, `startSpeed()`, `saveSpeed(measuredMeters)`, `isSpeedRunCompleted()`, `getSpeedTheoreticalMeters()`, and `reset(hubId?)` (omitting `cancelSpeed`), gating `startSpeed()` on calibrated steering and logging mutating commands via `DebugLogger`.

#### Scenario: Steering calibration unlocks speed calibration with debug logging
- **WHEN** `session.calibration.runSteering()` completes while debug logging is enabled, followed by `session.calibration.startSpeed()` and `saveSpeed(1.04)`
- **THEN** `canStartSpeedCalibration` turns `true` once steering calibration completes, `saveSpeed(1.04)` persists `kCal`, and `session.debugLog.getEntries()` records `calibration.runSteering`, `calibration.startSpeed`, and `calibration.saveSpeed` entries

#### Scenario: Session calibration exposes steering result and speed theoretical meters
- **WHEN** UI components query `session.calibration.getLastSteeringCalibrationResult()` and `session.calibration.getSpeedTheoreticalMeters()`
- **THEN** they receive the latest session `SteeringCalibrationResult` (or `null` before steering calibration / after reset) and the theoretical distance in meters directly from `VehicleSession`
