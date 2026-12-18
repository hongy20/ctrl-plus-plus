# Spec Delta

## MODIFIED Requirements

### Requirement: State-based control availability
The session SHALL provide state-based availability flags for connect, disconnect, Hub LED, calibration, distance calibration, and saving distance calibration. It SHALL also provide flags for driving, steering, braking, emergency stop, and resume, and SHALL notify subscribers on changes.

#### Scenario: Control availability reflects vehicle state and readiness
- **WHEN** the session changes across Disconnected, Ready, Calibrating, Driving, and Emergency Stop states.
- **THEN** control availability reports which actions are allowed, enabling distance calibration only when calibration is allowed and session steering is ready.

## REMOVED Requirements

### Requirement: Guided calibration workflow coordination
**Reason**: Updated session workflow coordination and scenario title from speed calibration / speed correction to distance calibration / distance correction, reflecting updated steering center summary when pre-drive trim refines center.
**Migration**: Replaced by `Guided steering and distance calibration coordination` below.

## ADDED Requirements

### Requirement: Guided steering and distance calibration coordination
The session SHALL coordinate steering calibration, steering-gated 1-meter distance calibration, saving measured distance, and calibration reset. It SHALL provide the latest steering summary (reflecting any confirmed center trim), fallback warning state, and expected calibration distance, and SHALL log steps when diagnostic recording is active.

#### Scenario: Steering calibration unlocks distance calibration with diagnostic logging
- **WHEN** steering calibration finishes while diagnostic recording is active, followed by starting 1-meter distance calibration and saving `1.04 m`.
- **THEN** distance calibration unlocks after steering finishes, saving updates distance correction, and the diagnostic log records each step.

#### Scenario: Session exposes steering summary and expected distance readout
- **WHEN** user interfaces read the steering calibration summary and expected distance-calibration distance.
- **THEN** the session returns the latest steering result (or empty if unavailable/reset) alongside the expected travel distance in meters.

#### Scenario: Fallback warning can be read and dismissed through the session
- **WHEN** distance calibration skips straight-tracking trim due to missing orientation data and the user dismisses the warning.
- **THEN** the session exposes the active warning immediately upon fallback and clears it when dismissed, saved, reset, or disconnected.
