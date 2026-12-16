# Spec Delta

## MODIFIED Requirements

### Requirement: State-based control availability
The session SHALL provide state-based availability flags for connect, disconnect, Hub LED, calibration, speed calibration, and saving speed calibration. It SHALL provide flags for driving, steering, braking, emergency stop (enabled only while connected), and resume. It SHALL also provide curved battery, raw battery, and pack voltage, notifying subscribers.

#### Scenario: Control availability reflects vehicle state and readiness
- **WHEN** the session changes across Disconnected, Ready, Calibrating, Driving, and Emergency Stop states.
- **THEN** control availability reports which actions are allowed, enabling speed calibration only when calibration is allowed and session steering is ready.

#### Scenario: E-STOP control is disabled while disconnected while direct local stop stays safe
- **WHEN** the vehicle is Disconnected before any hub connects.
- **THEN** emergency-stop availability reports disabled for user interfaces. Calling emergency stop directly still resets local state cleanly without Bluetooth writes.

#### Scenario: Session exposes curved battery percentage, raw hub reading, and pack voltage
- **WHEN** a connected hub reports raw battery percentage and pack voltage telemetry.
- **THEN** the session provides the chemistry-curved battery estimate, raw hub percentage, and pack voltage readouts separately.
