# Spec Delta

## REMOVED Requirements

### Requirement: Heading hold engagement conditions
**Reason**: Heading hold must remain off during pre-drive straight-tracking trim so candidate centers reflect mechanical straightness, and engage only for the `1.0 m` distance calibration drive.
**Migration**: Replaced by `Heading hold engagement rules` below.

### Requirement: Heading hold reference capture
**Reason**: Updated wording and scenario title from 1-meter speed calibration to 1-meter distance calibration after straight-tracking confirmation.
**Migration**: Replaced by `Heading reference capture for driving and distance calibration` below.

### Requirement: Steering re-center on heading hold exit
**Reason**: Updated wording and scenario title from speed calibration to distance calibration, returning steering to the confirmed session home center.
**Migration**: Replaced by `Steering recentering on heading hold exit` below.

## ADDED Requirements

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

## MODIFIED Requirements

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
