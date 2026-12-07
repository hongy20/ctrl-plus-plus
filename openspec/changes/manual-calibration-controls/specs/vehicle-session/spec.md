# Spec Delta

## MODIFIED Requirements

### Requirement: VehicleSession layered UI facade
`VehicleSession` SHALL wrap a `HubAdapter`, `VehicleDriver`, and `DebugLogger` behind four UI-facing namespaces (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) plus `getState()`, `getCapabilities()`, and `subscribe()`, keeping lower-level LWP and driver internals isolated from UI code.

#### Scenario: Capabilities reflect driver state and readiness
- **WHEN** `VehicleSession` transitions between `DISCONNECTED`, `READY`, `CALIBRATING`, `DRIVING`, and `EMERGENCY_STOP`
- **THEN** `session.getCapabilities()` returns accurate booleans for `canConnect`, `canDisconnect`, `canSetLed`, `canCalibrate`, `canAdjustSteeringCenter` (true only in connected `READY` with battery OK and `isSteeringReady()`), `canSaveSpeedCalibration`, `canCancelSpeedCalibration`, `canDrive`, `canSteer`, `canBrake`, `canEmergencyStop`, and `canResume`

## ADDED Requirements

### Requirement: Steering trim and speed preview helpers on session.calibration
`session.calibration` SHALL expose `setSteeringCenterTrim(trimDeg)` (logged via `DebugLogger` as `calibration.setSteeringCenterTrim`), `getSteeringTrimState()`, and `getSpeedTheoreticalMeters()` so UI calibration controls read bounds and apply live steering center adjustments without importing `src/driver/*`.

#### Scenario: Session calibration trims steering center and records debug entry
- **WHEN** `session.calibration.setSteeringCenterTrim(3)` is called in connected `READY` after steering calibration with debug logging enabled
- **THEN** steering moves to the updated `centerPos`, the active `HubProfile` reflects the new center, and `session.debugLog.getEntries()` contains a `cmd` entry tagged `calibration.setSteeringCenterTrim`

#### Scenario: Session calibration exposes trim bounds and speed theoretical meters
- **WHEN** UI components query `session.calibration.getSteeringTrimState()` and `session.calibration.getSpeedTheoreticalMeters()`
- **THEN** they receive the current `SteeringTrimState` (or `null` before homing) and the active theoretical distance in meters directly from `VehicleSession`
