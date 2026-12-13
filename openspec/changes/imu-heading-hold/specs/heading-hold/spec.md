# Spec Delta

## Purpose

Keeps the vehicle driving straight, forward or backward, while the user's steering command is centred. It trims the steering around `centerPos` in a closed loop on Hub IMU yaw, which compensates for steering-linkage play and floor scrub that leave the front wheels slightly off-centre.

## ADDED Requirements

### Requirement: Heading hold engagement conditions
While heading hold is enabled, `VehicleDriver` SHALL engage it only when the driver is `DRIVING` with a non-zero commanded speed, `isSteeringReady()` is `true`, the last user steering command satisfies `|angleNorm| < HEADING_HOLD_STEER_DEADBAND`, and IMU heading was updated within `HEADING_HOLD_IMU_STALE_MS`.

#### Scenario: Centred forward drive engages heading hold
- **WHEN** steering is calibrated, the user's last steering command is `0`, IMU heading is fresh, and `setSpeed(+0.5)` moves the driver to `DRIVING`
- **THEN** heading hold engages

#### Scenario: No IMU telemetry means no heading hold
- **WHEN** `getHeadingDeg()` is `null` or the last IMU frame is older than `HEADING_HOLD_IMU_STALE_MS`
- **THEN** heading hold does not engage, and a centred steering command maps to exactly `centerPos` as before

#### Scenario: Disabled heading hold never engages
- **WHEN** heading hold is disabled and the vehicle drives with steering at `0`
- **THEN** no heading-hold steering writes are sent

### Requirement: Heading hold reference capture
On each engagement, the driver SHALL reset the controller, wait `HEADING_HOLD_SETTLE_MS`, then record the current `headingDeg` as the reference heading. An engagement happens on: a start from standstill, a reversal of the commanded drive direction, steering returning inside the deadband while `DRIVING`, or IMU data becoming fresh again.

#### Scenario: Reference is captured after the settle window
- **WHEN** heading hold engages from standstill
- **THEN** no correction is sent during `HEADING_HOLD_SETTLE_MS`, after which the current heading becomes the reference heading

#### Scenario: Reversing direction records a new reference
- **WHEN** heading hold is active driving forward and the user commands a negative speed
- **THEN** the controller resets and records a new reference heading for the reverse run after `HEADING_HOLD_SETTLE_MS`

### Requirement: Direction-aware PI steering correction
While heading hold is active, the driver SHALL compute `errorDeg = referenceHeadingDeg - headingDeg` (clockwise positive) and `correctionNorm = clamp(directionSign * (HEADING_HOLD_KP * errorDeg + HEADING_HOLD_KI * ∫errorDeg dt), ±HEADING_HOLD_MAX_CORRECTION_NORM)`. Here `directionSign` is the sign of the commanded drive speed. The driver SHALL send `correctionNorm` through the calibrated `setSteering` position mapping.

#### Scenario: Counter-clockwise drift going forward steers right
- **WHEN** heading hold is active driving forward and the heading has drifted `10°` counter-clockwise from the reference
- **THEN** a steering write is sent whose target lies on the right (clockwise) side of `centerPos`, within `HEADING_HOLD_MAX_CORRECTION_NORM`

#### Scenario: The same drift going backward steers the opposite way
- **WHEN** heading hold is active driving backward and the heading has drifted `10°` counter-clockwise from the reference
- **THEN** a steering write is sent whose target lies on the left side of `centerPos`

#### Scenario: Persistent offset is removed by the integral term
- **WHEN** a constant steering bias makes the vehicle yaw steadily while heading hold is active
- **THEN** the correction grows through the integral term, up to `HEADING_HOLD_MAX_CORRECTION_NORM`, until the heading error converges inside `HEADING_HOLD_DEADBAND_DEG`

### Requirement: Heading hold correction limits
Errors within `±HEADING_HOLD_DEADBAND_DEG` SHALL count as zero for the proportional term. The integral term SHALL accumulate only while `|measured speed| >= HEADING_HOLD_MIN_SPEED_MPS`, and SHALL be clamped so that it alone cannot exceed `HEADING_HOLD_MAX_CORRECTION_NORM`.

