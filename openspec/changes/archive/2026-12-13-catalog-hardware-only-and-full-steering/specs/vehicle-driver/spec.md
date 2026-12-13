# Spec Delta

## REMOVED Requirements

### Requirement: Calibrated steering control
**Reason**: Remove the steering limit ratio clamp (and its scenario heading) so calibrated steering always uses `100%` of the calibrated turning span.
**Migration**: Replaced by `Full-range calibrated steering control` below.

## ADDED Requirements

### Requirement: Full-range calibrated steering control
In Ready or Driving, steering SHALL reject unless calibrated in the current session; otherwise it SHALL map normalized left-to-right input across `100%` of the calibrated physical stop span and steer in the right physical direction regardless of motor wiring orientation.

#### Scenario: Uncalibrated steering rejects manual steering
- **WHEN** steering is commanded before any steering calibration exists
- **THEN** the command rejects and no steering motion is sent

#### Scenario: Reconnected hub rejects steering until calibrated in current session
- **WHEN** a hub reconnects with previously saved steering limits and steering is commanded before calibrating in the new session
- **THEN** the command rejects without moving steering until session steering calibration completes

#### Scenario: Calibrated steering uses 100% of the calibrated physical stop span
- **WHEN** steering stops are `[-100, +100]` centered at `0` and full right (`+1.0`) or full left (`-1.0`) is commanded
- **THEN** steering targets `+100` for full right and `-100` for full left across the full calibrated span

#### Scenario: Reversed motor orientation maps steering direction correctly
- **WHEN** steering wiring is reversed, homing detects stops at `90` (left) and `-110` (right), and full right (`+1.0`) is commanded
- **THEN** ordered bounds `[-110, 90]` centered at `-10` are stored and steering commands `-110` (physical right)

## MODIFIED Requirements

### Requirement: Smooth progressive braking
Braking SHALL support full stop and partial slowdown at configurable intensity (defaulting to `60%` when intensity is omitted), ramp smoothly while skipping duplicate steps, hold wheels stopped near standstill (`< 0.05 m/s`), clamp safely while accelerating, reject speeding up or reversing, and report interruption if superseded.

#### Scenario: Full progressive brake engages standstill hold near zero
- **WHEN** a full brake is triggered while driving at `1.0 m/s`
- **THEN** speed ramps down smoothly, engages active motor hold once below `0.05 m/s`, returns to Ready, and completes normally

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** a partial brake to `0.4 m/s` at `60%` intensity is triggered while driving at `1.0 m/s`
- **THEN** speed ramps smoothly down to `0.4 m/s`, stays in Driving without locking the wheels, and completes normally

#### Scenario: Partial brake while accelerating clamps safely without accelerating
- **WHEN** target speed is `1.0 m/s` while actual speed is still accelerating through `0.2 m/s` and a brake to `0.8 m/s` is triggered
- **THEN** the brake succeeds without rejecting, clamps target speed down to `0.2 m/s` without speeding up, and completes normally

#### Scenario: Partial brake target below standstill threshold snaps to full stop
- **WHEN** cruising at `0.065 m/s` and a partial brake targets `0.032 m/s` (below `0.05 m/s`)
- **THEN** braking proceeds cleanly to a full stop with electrical brake hold and enters Ready instead of leaving the motor crawling

#### Scenario: Progressive brake avoids duplicate consecutive speed updates
- **WHEN** consecutive braking ticks map to the same discrete motor speed step
- **THEN** the redundant motor command is omitted while internal braking progress continues advancing

#### Scenario: Brake rejects targets that accelerate or reverse direction
- **WHEN** driving forward at `1.0 m/s` and a brake target of `2.0 m/s` or `-0.5 m/s` is requested
- **THEN** the brake rejects without changing target speed or sending motor commands

#### Scenario: Superseded brake ramp reports incomplete
- **WHEN** an active partial brake is interrupted by a new brake, drive speed command, or emergency stop before reaching its target
- **THEN** the interrupted brake reports incomplete rather than completed

#### Scenario: Braking without explicit intensity uses the 60% default
- **WHEN** braking is triggered while driving without specifying an intensity
- **THEN** progressive braking ramps smoothly using the driver's `60%` default braking intensity
