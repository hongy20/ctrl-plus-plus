# Spec Delta

## REMOVED Requirements

### Requirement: VehicleSession layered UI facade
**Reason**: Refactored requirement title and wording to describe observable session state and control availability without internal class, namespace, or module names.
**Migration**: Replaced by `State-based control availability` below.

### Requirement: Volatile Hub LED control on session.hub
**Reason**: Refactored requirement title and wording to omit internal API paths, constant names, and protocol color bytes.
**Migration**: Replaced by `Volatile Hub LED color control` below.

### Requirement: Toggleable structured debug logging and trace replay
**Reason**: Refactored requirement title and wording to omit internal class names, method calls, and test adapter names.
**Migration**: Replaced by `Opt-in diagnostic session recording` below.

### Requirement: Guided calibration controls on session.calibration
**Reason**: Refactored requirement title and wording to omit internal namespace and method signatures.
**Migration**: Replaced by `Guided calibration workflow coordination` below.

## ADDED Requirements

### Requirement: State-based control availability
The session SHALL provide unified, state-derived control availability flags—covering connect, disconnect, Hub LED, calibration, steering-gated speed calibration, saving speed calibration, driving, steering, braking, emergency stop, and resume—and notify subscribers when state or readiness changes.

#### Scenario: Control availability reflects vehicle state and readiness
- **WHEN** the session transitions across Disconnected, Ready, Calibrating, Driving, and Emergency Stop states
- **THEN** control availability accurately reports which actions are permitted, enabling speed calibration only when calibration is allowed and current-session steering is ready

### Requirement: Volatile Hub LED color control
When connected in an allowed operating state, setting the Hub LED SHALL accept one of the 10 named LEGO preset colors (`pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, `white`), apply it temporarily for the session, save the choice to the hub's profile, and reject invalid inputs or disconnected requests.

#### Scenario: Valid LED color updates hardware and stored profile
- **WHEN** the Hub LED color is set to `cyan` while connected in Ready or Driving
- **THEN** a temporary Hub LED command runs on the hardware and `cyan` is saved to the active hub profile

#### Scenario: Invalid LED color or disallowed state rejects
- **WHEN** an unrecognized color name, a raw number, or any LED change while disconnected is requested
- **THEN** the request rejects without sending commands to the hub

### Requirement: Opt-in diagnostic session recording
Diagnostic session recording SHALL default to off with zero retained entries; when enabled, it SHALL record bounded timestamped entries for commands, hub traffic, state changes, and errors, and export a portable JSON trace for offline troubleshooting and replay.

#### Scenario: Disabled recording drops all events
- **WHEN** diagnostic recording is disabled and commands or hub traffic occur
- **THEN** the retained diagnostic log stays empty

#### Scenario: Enabled recording captures traffic and exports replayable trace
- **WHEN** diagnostic recording is enabled during connection and driving
- **THEN** trace export produces valid JSON containing timestamped sent/received frames and state transitions suitable for offline replay

### Requirement: Guided calibration workflow coordination
The session SHALL coordinate steering calibration, steering-gated cancel-free 1-meter speed calibration, saving measured distance, and calibration reset, expose the latest steering calibration summary and expected calibration distance, and log calibration steps when diagnostic recording is enabled.

#### Scenario: Steering calibration unlocks speed calibration with diagnostic logging
- **WHEN** steering calibration finishes while diagnostic recording is enabled, followed by starting 1-meter speed calibration and saving `1.04 m`
- **THEN** speed calibration unlocks once steering completes, saving updates the hub's speed correction, and the diagnostic log records each calibration step

#### Scenario: Session exposes steering summary and expected distance readout
- **WHEN** user interfaces read the current steering calibration summary and expected speed-calibration distance
- **THEN** they receive the latest session steering result (or empty before calibration or after reset) alongside the expected travel distance in meters
