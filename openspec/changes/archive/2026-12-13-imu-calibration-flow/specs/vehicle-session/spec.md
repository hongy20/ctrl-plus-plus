# Spec Delta

## MODIFIED Requirements

### Requirement: VehicleSession layered UI facade
`VehicleSession` SHALL wrap a `HubAdapter`, `VehicleDriver`, and `DebugLogger` behind four UI-facing namespaces (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) plus `getState()`, `getCapabilities()`, and `subscribe()`, keeping lower-level LWP and driver internals isolated from UI code.

#### Scenario: Capabilities reflect driver state and readiness
- **WHEN** `VehicleSession` transitions between `DISCONNECTED`, `READY`, `CALIBRATING`, `DRIVING`, and `EMERGENCY_STOP`
- **THEN** `session.getCapabilities()` returns accurate booleans for `canConnect`, `canDisconnect`, `canSetLed`, `canCalibrate`, `canStartSpeedCalibration` (true only when `canCalibrate` and `session.drive.isSteeringReady()` are both true), `canSaveSpeedCalibration`, `canDrive`, `canSteer`, `canBrake`, `canEmergencyStop`, and `canResume`

## ADDED Requirements

### Requirement: Guided calibration controls on session.calibration
`session.calibration` SHALL expose `runSteering()`, `getLastSteeringCalibrationResult()`, `startSpeed()`, `saveSpeed(measuredMeters)`, `isSpeedRunCompleted()`, `getSpeedTheoreticalMeters()`, and `reset(hubId?)` (omitting `cancelSpeed`), gating `startSpeed()` on calibrated steering and logging mutating commands via `DebugLogger`.

#### Scenario: Steering calibration unlocks speed calibration with debug logging
- **WHEN** `session.calibration.runSteering()` completes while debug logging is enabled, followed by `session.calibration.startSpeed()` and `saveSpeed(1.04)`
- **THEN** `canStartSpeedCalibration` turns `true` once steering calibration completes, `saveSpeed(1.04)` persists `kCal`, and `session.debugLog.getEntries()` records `calibration.runSteering`, `calibration.startSpeed`, and `calibration.saveSpeed` entries

#### Scenario: Session calibration exposes steering result and speed theoretical meters
- **WHEN** UI components query `session.calibration.getLastSteeringCalibrationResult()` and `session.calibration.getSpeedTheoreticalMeters()`
- **THEN** they receive the latest session `SteeringCalibrationResult` (or `null` before steering calibration / after reset) and the theoretical distance in meters directly from `VehicleSession`
