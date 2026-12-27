# Spec Delta

## MODIFIED Requirements

### Requirement: State-based control availability
The session SHALL expose state-based availability flags for connect, disconnect, Hub LED, calibration, distance calibration, saving distance calibration, driving, steering, braking, emergency stop (only while connected), and resume. It SHALL expose curved battery, raw hub battery, pack voltage, and live target speed alongside measured and maximum speed, and SHALL notify subscribers on changes.

#### Scenario: Control availability reflects vehicle state and readiness
- **WHEN** the session changes across Disconnected, Connecting, Ready, Calibrating, Driving, and Emergency Stop states.
- **THEN** control availability reports which actions are allowed, enabling distance calibration only when calibration is allowed and session steering is ready, and enabling saving distance calibration whenever connected with an active hub profile in Ready, Driving, or Emergency Stop (regardless of battery cutoff or prior 1-meter runs).

#### Scenario: E-STOP control is disabled while disconnected while direct local stop stays safe
- **WHEN** the vehicle is Disconnected before any hub connects.
- **THEN** emergency-stop availability reports disabled for user interfaces. Calling emergency stop directly still resets local state cleanly without Bluetooth writes.

#### Scenario: Session exposes curved battery percentage, raw hub reading, and pack voltage
- **WHEN** a connected hub reports raw battery percentage and pack voltage telemetry.
- **THEN** the session provides the chemistry-curved battery estimate, raw hub percentage, and pack voltage readouts separately.

#### Scenario: Session exposes live target speed and notifies on changes across driving and maneuvers
- **WHEN** target speed changes from a manual speed command, progressive brake step or stop, or an autonomous U-turn or recovery maneuver leg.
- **THEN** the session exposes the current signed target speed in meters per second (reporting `0` inside the zero deadband or when stopped) and notifies subscribers on each change.
