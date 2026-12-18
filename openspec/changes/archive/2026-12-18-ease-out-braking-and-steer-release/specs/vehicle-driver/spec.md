# Spec Delta

## MODIFIED Requirements

### Requirement: Full-range calibrated steering control
In Ready or Driving, steering SHALL reject unless calibrated in the current session. When calibrated, it SHALL map normalized input across `100%` of the calibrated span and steer right or left correctly regardless of wiring. After a manual turn or post-stop recentering finishes, the system SHALL release active position hold to silent passive braking once steering settles or stalls for `250 ms` (ignoring `±1°` chatter) or reaches a `1500 ms` fallback timeout, unless superseded or stopped first.

#### Scenario: Uncalibrated steering rejects manual steering
- **WHEN** the user commands steering before any steering calibration exists.
- **THEN** the system rejects the command and sends no steering motion.

#### Scenario: Reconnected hub rejects steering until calibrated in current session
- **WHEN** a hub finishes steering calibration, disconnects, and reconnects, and the user commands steering before new calibration.
- **THEN** the system rejects the command without moving steering until fresh session steering calibration finishes.

#### Scenario: Calibrated steering uses 100% of the calibrated physical stop span
- **WHEN** steering stops are `[-100, +100]` centered at `0` and full right (`+1.0`) or full left (`-1.0`) is commanded.
- **THEN** steering targets `+100` for full right and `-100` for full left across the full calibrated span.

#### Scenario: Reversed motor orientation maps steering direction correctly
- **WHEN** steering wiring is reversed, homing detects stops at `90` (left) and `-110` (right), and full right (`+1.0`) is commanded.
- **THEN** the system applies bounds `[-110, 90]` centered at `-10` for the session and commands `-110` (physical right).

#### Scenario: Stationary full-lock steering releases active motor hold after stall or settle
- **WHEN** the vehicle is in Ready, the user commands full left steering against tire scrub, and the steering angle stays within `1°` chatter for `250 ms`.
- **THEN** the system sends a silent passive-brake release to the steering motor so the motor stops humming against the stop.

#### Scenario: Manual steering while driving releases active motor hold after stall or settle
- **WHEN** the vehicle drives manually outside heading hold, the user commands a turn, and steering motion settles within `1°` for `250 ms`.
- **THEN** the system sends a silent passive-brake release to the steering motor while driving continues normally.

#### Scenario: Already-stalled steering with no new movement releases after the settle window
- **WHEN** the user repeats a steering command at an already-stalled angle and no new steering encoder updates arrive for `250 ms`.
- **THEN** the system still triggers the silent passive-brake release after the `250 ms` settle window.

#### Scenario: Slow steering travel extends settle detection up to the fallback timeout
- **WHEN** the steering wheel keeps turning by at least `2°` steps past `250 ms` until `1500 ms` elapses.
- **THEN** each `2°` movement resets the `250 ms` quiet window, and the `1500 ms` fallback timeout triggers the silent passive-brake release.

#### Scenario: Newer steering or safety events cancel pending stall-settle release
- **WHEN** a newer steering command, heading hold engagement, calibration run, emergency stop, or disconnect occurs during the `250 ms` settle window.
- **THEN** the pending stall-settle release cancels immediately without sending a stale release command.

#### Scenario: Post-stop heading-hold recentering releases active motor hold after settling
- **WHEN** driving with active heading hold stops cleanly, triggering a steering recenter command, and steering settles for `250 ms`.
- **THEN** the system sends a silent passive-brake release after the recenter move settles.

### Requirement: Smooth progressive braking
Braking SHALL support full stops and partial slowdowns at configurable intensity (`60%` default). It SHALL taper speed with a hard-initial ease-out curve within `800 ms` for default full stops and proportionally shorter durations down to `100 ms` for partial slowdowns. It SHALL skip duplicate steps, hold stopped wheels (`< 0.05 m/s`), clamp safely while accelerating, reject speeding up or reversing, and report interruptions.

#### Scenario: Full progressive brake engages standstill hold near zero
- **WHEN** the user triggers a full brake at `60%` intensity while driving at `1.0 m/s`.
- **THEN** speed drops most sharply on the first steps, tapers smoothly to zero within `800 ms`, engages motor hold below `0.05 m/s`, returns to Ready, and completes normally.

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** the user triggers a partial brake to `0.4 m/s` at `60%` intensity while driving at `1.0 m/s`.
- **THEN** speed slows with larger initial steps tapering toward `0.4 m/s` in proportionally less than `800 ms`, stays in Driving without locking wheels, and completes normally.

#### Scenario: Braking intensity scales ramp duration faster or slower than default
- **WHEN** the user triggers braking at `100%` intensity versus `30%` intensity from the same speed.
- **THEN** `100%` intensity finishes faster than the `800 ms` nominal duration, and `30%` intensity ramps over a longer duration.

#### Scenario: Partial brake while accelerating clamps safely without accelerating
- **WHEN** target speed is `1.0 m/s`, actual speed accelerates through `0.2 m/s`, and the user triggers a brake to `0.8 m/s`.
- **THEN** the brake succeeds without rejecting, clamps target speed down to `0.2 m/s` without speeding up, and completes normally.

#### Scenario: Partial brake target below standstill threshold snaps to full stop
- **WHEN** the vehicle cruises at `0.065 m/s` and a partial brake targets `0.032 m/s` (below `0.05 m/s`).
- **THEN** braking goes to a full stop with electrical brake hold and enters Ready instead of leaving the motor turning slowly.

#### Scenario: Progressive brake avoids duplicate consecutive speed updates
- **WHEN** consecutive braking ticks map to the same discrete motor speed step.
- **THEN** the driver omits the redundant motor command while braking progress keeps advancing.

#### Scenario: Brake rejects targets that accelerate or reverse direction
- **WHEN** the vehicle drives forward at `1.0 m/s` and a brake target of `2.0 m/s` or `-0.5 m/s` is requested.
- **THEN** the brake rejects without changing target speed or sending motor commands.

#### Scenario: Superseded brake ramp reports incomplete
- **WHEN** a new brake, drive speed command, or emergency stop interrupts an active partial brake before target speed.
- **THEN** the interrupted brake reports incomplete instead of completed.

#### Scenario: Braking without explicit intensity uses the 60% default
- **WHEN** the user triggers braking while driving without specifying an intensity.
- **THEN** progressive braking ramps along the ease-out curve using the driver's `60%` default braking intensity.
