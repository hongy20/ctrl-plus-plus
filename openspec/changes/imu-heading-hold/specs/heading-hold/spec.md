# Spec Delta

## Purpose

Adjusts the steering angle automatically using live heading feedback to help the vehicle hold a straight course forward or backward while user steering stays centered.

## ADDED Requirements

### Requirement: Heading hold engagement conditions
While heading hold is enabled, the system SHALL engage it only during non-zero driving speed. Engagement SHALL also require calibrated session steering, user steering inside center deadband, and fresh heading telemetry.

#### Scenario: Centered forward drive engages heading hold
- **WHEN** steering is calibrated, user steering stays centered, hub heading updates stay fresh, and forward driving starts.
- **THEN** the system engages heading hold.

#### Scenario: No heading telemetry means no heading hold
- **WHEN** hub heading is unavailable or older than `300 ms`.
- **THEN** heading hold does not engage, and centered steering holds the calibrated center position directly.

#### Scenario: Disabled heading hold never engages
- **WHEN** the user turns heading hold off and the vehicle drives with steering centered.
- **THEN** the system sends no automatic steering adjustments for heading hold.

### Requirement: Heading hold reference capture
When engaging from standstill, reversing, centering steering while driving, or regaining fresh heading, the system SHALL clear prior drift correction. It SHALL wait `300 ms` to settle and lock current heading as the straight reference.

#### Scenario: Reference is captured after the settle window
- **WHEN** heading hold engages from standstill.
- **THEN** the system sends no correction during the `300 ms` settle window. Live heading then becomes the reference heading.

#### Scenario: Reversing direction records a new reference
- **WHEN** heading hold is active during forward drive and the user commands reverse speed.
- **THEN** the controller resets and locks a new reference heading for reverse travel after the `300 ms` settle window.

### Requirement: Direction-aware steering correction
While heading hold is active, the system SHALL track heading error from the locked reference. It SHALL apply smooth proportional and steady-bias steering corrections for forward or reverse motion within the `50%` limit through calibrated steering.

#### Scenario: Counter-clockwise drift going forward steers right
- **WHEN** heading hold is active driving forward and the vehicle drifts `10°` counter-clockwise from its reference.
- **THEN** steering adjusts toward the clockwise right side of calibrated center within the `50%` correction limit.

#### Scenario: The same drift going backward steers the opposite way
- **WHEN** heading hold is active driving in reverse and the vehicle drifts `10°` counter-clockwise from its reference.
- **THEN** steering adjusts toward the left side of calibrated center.

#### Scenario: Persistent offset is removed by steady-bias compensation
- **WHEN** constant mechanical bias causes steady yaw drift during motion.
- **THEN** steady-bias compensation builds gradually up to the `50%` cap until heading error returns inside `±1°`.

### Requirement: Heading hold correction limits
Heading errors within `±1°` SHALL count as on-course without proportional steering correction. Steady-bias accumulation SHALL advance only while measured vehicle speed exceeds standstill (`>= 0.05 m/s`) and stay within the `50%` correction limit.

#### Scenario: No bias buildup at standstill
- **WHEN** heading hold is active while measured speed stays near standstill, such as during acceleration or stall.
- **THEN** steady-bias accumulation pauses so steering does not wind up before the vehicle moves.

### Requirement: Heading hold write rate limiting
Steering commands for heading hold SHALL send only when the new steering angle differs by at least `2°` from the previous target. The system SHALL send at most `10` updates per second to prevent link congestion.

#### Scenario: Small changes do not flood the link
- **WHEN** the computed adjustment changes by under `2°` or arrives before the `10 Hz` interval elapses.
- **THEN** the system sends no redundant steering command to the hub.

### Requirement: Heading hold disengagement triggers
Heading hold SHALL disengage immediately without trailing steering writes whenever the user steers outside center, speed reaches zero, or braking finishes. It SHALL also disengage when heading stalls (`> 300 ms`), heading hold disables, or emergency stop, low battery, drive stall, disconnect, calibration, or reset occurs.

#### Scenario: User steering overrides heading hold
- **WHEN** heading hold is active and the user steers away from center.
- **THEN** heading hold disengages immediately, the user's steering angle applies, and no later hold write overrides it.

#### Scenario: Emergency stop wins over heading hold
- **WHEN** heading hold is active and emergency stop triggers.
- **THEN** heading hold disengages immediately without trailing hold writes. Emergency stop brakes the drive motor and cuts steering power.

### Requirement: Steering re-center on heading hold exit
When heading hold exits on stop, stale heading, or user disable while steering stays centered, the system SHALL send one command to exact center. Other exits SHALL NOT send this command.

#### Scenario: Stopping returns steering to exact center
- **WHEN** heading hold is active with a non-zero trim correction and the user brakes smoothly to a stop.
- **THEN** heading hold disengages on entering Ready and returns steering once to exact calibrated center.

#### Scenario: Stale heading telemetry stops correcting
- **WHEN** heading hold is active and no heading update arrives for `300 ms`.
- **THEN** heading hold disengages and returns steering once to exact calibrated center.

### Requirement: Heading hold session control and status
The session SHALL default heading hold to enabled per session without storing hub settings and allow toggling it on or off. It SHALL report active status (reference heading, error, correction) or inactive status and notify UIs.

#### Scenario: Status reflects an active hold
- **WHEN** heading hold engages during a forward drive.
- **THEN** live status reports active along with the reference heading, current error, and applied correction.

#### Scenario: Disable from the session
- **WHEN** the user turns heading hold off via the session while active.
- **THEN** heading hold disengages, reports disabled, and returns steering to exact center if user steering stays centered.

### Requirement: Heading hold debug logging
When diagnostic recording is active, the session SHALL log a `HeadingHold` event on every engage and disengage. Engage logs SHALL include reference heading and direction, and disengage logs SHALL include the exit reason.

#### Scenario: Engage and disengage are traced
- **WHEN** heading hold engages during forward drive and later turns off while diagnostic recording is active.
- **THEN** the diagnostic log contains a `HeadingHold` engage entry followed by a disengage entry citing disabled.

### Requirement: Bench heading hold controls
The bench workspace SHALL show a `Heading Hold` toggle bound to session heading-hold state. While active, it SHALL show live reference heading, error in degrees, and correction percentage without moving page controls.

#### Scenario: Bench shows the toggle and readout
- **WHEN** the bench workspace is connected and heading hold is active.
- **THEN** the `Heading Hold` toggle shows checked, and the reserved readout shows reference heading, error, and correction.
