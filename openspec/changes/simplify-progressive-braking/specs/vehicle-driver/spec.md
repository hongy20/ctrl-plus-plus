# Spec Delta

## REMOVED Requirements

### Requirement: Smooth progressive braking
**Reason**: Braking intensity and caller-chosen target speeds are replaced by two brake modes with a fixed ramp.
**Migration**: Use `brake('full')` for a stop and `brake('step')` for a `20%`-of-max-speed slowdown. See "Progressive braking modes".

## ADDED Requirements

### Requirement: Progressive braking modes
Braking SHALL support two modes: a full stop and a step. A step SHALL lower the target speed by `20%` of max speed in the same direction of travel. Both modes SHALL taper speed with a hard-initial ease-out curve over `800 ms`. Braking SHALL skip duplicate steps, hold stopped wheels (`< 0.05 m/s`), clamp safely while accelerating, and report interruptions.

#### Scenario: Full brake engages standstill hold near zero
- **WHEN** the user triggers a full brake while driving at `1.0 m/s`.
- **THEN** speed drops most sharply on the first steps, tapers smoothly to zero over `800 ms`, engages motor hold below `0.05 m/s`, returns to Ready, and completes normally.

#### Scenario: Brake step slows smoothly without locking wheels
- **WHEN** max speed is `1.0 m/s` and the user triggers a brake step while cruising forward at `1.0 m/s`.
- **THEN** speed slows with larger initial steps tapering toward `0.8 m/s` over `800 ms`, stays in Driving without locking wheels, and completes normally.

#### Scenario: Brake step in reverse keeps the direction of travel
- **WHEN** max speed is `1.0 m/s` and the user triggers a brake step while cruising in reverse at `-0.6 m/s`.
- **THEN** speed tapers toward `-0.4 m/s` over `800 ms` without changing direction, stays in Driving, and completes normally.

#### Scenario: Brake step below standstill threshold becomes a full stop
- **WHEN** max speed is `1.0 m/s` and the user triggers a brake step while cruising at `0.22 m/s`, so the step result (`0.02 m/s`) is below `0.05 m/s`.
- **THEN** braking goes to a full stop over `800 ms` with electrical brake hold and enters Ready instead of leaving the motor turning slowly.

#### Scenario: Brake step while accelerating clamps safely without accelerating
- **WHEN** max speed is `1.0 m/s`, target speed is `1.0 m/s`, actual speed accelerates through `0.2 m/s`, and the user triggers a brake step.
- **THEN** the brake succeeds, clamps target speed down to `0.2 m/s` without speeding up, and completes normally.

#### Scenario: Brake while stationary holds the wheels
- **WHEN** the vehicle is below `0.05 m/s` and the user triggers a full brake or a brake step.
- **THEN** the drive motor engages electrical brake hold, the vehicle stays in or enters Ready, and the brake completes normally.

#### Scenario: Progressive brake avoids duplicate consecutive speed updates
- **WHEN** consecutive braking ticks map to the same discrete motor speed step.
- **THEN** the driver omits the redundant motor command while braking progress keeps advancing.

#### Scenario: Superseded brake ramp reports incomplete
- **WHEN** a new brake, drive speed command, or emergency stop interrupts an active brake step before it reaches its target speed.
- **THEN** the interrupted brake reports incomplete instead of completed.
