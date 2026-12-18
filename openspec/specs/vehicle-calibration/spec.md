# vehicle-calibration Specification

## Purpose

Defines mechanical steering homing, straight-roll center trim, two-step 1-meter speed calibration, stale-run protection, and exclusive motor control during calibration.

## Requirements

### Requirement: Session steering auto-homing calibration
When steering calibration starts in Ready, the system SHALL mark steering unready. For each side, it SHALL drive slowly forward while sweeping steering gently to the stop, brake, and reverse back toward start. During the second return, it SHALL center steering with driving hold power if stops span at least `20°`. It SHALL release drive, apply limits and center, remember straight intention, and return to Ready.

#### Scenario: Successful steering calibration computes center and applies session limits
- **WHEN** steering calibration runs in Ready with clear floor space.
- **THEN** for each side, the vehicle rolls forward slowly while seeking the stop, brakes, and reverses the measured travel back toward start. During the second return pass, steering centers to the midpoint with driving hold power. The drive motor releases, session limits and center apply, steering intention starts as straight, and state returns to Ready.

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

### Requirement: One-meter speed calibration run
Starting 1-meter speed calibration SHALL require Ready state and calibrated session steering. The system SHALL center the wheels and drive about `1.0 m` straight regardless of motor wiring direction, using heading hold when heading hold is enabled and fresh hub heading data exists. It SHALL brake smoothly to a stop, release the motor, and abort without saving on stall or timeout.

#### Scenario: Speed calibration rejects while driving
- **WHEN** the user starts 1-meter speed calibration while the vehicle drives.
- **THEN** the system rejects the request without entering calibration.

#### Scenario: Impossible wheel dimensions reject before moving
- **WHEN** configured wheel dimensions cannot produce a valid forward calibration travel distance.
- **THEN** the system rejects speed calibration before starting the drive motor and stays in Ready.

#### Scenario: Either motor orientation stops at the one-meter target travel
- **WHEN** steering is calibrated and the drive motor completes the `1.0 m` target travel in either forward or reverse motor orientation.
- **THEN** the drive motor actively brakes, waits for coasting to stop, and releases the wheels.

#### Scenario: Speed calibration aborts on drive stall or timeout
- **WHEN** the vehicle hits an obstacle during the 1-meter run or misses the target distance within `10 s`.
- **THEN** the drive motor brakes and releases, the run fails without changing saved speed correction, and the vehicle returns to Ready.

#### Scenario: Speed calibration aborts on drive stall despite minor wheel chatter
- **WHEN** the vehicle stalls against an obstacle and the wheels chatter back and forth by less than `2°`.
- **THEN** speed calibration detects the stall, brakes and releases the drive motor, and rejects without changing speed calibration.

#### Scenario: Speed calibration rejects before steering is calibrated
- **WHEN** the user starts 1-meter speed calibration in the current session before steering calibration finishes.
- **THEN** the system rejects the request immediately without entering calibration or moving the vehicle.

#### Scenario: Speed calibration centers steering before driving
- **WHEN** 1-meter speed calibration begins after steering calibration finds a center.
- **THEN** steering moves to that center and waits to settle before starting the 1-meter drive.

#### Scenario: Speed calibration uses heading hold when enabled and fresh heading exists
- **WHEN** 1-meter speed calibration drives after centering with heading hold enabled and fresh hub heading updates.
- **THEN** heading hold locks the starting heading immediately and trims steering within its limits to keep the 1-meter run straight, returning steering to exact center once stopped.

#### Scenario: Speed calibration holds calibrated center directly when heading hold is unavailable or disabled
- **WHEN** 1-meter speed calibration runs with heading hold disabled or without fresh hub heading data.
- **THEN** the system sends no heading-hold steering adjustments and holds calibrated center directly across the 1-meter drive.

### Requirement: Exclusive vehicle control during calibration
While a calibration routine runs, the system SHALL reject manual drive speed, steering, and braking commands. Calibration SHALL keep exclusive control over the vehicle's motors.

#### Scenario: Manual driving commands rejected during calibration
- **WHEN** the user sends a speed, steering, or brake command while steering or speed calibration runs.
- **THEN** the system rejects the manual command without interrupting the running calibration.

### Requirement: Calibration steering positioning uses driving hold power
After gentle pushes find left and right stops during rolling steering homing, every calibration centering move SHALL use normal driving hold stiffness. This applies to midpoint centering during the second return pass and 1-meter speed centering so floor friction holds center consistently.

#### Scenario: Rolling homing centers to midpoint with driving hold power
- **WHEN** rolling homing finds valid left and right stops and centers steering during the second return pass.
- **THEN** steering moves to the midpoint using the same hold stiffness used during normal driving.

#### Scenario: Homing stop-seeking pushes stay gentle
- **WHEN** rolling steering calibration sweeps toward the left and right mechanical stops while rolling forward.
- **THEN** the stop-seeking pushes continue using gentle calibration power.

#### Scenario: Speed calibration centers with driving hold power
- **WHEN** 1-meter speed calibration centers steering before driving straight.
- **THEN** steering moves using normal driving hold stiffness.

### Requirement: Saving measured speed calibration
After a completed 1-meter speed calibration run, the system SHALL save speed correction from a positive distance matching the run's tire size and epoch. It SHALL then return to Ready and SHALL reject early, invalid, or stale saves.

#### Scenario: Completed speed calibration run saves empirical speed correction
- **WHEN** the 1-meter run completes and the user saves a measured distance of `1.08 m` against a `1.00 m` expected distance.
- **THEN** speed correction updates to `1.08`, the system saves it to the active hub profile, and the vehicle returns to Ready.

#### Scenario: Early save before run completion is rejected
- **WHEN** the user tries to save a measured distance while the 1-meter calibration drive still runs.
- **THEN** the system rejects saving without changing stored calibration, and the vehicle stays in calibration.

#### Scenario: Save after tire diameter change is rejected
- **WHEN** the hub's tire diameter changes after a speed calibration run starts or finishes and saving is attempted.
- **THEN** the pending run clears, calibration returns to Ready, and the system rejects saving without applying a stale correction.

#### Scenario: Save after calibration reset with unchanged diameter is rejected
- **WHEN** calibration resets after a speed run starts or finishes, even with diameter unchanged, and saving is attempted.
- **THEN** the pending speed run clears, calibration returns to Ready, and the system rejects saving.

#### Scenario: Save after forgetting hub is rejected even if profile is recreated
- **WHEN** the user forgets a hub after a speed run starts or finishes and creates a new profile. The user then tries to save the old run.
- **THEN** the system rejects saving the stale run without overwriting the recreated profile.

#### Scenario: Stale speed save after emergency stop or disconnect is rejected
- **WHEN** emergency stop or Bluetooth disconnect occurs after a speed run completes and saving is attempted afterward.
- **THEN** the system rejects saving without changing calibration. Emergency Stop or Disconnected state stays active.

### Requirement: Expected calibration distance readout
The system SHALL report the expected floor travel distance in meters for a pending speed run using that run's bound wheel settings. When no speed run is pending, it SHALL calculate that distance from the active profile's current wheel settings.

#### Scenario: Completed speed run reports bound expected meters
- **WHEN** a 1-meter speed calibration run completes for the current tire size and gear ratio.
- **THEN** the expected distance readout returns the exact baseline distance used to compute speed correction.

#### Scenario: Idle session reports expected meters from active profile
- **WHEN** no speed calibration run is pending.
- **THEN** the expected distance readout calculates the expected `1.0 m` calibration distance from the active profile's wheel and gear settings.
