# vehicle-session Specification

## Purpose

Provides state-based control availability, temporary hub LED color control, opt-in diagnostic recording, and guided calibration coordination for user interfaces.

## Requirements

### Requirement: State-based control availability
The session SHALL provide state-based availability flags for connect, disconnect, Hub LED, calibration, speed calibration, and saving speed calibration. It SHALL also provide flags for driving, steering, braking, emergency stop, and resume, and SHALL notify subscribers on changes.

#### Scenario: Control availability reflects vehicle state and readiness
- **WHEN** the session changes across Disconnected, Ready, Calibrating, Driving, and Emergency Stop states.
- **THEN** control availability reports which actions are allowed, enabling speed calibration only when calibration is allowed and session steering is ready.

### Requirement: Session-only Hub LED color control
In an allowed connected state, Hub LED setup SHALL accept the 10 named LEGO colors (`pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, `white`). It SHALL apply the color for the session, save it, and reject invalid or disconnected requests.

#### Scenario: Valid LED color updates hardware and stored profile
- **WHEN** the user sets the Hub LED color to `cyan` while connected in Ready or Driving.
- **THEN** the system sends a temporary Hub LED command to hardware and saves `cyan` to the active hub profile.

#### Scenario: Invalid LED color or disallowed state rejects
- **WHEN** the caller requests an unrecognized color name, a raw number, or any LED change while disconnected.
- **THEN** the system rejects the request without sending commands to the hub.

### Requirement: Opt-in diagnostic session recording
Diagnostic session recording SHALL default to off with zero retained entries. When enabled, it SHALL log bounded timestamped entries for commands, hub traffic, state changes, and errors. It SHALL export a valid JSON trace for offline replay.

#### Scenario: Disabled recording drops all events
- **WHEN** diagnostic recording is off while commands or hub traffic occur.
- **THEN** the diagnostic log stays empty.

#### Scenario: Enabled recording captures traffic and exports replayable trace
- **WHEN** diagnostic recording is enabled during connection and driving.
- **THEN** trace export produces valid JSON containing timestamped sent/received frames and state transitions for offline replay.

### Requirement: Guided calibration workflow coordination
The session SHALL coordinate steering calibration, steering-gated 1-meter speed calibration, saving measured distance, and calibration reset. It SHALL provide the latest steering summary and expected calibration distance, and SHALL log steps when diagnostic recording is active.

#### Scenario: Steering calibration unlocks speed calibration with diagnostic logging
- **WHEN** steering calibration finishes while diagnostic recording is active, followed by starting 1-meter speed calibration and saving `1.04 m`.
- **THEN** speed calibration unlocks after steering finishes, saving updates speed correction, and the diagnostic log records each step.

#### Scenario: Session exposes steering summary and expected distance readout
- **WHEN** user interfaces read the steering calibration summary and expected speed-calibration distance.
- **THEN** the session returns the latest steering result (or empty if unavailable/reset) alongside the expected travel distance in meters.
