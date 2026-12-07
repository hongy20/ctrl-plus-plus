# Spec Delta

## MODIFIED Requirements

### Requirement: VehicleSession layered UI facade
`VehicleSession` SHALL wrap a `HubAdapter`, `VehicleDriver`, and `DebugLogger` behind four UI-facing namespaces (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) plus `getState()`, `getCapabilities()`, and `subscribe()`, keeping lower-level LWP and driver internals isolated from UI code.

#### Scenario: Capabilities reflect driver state and readiness
- **WHEN** `VehicleSession` transitions between `DISCONNECTED`, `READY`, `CALIBRATING`, `DRIVING`, and `EMERGENCY_STOP`
- **THEN** `session.getCapabilities()` returns accurate booleans for `canConnect`, `canDisconnect`, `canSetLed`, `canCalibrate`, `canPreviewSteeringCenter` (true only in connected `CALIBRATING` with battery OK, steering homing complete, and no save in flight), `canSaveSteeringCalibration`, `canSaveSpeedCalibration`, `canDrive`, `canSteer`, `canBrake`, `canEmergencyStop`, and `canResume`

## ADDED Requirements

### Requirement: Two-step calibration controls on session.calibration
`session.calibration` SHALL expose `startSteering()`, `previewSteeringCenter(trimDeg)`, `saveSteering(trimDeg?)`, `isSteeringRunCompleted()`, `getSteeringTrimState()`, `startSpeed()`, `saveSpeed(measuredMeters)`, `isSpeedRunCompleted()`, `getSpeedTheoreticalMeters()`, and `reset(hubId?)` (omitting `runSteering` and `cancelSpeed`), logging mutating commands via `DebugLogger`.

#### Scenario: Two-step steering calibration previews and saves with debug logging
- **WHEN** `session.calibration.startSteering()`, `previewSteeringCenter(3)`, and `saveSteering()` execute while debug logging is enabled
- **THEN** `previewSteeringCenter(3)` moves steering live, `saveSteering()` persists the trimmed center and transitions to `READY`, and `session.debugLog.getEntries()` records `calibration.startSteering`, `calibration.previewSteeringCenter`, and `calibration.saveSteering` entries

#### Scenario: Session calibration exposes trim bounds and speed theoretical meters
- **WHEN** UI components query `session.calibration.getSteeringTrimState()` and `session.calibration.getSpeedTheoreticalMeters()`
- **THEN** they receive the active `SteeringTrimState` during pending steering calibration (or `null` outside it) and the theoretical distance in meters directly from `VehicleSession`
