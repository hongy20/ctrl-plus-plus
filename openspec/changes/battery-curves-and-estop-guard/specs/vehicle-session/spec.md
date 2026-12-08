# Spec Delta

## MODIFIED Requirements

### Requirement: VehicleSession layered UI facade
`VehicleSession` SHALL wrap `HubAdapter`, `VehicleDriver`, and `DebugLogger` behind `session.hub`, `session.calibration`, `session.drive`, `session.debugLog`, `getState()`, `getCapabilities()`, and `subscribe()`, isolating LWP and driver internals from UI code. `session.hub` SHALL expose `getBatteryPct()`, `getHubBatteryPct()`, and `getVoltageMv()`. `getCapabilities().canEmergencyStop` SHALL require `canPerformAction(state, 'emergencyStop') && connected`.

#### Scenario: Capabilities reflect driver state and readiness
- **WHEN** `VehicleSession` transitions between `DISCONNECTED`, `READY`, `CALIBRATING`, `DRIVING`, and `EMERGENCY_STOP`
- **THEN** `session.getCapabilities()` returns accurate booleans for `canConnect`, `canDisconnect`, `canSetLed`, `canCalibrate`, `canDrive`, `canSteer`, `canBrake`, `canEmergencyStop`, and `canResume`

#### Scenario: E-STOP capability is disabled while disconnected while direct call remains a safe no-op
- **WHEN** `VehicleSession` is in `DISCONNECTED` before any Hub is connected
- **THEN** `session.getCapabilities().canEmergencyStop` is `false`, while calling `session.drive.emergencyStop()` directly still resolves cleanly without GATT writes and keeps state `DISCONNECTED`

#### Scenario: Session exposes effective, raw 0x06, and voltage battery readouts
- **WHEN** a connected Hub reports Hub Property `0x06` and port `0x3c` voltage
- **THEN** `session.hub.getBatteryPct()`, `session.hub.getHubBatteryPct()`, and `session.hub.getVoltageMv()` return the curved estimate, raw `0x06` percentage, and pack millivolts respectively
