# Spec Delta

## MODIFIED Requirements

### Requirement: State-based control availability
The session SHALL provide state-based availability flags for connect, disconnect, Hub LED, calibration, distance calibration, and saving distance calibration. It SHALL also provide flags for driving, steering, braking, emergency stop (only while connected), and resume. It SHALL expose curved battery, raw hub battery, and pack voltage, and SHALL notify subscribers on changes.

#### Scenario: Control availability reflects vehicle state and readiness
- **WHEN** the session changes across Disconnected, Connecting, Ready, Calibrating, Driving, and Emergency Stop states.
- **THEN** control availability reports which actions are allowed, enabling distance calibration only when calibration is allowed and session steering is ready, and enabling saving distance calibration whenever connected with an active hub profile in Ready, Driving, or Emergency Stop (regardless of battery cutoff or prior 1-meter runs).

#### Scenario: E-STOP control is disabled while disconnected while direct local stop stays safe
- **WHEN** the vehicle is Disconnected before any hub connects.
- **THEN** emergency-stop availability reports disabled for user interfaces. Calling emergency stop directly still resets local state cleanly without Bluetooth writes.

#### Scenario: Session exposes curved battery percentage, raw hub reading, and pack voltage
- **WHEN** a connected hub reports raw battery percentage and pack voltage telemetry.
- **THEN** the session provides the chemistry-curved battery estimate, raw hub percentage, and pack voltage readouts separately.

### Requirement: Guided steering and distance calibration coordination
The session SHALL coordinate steering calibration, steering-gated 1-meter distance calibration (which resets distance correction to `1.0` and returns immediately to Ready on completion), anytime browser-only saving of measured distance, and calibration reset. It SHALL provide the latest steering summary (reflecting any confirmed center trim), fallback warning state, and expected calibration distance, and SHALL log steps when diagnostic recording is active.

#### Scenario: Steering calibration unlocks distance calibration with diagnostic logging
- **WHEN** steering calibration finishes while diagnostic recording is active, followed by running 1-meter distance calibration and saving `1.04 m` after returning to Ready.
- **THEN** distance calibration unlocks after steering finishes, the 1-meter run resets distance correction to `1.0` and returns straight to Ready, saving updates distance correction without blocking, and the diagnostic log records each step.

#### Scenario: Session exposes steering summary and expected distance readout
- **WHEN** user interfaces read the steering calibration summary and expected distance-calibration distance.
- **THEN** the session returns the latest steering result (or empty if unavailable/reset) alongside the expected travel distance in meters.

#### Scenario: Fallback warning can be read and dismissed through the session
- **WHEN** distance calibration skips straight-tracking trim due to missing orientation data and the user dismisses the warning.
- **THEN** the session exposes the active warning immediately upon fallback and clears it when dismissed, saved, reset, or disconnected.
