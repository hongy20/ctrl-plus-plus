# Spec Delta

## MODIFIED Requirements

### Requirement: Full-range calibrated steering control
In Ready or Driving, steering SHALL reject unless calibrated in the current session; otherwise it SHALL map normalized left-to-right input across `100%` of the calibrated physical stop span and steer in the right physical direction regardless of motor wiring orientation.

#### Scenario: Uncalibrated steering rejects manual steering
- **WHEN** steering is commanded before any steering calibration exists
- **THEN** the command rejects and no steering motion is sent

#### Scenario: Reconnected hub rejects steering until calibrated in current session
- **WHEN** a hub completes steering calibration, disconnects, and reconnects, and steering is commanded before calibrating in the new session
- **THEN** the command rejects without moving steering until fresh session steering calibration completes

#### Scenario: Calibrated steering uses 100% of the calibrated physical stop span
- **WHEN** steering stops are `[-100, +100]` centered at `0` and full right (`+1.0`) or full left (`-1.0`) is commanded
- **THEN** steering targets `+100` for full right and `-100` for full left across the full calibrated span

#### Scenario: Reversed motor orientation maps steering direction correctly
- **WHEN** steering wiring is reversed, homing detects stops at `90` (left) and `-110` (right), and full right (`+1.0`) is commanded
- **THEN** ordered bounds `[-110, 90]` centered at `-10` are applied for the current session and steering commands `-110` (physical right)