#### Scenario: No integral wind-up at standstill
- **WHEN** heading hold is active but the measured drive speed is below `HEADING_HOLD_MIN_SPEED_MPS` (for example while accelerating or stalled)
- **THEN** the integral term does not change

### Requirement: Heading hold write rate limiting
A heading-hold steering write SHALL be sent only when the mapped target position differs from the last sent target by at least `HEADING_HOLD_MIN_STEP_DEG`, and at least `1000 / HEADING_HOLD_MAX_HZ` ms after the previous heading-hold write.

#### Scenario: Small changes do not flood the link
- **WHEN** the computed target changes by less than `HEADING_HOLD_MIN_STEP_DEG`, or the minimum interval has not passed since the last heading-hold write
- **THEN** no new steering write is sent

### Requirement: Heading hold disengagement triggers
Heading hold SHALL disengage immediately, with no later heading-hold write (including stale in-flight ones), on any of these: user steering outside the deadband, commanded speed `0` or the brake reaching `READY`, stale IMU, being disabled, `emergencyStop()`, low-battery cutoff, drive-stall stop, disconnect or link loss, entering `CALIBRATING`, or a hub calibration epoch change.

#### Scenario: User steering overrides heading hold
- **WHEN** heading hold is active and the user calls `setSteering(0.6)`
- **THEN** heading hold disengages, the user's `0.6` target is sent, and no later heading-hold write overrides it

#### Scenario: Emergency stop wins over heading hold
- **WHEN** heading hold is active and `emergencyStop()` is called
- **THEN** heading hold disengages synchronously, no heading-hold steering write is sent afterward, and the normal drive-brake / steer-coast emergency writes are sent

### Requirement: Steering re-centre on heading hold exit
When heading hold disengages because the vehicle stopped, because the IMU went stale, or because it was disabled while the user's steering is still centred, the driver SHALL send one steering write to exactly `centerPos`. For any other trigger, the driver SHALL NOT send this re-centre write.

#### Scenario: Stopping returns steering to exact centre
- **WHEN** heading hold is active with a non-zero correction and the user brakes to `0`
- **THEN** heading hold disengages when the brake reaches `READY`, and one steering write to exactly `centerPos` is sent

#### Scenario: Stale IMU stops correcting
- **WHEN** heading hold is active and no IMU frame arrives for `HEADING_HOLD_IMU_STALE_MS`
- **THEN** heading hold disengages and steering returns to exactly `centerPos`

### Requirement: Heading hold session API
`VehicleSession` SHALL expose `session.drive.setHeadingHoldEnabled(enabled)`, `isHeadingHoldEnabled()`, and `getHeadingHoldStatus()`. The status SHALL be `{ active, referenceHeadingDeg, errorDeg, correctionNorm }` while active and `null` otherwise. Heading hold SHALL be enabled by default per session, SHALL NOT be persisted to the Hub, and subscribers SHALL be notified when it changes.

#### Scenario: Status reflects an active hold
- **WHEN** heading hold engages during a forward drive
- **THEN** `getHeadingHoldStatus()` returns `active: true` with the reference heading, current error and correction

#### Scenario: Disable from the session
- **WHEN** `session.drive.setHeadingHoldEnabled(false)` is called while the hold is active
- **THEN** heading hold disengages, `isHeadingHoldEnabled()` is `false`, and steering returns to `centerPos` if the user's steering is centred

### Requirement: Heading hold debug logging
The debug logger SHALL record a `state` entry tagged `HeadingHold` on each engage (with reference heading and direction) and each disengage (with reason).

#### Scenario: Engage and disengage are traced
- **WHEN** heading hold engages during a forward drive and is then disabled
- **THEN** the trace contains a `HeadingHold` engage entry followed by a disengage entry with reason `disabled`

### Requirement: Bench heading hold controls
`BenchApp` SHALL show a `Heading Hold` toggle bound to `setHeadingHoldEnabled`, and while the hold is active it SHALL show a readout of reference heading, error (°) and correction (%), without shifting the layout.

#### Scenario: Bench shows the toggle and readout
- **WHEN** `BenchApp` is connected and heading hold is active
- **THEN** the toggle is checked and the readout shows reference, error and correction
