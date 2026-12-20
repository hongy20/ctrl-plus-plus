# heading-hold Specification

## Purpose

Remembers straight steering intention across sessions and adjusts steering automatically using live heading feedback to hold a straight course during driving and 1-meter speed calibration.

## Requirements

### Requirement: Remembered straight steering intention
The system SHALL remember the user's steering intention across operations. Session steering calibration SHALL initialize that intention to straight, and stopping, braking, or changing drive direction SHALL keep it until the user commands steering outside the center deadband.

#### Scenario: Driving right after calibration remembers straight intention without re-centering
- **WHEN** session steering calibration completes and the user drives forward without sending a manual steering command first.
- **THEN** the system treats steering intention as straight and engages heading hold whenever fresh hub heading telemetry exists.

#### Scenario: Straight intention persists across stops and direction reversals
- **WHEN** the user centers steering, drives forward, stops or brakes, and then drives in reverse without steering away from center.
- **THEN** the remembered straight intention stays active across the stop and direction reversal.

#### Scenario: Manual steering clears straight intention until the user centers again
- **WHEN** the user commands steering outside the center deadband and stops, then later starts driving again before returning steering inside center.
- **THEN** the remembered non-center steering intention stays active and heading hold remains disengaged until the user commands steering back inside center.

### Requirement: Direction-aware steering correction
While heading hold is active, the system SHALL track heading error from the locked reference. It SHALL apply smooth proportional, derivative yaw-rate damping, and steady-bias steering corrections for forward or reverse motion within the `50%` limit through calibrated steering. It SHALL pause steady-bias growth while saturated in the error direction.

#### Scenario: Counter-clockwise drift going forward steers right
- **WHEN** heading hold is active driving forward and the vehicle drifts `10°` counter-clockwise from its reference.
- **THEN** steering adjusts toward the clockwise right side of calibrated center within the `50%` correction limit.

#### Scenario: The same drift going backward steers the opposite way
- **WHEN** heading hold is active driving in reverse and the vehicle drifts `10°` counter-clockwise from its reference.
- **THEN** steering adjusts toward the left side of calibrated center.

#### Scenario: Persistent offset is removed by steady-bias compensation
- **WHEN** constant mechanical bias causes steady yaw drift during motion.
- **THEN** steady-bias compensation builds gradually up to the `50%` cap until heading error returns inside `±1°`.

#### Scenario: Derivative yaw-rate damping prevents overshoot across reference
- **WHEN** heading hold is active in forward or reverse motion and heading swings rapidly back toward the locked reference.
- **THEN** derivative yaw-rate damping reduces the steering command before the vehicle crosses the reference, limiting left-right oscillation.

### Requirement: Heading hold correction limits
Heading errors within `±1°` SHALL count as on-course without proportional steering correction. Steady-bias accumulation SHALL advance only while measured vehicle speed exceeds standstill (`>= 0.05 m/s`) and stay within the `50%` correction limit.

#### Scenario: Small heading errors inside deadband send no proportional correction
- **WHEN** heading hold is active and live heading stays within `±1°` of the locked reference.
- **THEN** proportional correction remains zero and steady-bias accumulation stops growing.

#### Scenario: No bias buildup at standstill
- **WHEN** heading hold is active while measured speed stays near standstill, such as during acceleration or stall.
- **THEN** steady-bias accumulation pauses so steering does not wind up before the vehicle moves.

### Requirement: Heading hold write rate limiting
Steering commands for heading hold SHALL send only when the new steering angle differs by at least `2°` from the previous target. The system SHALL send at most `10` updates per second to prevent link congestion.

#### Scenario: Small changes do not flood the link
- **WHEN** the computed adjustment changes by under `2°` or arrives before the `10 Hz` interval elapses.
- **THEN** the system sends no redundant steering command to the hub.

### Requirement: Heading hold disengagement triggers
Heading hold SHALL disengage immediately without trailing steering writes whenever the user steers outside center, speed reaches zero, braking finishes, or 1-meter distance calibration finishes or aborts. It SHALL also disengage when heading stalls (`> 300 ms`), heading diverges while correction saturates, heading hold disables, or emergency stop, low battery, drive stall, disconnect, steering calibration, or reset occurs.

#### Scenario: User steering overrides heading hold
- **WHEN** heading hold is active and the user steers away from center.
- **THEN** heading hold disengages immediately, the user's steering angle applies, and no later hold write overrides it.

#### Scenario: Emergency stop wins over heading hold
- **WHEN** heading hold is active and emergency stop triggers.
- **THEN** heading hold disengages immediately without trailing hold writes. Emergency stop brakes the drive motor and cuts steering power.

