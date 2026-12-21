# Spec Delta

## MODIFIED Requirements

### Requirement: Session steering auto-homing calibration
When steering calibration starts in Ready, the system SHALL mark steering unready. For each side, it SHALL drive slowly forward while sweeping steering gently to the stop, brake, hold that stop with driving hold power, and reverse back toward start. After the second return stops, if stops span at least `20°`, it SHALL center steering to the midpoint with driving hold power. It SHALL release drive, apply limits and center, remember straight intention, and return to Ready.

#### Scenario: Successful steering calibration computes center and applies session limits
- **WHEN** steering calibration runs in Ready with clear floor space.
- **THEN** for each side, the vehicle rolls forward slowly while seeking the stop, brakes, holds that detected stop with driving hold power, and reverses the measured travel back toward start. After the second return stops, steering centers to the midpoint with driving hold power. The drive motor releases, session limits and center apply, steering intention starts as straight, and state returns to Ready.

#### Scenario: Steering calibration detects stall despite ±1° mechanical stop chatter
- **WHEN** the steering motor reaches a mechanical stop while rolling forward and chatters back and forth by `±1°`.
- **THEN** calibration detects the stop without waiting for the `5 s` homing timeout, reverses back toward start, and completes normally.

#### Scenario: Steering calibration rejects stale completion after profile reset or forget
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration runs.
- **THEN** steering calibration stops the drive and steering motors without applying stale limits or marking steering ready, returns to Ready, and rejects.

#### Scenario: Steering calibration rejects while driving
- **WHEN** the caller triggers steering calibration while the vehicle drives.
- **THEN** the system rejects the request without stopping the vehicle or interrupting drive monitoring.

#### Scenario: Steering calibration times out if no stall occurs
- **WHEN** steering fails to reach a mechanical stop within the `5 s` homing timeout or within the `0.6 m` forward travel limit, or a return pass exceeds `6 s`.
- **THEN** the system brakes and releases the drive motor, cuts steering power, and fails calibration. Steering stays unready without invalid limits, and state returns to Ready.

#### Scenario: Steering calibration rejects zero-span mechanical jam
- **WHEN** detected left and right steering stops span less than `20°`.
- **THEN** calibration brakes and releases the drive motor and cuts steering power without reversing or applying session limits, fails, and restores Ready state (or Emergency Stop if a fault occurred).

#### Scenario: Steering calibration aborts on drive stall during forward homing or return pass
- **WHEN** the drive wheels hit an obstacle and stall during either forward homing sweep or either return-reverse pass.
- **THEN** the system brakes and releases the drive motor, cuts steering power, keeps steering unready without invalid limits, returns to Ready, and fails calibration.

### Requirement: Calibration steering moves use driving hold power
After gentle pushes find left and right stops during rolling steering homing, every calibration hold and centering move SHALL use normal driving hold stiffness. This applies to holding each detected stop during its reverse return pass, midpoint centering after the second return stops, pre-drive straight-tracking trim moves, and 1-meter distance centering so floor friction holds angle consistently.

#### Scenario: Rolling homing centers to midpoint with driving hold power
- **WHEN** rolling homing finds valid left and right stops and centers steering after the second return pass stops.
- **THEN** steering moves to the midpoint using the same hold stiffness used during normal driving.

#### Scenario: Rolling homing holds each stop during its reverse return with driving hold power
- **WHEN** rolling homing detects the left or right stop and reverses back toward start.
- **THEN** steering holds that detected stop during the reverse return pass using the same hold stiffness used during normal driving.

#### Scenario: Homing stop-seeking pushes stay gentle
- **WHEN** rolling steering calibration sweeps toward the left and right mechanical stops while rolling forward.
- **THEN** the stop-seeking pushes continue using gentle calibration power.

#### Scenario: Distance calibration centers with driving hold power
- **WHEN** 1-meter distance calibration centers steering before straight-tracking trim and between trim passes.
- **THEN** steering moves using normal driving hold stiffness.
