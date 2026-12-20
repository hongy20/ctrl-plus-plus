# Spec Delta

## REMOVED Requirements

### Requirement: Full-range calibrated steering control
**Reason**: Steering release to passive braking now applies only in Ready, and Driving now holds the steering target continuously (issue #57). The old "Manual steering while driving releases active motor hold" behavior no longer applies.
**Migration**: Replaced by `Calibrated steering range and parked release` and `Steering target hold while driving` below.

## ADDED Requirements

### Requirement: Calibrated steering range and parked release
In Ready or Driving, steering SHALL reject unless calibrated in the current session. When calibrated, it SHALL map input across `100%` of the calibrated span and steer correctly regardless of wiring. In Ready, after a manual turn or post-stop recentering, the system SHALL release active hold to silent passive braking after `250 ms` of settle or stall (ignoring `±1°` chatter) or a `1500 ms` fallback, unless superseded or stopped first. In Driving, it SHALL NOT release.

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
- **THEN** the system sends a silent passive-brake release to the steering motor so the motor stops humming against the stop, and it keeps the remembered steering target.

#### Scenario: Manual steering while driving keeps active hold
- **WHEN** the vehicle drives manually outside heading hold, the user commands a turn, and steering motion settles within `1°` for `250 ms`.
- **THEN** the system does not send a passive-brake release and keeps active steering hold while driving continues.

#### Scenario: Already-stalled steering with no new movement releases after the settle window
- **WHEN** the vehicle is in Ready, the user repeats a steering command at an already-stalled angle, and no new steering encoder updates arrive for `250 ms`.
- **THEN** the system still triggers the silent passive-brake release after the `250 ms` settle window and keeps the remembered target.

#### Scenario: Slow steering travel extends settle detection up to the fallback timeout
- **WHEN** the vehicle is in Ready and the steering wheel keeps turning by at least `2°` steps past `250 ms` until `1500 ms` elapses.
- **THEN** each `2°` movement resets the `250 ms` quiet window, and the `1500 ms` fallback timeout triggers the silent passive-brake release.

#### Scenario: Newer steering or safety events cancel pending stall-settle release
- **WHEN** a newer steering command, heading hold engagement, calibration run, emergency stop, or disconnect occurs during the `250 ms` settle window.
- **THEN** the pending stall-settle release cancels immediately without sending a stale release command.

#### Scenario: Post-stop heading-hold recentering releases active motor hold after settling
- **WHEN** driving with active heading hold stops cleanly into Ready, triggering a steering recenter command, and steering settles for `250 ms`.
- **THEN** the system sends a silent passive-brake release after the recenter move settles.

#### Scenario: Clean stop returns to Ready and applies settle release
- **WHEN** driving stops cleanly and the vehicle returns to Ready.
- **THEN** active steering hold releases to silent passive braking once steering settles for `250 ms` or hits the `1500 ms` fallback timeout.

### Requirement: Steering target hold while driving
The system SHALL remember the latest steering target from manual steering, heading hold, U-turn, or post-stop recenter, keep it across Ready release, and clear it when session calibration resets. Steering counts as reached within `±1°`. In Driving, when stalled off target by over `1°`, it SHALL re-send the target at most once per `150 ms`. It SHALL NOT interrupt wheels moving toward target, correct while heading hold is engaged, or correct outside Driving or in safety states.

#### Scenario: Parked steering miss re-sends target when driving starts
- **WHEN** the vehicle is in Ready, the user commands steering to `-7°`, the wheels settle at `-9°` (2° off), the motor releases to passive braking, and the user then starts driving.
- **THEN** the system sends the `-7°` steering target again without overshoot-and-return as steering updates arrive in Driving.

#### Scenario: Parked steering stall re-sends target when driving starts
- **WHEN** the vehicle is in Ready, the user commands steering to `+27°`, tire scrub holds the wheels at `8°`, the motor releases to passive braking, and the user then starts driving.
- **THEN** the system sends the `+27°` steering target again while driving so the wheels move toward the target as the car rolls.

#### Scenario: Steering within one degree does not re-send target
- **WHEN** the vehicle is in Driving with a remembered target of `-7°` and the measured steering angle is `-6°`, `-7°`, or `-8°`.
- **THEN** the system treats the target as reached and sends no correction command.

#### Scenario: Drift while driving triggers a steering re-send
- **WHEN** the vehicle is in Driving with a remembered target of `+27°` and a bump pushes the measured steering angle to `+24°` (`3°` off).
- **THEN** the system sends the `+27°` target again to hold the steering position.

#### Scenario: Driving corrections are rate-limited to once every 150 ms
- **WHEN** the vehicle is in Driving and steering stays more than `1°` off target across rapid steering updates.
- **THEN** the system sends at most one correction command every `150 ms`.

#### Scenario: Actively moving steering is not interrupted mid-travel
- **WHEN** the vehicle is in Driving and steering moves steadily closer to its remembered target in steps of at least `2°`.
- **THEN** the system does not re-send the target while motion continues toward it, and re-sends only if steering stalls off target for `150 ms` or drifts away.

#### Scenario: Heading hold supplies the remembered target while driving
- **WHEN** heading hold is engaged while driving and commands a steering correction angle.
- **THEN** heading hold owns steering using its latest correction as the remembered target, and the hold correction loop does not send competing re-sends while heading hold stays engaged.

#### Scenario: Non-driving and safety states send no steering corrections
- **WHEN** the vehicle is in Ready, Calibrating, Emergency Stop, Disconnected, low-battery cutoff, or disconnecting, even if the measured steering angle is more than `1°` from the remembered target.
- **THEN** the system sends no steering correction command.

#### Scenario: Clearing session steering calibration forgets the steering target
- **WHEN** session steering calibration resets or clears.
- **THEN** the system clears the remembered steering target and sends no correction until a new target is commanded after calibration.