#### Scenario: Runaway heading error disengages heading hold
- **WHEN** heading hold correction saturates at `50%` and heading error keeps growing past the divergence threshold.
- **THEN** heading hold disengages immediately without further hold writes.

#### Scenario: Steering calibration disengages heading hold without stale writes
- **WHEN** steering calibration starts or hub calibration resets while heading hold holds a non-zero correction.
- **THEN** heading hold disengages immediately and sends no trailing hold or re-center writes.

### Requirement: Heading hold session control and status
The session SHALL default heading hold to enabled per session without storing hub settings and allow toggling it on or off. It SHALL report active status (reference heading, error, correction) or inactive status and notify UIs.

#### Scenario: Status reflects an active hold
- **WHEN** heading hold engages during a forward drive.
- **THEN** live status reports active along with the reference heading, current error, and applied correction.

#### Scenario: Disable from the session
- **WHEN** the user turns heading hold off via the session while active.
- **THEN** heading hold disengages, reports disabled, and returns steering to calibrated center if steering intention stays straight.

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

### Requirement: Heading hold engagement rules
While heading hold is enabled, the system SHALL engage it during non-zero driving speed and during the `1.0 m` drive phase of 1-meter distance calibration after pre-drive straight-tracking trim finishes. It SHALL stay disengaged during pre-drive straight-tracking trim passes. Engagement SHALL also require calibrated session steering, straight steering intention, and fresh hub heading telemetry (`<= 300 ms`).

#### Scenario: Centered forward drive engages heading hold
- **WHEN** steering is calibrated, steering intention is straight, hub heading updates stay fresh, and forward driving starts.
- **THEN** the system engages heading hold.

#### Scenario: One-meter distance calibration engages heading hold
- **WHEN** the 1-meter distance calibration drive starts after pre-drive trim completes with heading hold enabled and fresh hub heading updates.
- **THEN** the system engages heading hold for the 1-meter drive.

#### Scenario: Pre-drive straight-tracking trim runs without heading hold interference
- **WHEN** 1-meter distance calibration runs back-and-forth straight-tracking trim passes with heading hold enabled.
- **THEN** heading hold stays disengaged while trimming so each pass tests the candidate home steering angle directly.

#### Scenario: No heading telemetry means no heading hold
- **WHEN** hub heading is unavailable or older than `300 ms`.
- **THEN** heading hold does not engage, and straight steering holds calibrated center directly.

#### Scenario: Disabled heading hold never engages
- **WHEN** the user turns heading hold off and the vehicle drives with straight steering intention.
- **THEN** the system sends no automatic steering adjustments for heading hold.

### Requirement: Heading reference capture for driving and distance calibration
When engaging from standstill during driving, reversing direction, returning steering to center while driving, or regaining fresh heading, the system SHALL clear prior drift correction, wait `300 ms` to settle, and lock current heading as the straight reference. When engaging at the start of the `1.0 m` drive after pre-drive straight-tracking trim confirms straight wheels, it SHALL clear prior correction and lock the starting heading immediately.

#### Scenario: Reference is captured after the settle window during driving
- **WHEN** heading hold engages from standstill during driving.
- **THEN** the system sends no correction during the `300 ms` settle window. Live heading then becomes the reference heading.

#### Scenario: Distance calibration locks starting heading immediately
- **WHEN** heading hold engages at the start of the 1-meter calibration drive after pre-drive trim settles steering at the confirmed center.
- **THEN** the system locks the starting heading immediately without waiting `300 ms`.

#### Scenario: Reversing direction records a new reference
- **WHEN** heading hold is active during forward drive and the user commands reverse speed.
- **THEN** the controller resets and locks a new reference heading for reverse travel after the `300 ms` settle window.

### Requirement: Steering recentering on heading hold exit
When heading hold exits on stop, stale heading, completed 1-meter distance calibration, or user disable while steering intention stays straight, the system SHALL send one command to the confirmed session home center. Other exits SHALL NOT send this command.

#### Scenario: Stopping returns steering to exact center
- **WHEN** heading hold is active with a non-zero trim correction and the user brakes smoothly to a stop.
- **THEN** heading hold disengages on entering Ready and returns steering once to calibrated center.

#### Scenario: Stale heading telemetry stops correcting
- **WHEN** heading hold is active and no heading update arrives for `300 ms`.
- **THEN** heading hold disengages and returns steering once to calibrated center.

#### Scenario: Completed distance calibration returns steering to exact center
- **WHEN** heading hold finishes assisting a 1-meter distance calibration drive after the drive motor stops.
- **THEN** heading hold disengages and sends one command returning steering to the confirmed session home center.
