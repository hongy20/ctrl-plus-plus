# Spec Delta

## ADDED Requirements

### Requirement: Calibration steering positioning uses driving hold power
After gentle low-power pushes locate the left and right mechanical stops during steering homing, every steering positioning move during calibration—homing fallback center, straight-roll trim re-centering, final calibrated center, and 1-meter speed calibration centering—SHALL use normal driving hold stiffness so floor friction holds the calibrated center consistently.

#### Scenario: Roll-trim centres steering with driving hold power
- **WHEN** steering calibration re-centers the wheels before a straight-roll trim test
- **THEN** steering positions using the same hold stiffness used during normal driving

#### Scenario: Homing pushes stay gentle
- **WHEN** steering calibration sweeps toward the left and right mechanical stops
- **THEN** the stop-seeking pushes continue using gentle calibration power

#### Scenario: Speed calibration centres with driving hold power
- **WHEN** 1-meter speed calibration centers steering before driving straight
- **THEN** steering positions using normal driving hold stiffness
