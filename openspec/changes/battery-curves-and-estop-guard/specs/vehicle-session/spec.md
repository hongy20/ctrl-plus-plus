# Spec Delta

## MODIFIED Requirements

### Requirement: State-based control availability
The session SHALL provide unified, state-derived control availability flags—covering connect, disconnect, Hub LED, calibration, steering-gated speed calibration, saving speed calibration, driving, steering, braking, emergency stop (enabled only while connected), and resume—expose curved battery percentage, raw hub battery percentage, and live pack voltage, and notify subscribers when state or readiness changes.

#### Scenario: Control availability reflects vehicle state and readiness
- **WHEN** the session transitions across Disconnected, Ready, Calibrating, Driving, and Emergency Stop states
- **THEN** control availability accurately reports which actions are permitted, enabling speed calibration only when calibration is allowed and current-session steering is ready

#### Scenario: E-STOP control is disabled while disconnected while direct local stop stays safe
- **WHEN** the vehicle is Disconnected before any hub connects
- **THEN** the emergency-stop control availability reports disabled for user interfaces while invoking emergency stop programmatically still resets local state cleanly without Bluetooth writes

#### Scenario: Session exposes curved battery percentage, raw hub reading, and pack voltage
- **WHEN** a connected hub reports raw battery percentage and pack voltage telemetry
- **THEN** the session provides the chemistry-curved battery estimate, raw hub percentage, and pack voltage readouts independently
