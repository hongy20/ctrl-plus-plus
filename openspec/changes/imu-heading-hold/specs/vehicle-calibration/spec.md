# Spec Delta

## ADDED Requirements

### Requirement: Calibration steering positioning uses driving hold power
After gentle pushes find left and right stops during steering homing, every calibration centering move SHALL use normal driving hold stiffness. This applies to homing fallback center, straight-roll trim re-centering, final center, and 1-meter speed centering so floor friction holds center consistently.

#### Scenario: Roll-trim centers steering with driving hold power
- **WHEN** steering calibration re-centers the wheels before a straight-roll trim test.
- **THEN** steering moves using the same hold stiffness used during normal driving.

#### Scenario: Homing pushes stay gentle
- **WHEN** steering calibration sweeps toward the left and right mechanical stops.
- **THEN** the stop-seeking pushes continue using gentle calibration power.

#### Scenario: Speed calibration centers with driving hold power
- **WHEN** 1-meter speed calibration centers steering before driving straight.
- **THEN** steering moves using normal driving hold stiffness.
