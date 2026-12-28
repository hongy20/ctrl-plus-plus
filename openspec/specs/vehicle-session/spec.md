# vehicle-session Specification

## Purpose

Provides state-based control availability, temporary hub LED color control, opt-in diagnostic recording, and guided calibration coordination for user interfaces.

## Requirements

### Requirement: State-based control availability
The session SHALL expose state-based availability flags for connect, disconnect, Hub LED, calibration, distance calibration, saving distance calibration, driving, steering, braking, emergency stop (only while connected), and resume. It SHALL expose curved battery, raw hub battery, pack voltage, target, measured, and maximum speed, and live and target normalized steering position, and SHALL notify subscribers on changes.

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

#### Scenario: Session exposes live normalized vehicle steering position
- **WHEN** steering is uncalibrated, or calibrated steering motor telemetry reports left, center, right, or clamped limit angles during manual steering or autonomous maneuvers.
- **THEN** the session exposes `0` when uncalibrated or centered, and returns the clamped normalized vehicle steering position from `-1` (full left) to `+1` (full right) matching live calibrated steering motor feedback.

#### Scenario: Session exposes commanded target steering position
- **WHEN** steering is uncalibrated, or manual steering or an autonomous maneuver leg commands left, center, or right steering while steering feedback lags or stays parked.
- **THEN** the session exposes `0` when uncalibrated or when no steering target exists, and otherwise returns the clamped commanded steering target from `-1` (full left) to `+1` (full right) independent of steering feedback.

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
