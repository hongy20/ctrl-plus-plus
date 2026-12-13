# Spec Delta

## Purpose

Keeps the vehicle driving straight, forward or backward, while the user's steering input stays centered by continuously trimming steering using the hub's heading sensor to compensate for steering-linkage play and floor scrub.

## ADDED Requirements

### Requirement: Heading hold engagement conditions
While heading hold is enabled, the system SHALL engage it only when actively driving at a non-zero speed, steering is calibrated for the current session, the user's latest steering input stays inside the center deadband, and hub heading telemetry is fresh.

#### Scenario: Centred forward drive engages heading hold
- **WHEN** steering is calibrated, user steering is centered, hub heading updates are fresh, and forward driving begins
- **THEN** heading hold engages

#### Scenario: No heading telemetry means no heading hold
- **WHEN** hub heading is unavailable or older than `300 ms`
- **THEN** heading hold does not engage, and centered steering holds the calibrated center position directly

#### Scenario: Disabled heading hold never engages
- **WHEN** heading hold is turned off and the vehicle drives with steering centered
- **THEN** no automatic heading-hold steering adjustments are sent

### Requirement: Heading hold reference capture
On each engagement—starting from standstill, reversing drive direction, returning steering to center while driving, or regaining fresh heading telemetry—the system SHALL reset prior drift correction, wait `300 ms` to settle, and lock the current heading as the straight-line reference.

#### Scenario: Reference is captured after the settle window
- **WHEN** heading hold engages from standstill
- **THEN** no correction sends during the `300 ms` settle window, after which live heading becomes the reference heading

#### Scenario: Reversing direction records a new reference
- **WHEN** heading hold is active while driving forward and the user commands reverse speed
- **THEN** the controller resets and locks a new reference heading for reverse travel after the `300 ms` settle window

### Requirement: Direction-aware steering correction
While heading hold is active, the system SHALL track heading error from the locked reference and apply smooth proportional and steady-bias steering corrections—accounting for forward versus reverse motion—within the `50%` maximum correction limit through calibrated steering.

#### Scenario: Counter-clockwise drift going forward steers right
- **WHEN** heading hold is active driving forward and the vehicle drifts `10°` counter-clockwise from its reference
- **THEN** steering adjusts toward the right (clockwise) side of calibrated center within the `50%` correction limit

#### Scenario: The same drift going backward steers the opposite way
- **WHEN** heading hold is active driving in reverse and the vehicle drifts `10°` counter-clockwise from its reference
- **THEN** steering adjusts toward the left side of calibrated center

#### Scenario: Persistent offset is removed by steady-bias compensation
- **WHEN** constant mechanical bias causes steady yaw drift while moving
- **THEN** steady-bias compensation builds gradually, up to the `50%` correction cap, until heading error returns inside `±1°`

### Requirement: Heading hold correction limits
Heading errors within `±1°` SHALL count as on-course without immediate proportional steering correction, and persistent-bias accumulation SHALL advance only while measured vehicle speed exceeds standstill (`>= 0.05 m/s`) and stay bounded within the `50%` correction limit.

#### Scenario: No bias buildup at standstill
- **WHEN** heading hold is active while measured speed remains near standstill (such as while accelerating or stalled)
- **THEN** persistent-bias accumulation pauses so steering does not wind up before the vehicle moves

### Requirement: Heading hold write rate limiting
Heading-hold steering commands SHALL transmit only when the new steering angle differs by at least `2°` from the previous hold target and at most `10` updates per second are sent, preventing link congestion.

#### Scenario: Small changes do not flood the link
- **WHEN** the computed adjustment changes by less than `2°` or arrives before the `10 Hz` interval elapses
- **THEN** no redundant steering command is sent to the hub

### Requirement: Heading hold disengagement triggers
Heading hold SHALL disengage immediately—preventing any further or stale in-flight hold steering writes—whenever the user steers outside center, speed reaches zero or braking completes, heading telemetry stalls (`> 300 ms`), heading hold is disabled, or emergency stop, low battery, drive stall, disconnect, calibration, or reset occurs.

#### Scenario: User steering overrides heading hold
- **WHEN** heading hold is active and the user steers away from center
- **THEN** heading hold disengages immediately, the user's steering angle applies, and no later hold write overrides it

#### Scenario: Emergency stop wins over heading hold
- **WHEN** heading hold is active and emergency stop triggers
- **THEN** heading hold disengages immediately without trailing hold writes, and emergency drive brake and steering release execute

### Requirement: Steering re-centre on heading hold exit
When heading hold disengages because the vehicle stopped, heading updates stopped arriving, or the user disabled heading hold while steering remains centered, the system SHALL send one command returning steering to exact calibrated center; other exits SHALL NOT send this extra command.

#### Scenario: Stopping returns steering to exact centre
- **WHEN** heading hold is active with a non-zero trim correction and the user brakes smoothly to a stop
- **THEN** heading hold disengages on entering Ready and returns steering once to exact calibrated center

#### Scenario: Stale heading telemetry stops correcting
- **WHEN** heading hold is active and no heading update arrives for `300 ms`
- **THEN** heading hold disengages and steering returns once to exact calibrated center

### Requirement: Heading hold session control and status
The session SHALL default heading hold to enabled per session (without storing settings on the hub), allow toggling it on or off, expose live active status (reference heading, error, and correction) or inactive status, and notify user interfaces when status changes.

#### Scenario: Status reflects an active hold
- **WHEN** heading hold engages during a forward drive
- **THEN** live status reports active along with the reference heading, current error, and applied correction

#### Scenario: Disable from the session
- **WHEN** heading hold is turned off via the session while active
- **THEN** heading hold disengages, reports disabled, and returns steering to exact center if user steering is still centered

### Requirement: Heading hold debug logging
When diagnostic recording is enabled, the session SHALL record a state event labeled `HeadingHold` each time heading hold engages (with reference heading and drive direction) and each time it disengages (with the exit reason).

#### Scenario: Engage and disengage are traced
- **WHEN** heading hold engages during forward driving and is later turned off while diagnostic recording is enabled
- **THEN** the diagnostic log contains a `HeadingHold` engage entry followed by a disengage entry citing disabled

### Requirement: Bench heading hold controls
The hardware bench workspace SHALL render a `Heading Hold` toggle bound to session heading-hold state and, while active, show live reference heading, error in degrees, and correction percentage without shifting layout.

#### Scenario: Bench shows the toggle and readout
- **WHEN** the bench workspace is connected and heading hold is active
- **THEN** the `Heading Hold` toggle renders checked and the reserved readout shows reference heading, error, and correction
