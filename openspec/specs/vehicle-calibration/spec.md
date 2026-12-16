# vehicle-calibration Specification

## Purpose

Defines mechanical steering homing, straight-roll center trim, two-step 1-meter speed calibration, stale-run protection, and exclusive motor control during calibration.

## Requirements

### Requirement: Session steering auto-homing calibration
When steering calibration starts in Ready, the system SHALL mark steering unready. It SHALL drive steering slowly left and right to find mechanical stops across at least `20°`. It SHALL run straight-roll trim if heading data exists, apply valid limits and center for the session, and return to Ready.

#### Scenario: Successful steering calibration computes center and applies session limits
- **WHEN** mechanical homing finds left and right steering stops without hub heading data.
- **THEN** the system moves steering to the midpoint, applies limits and center for the session, marks steering ready, returns to Ready, and reports homing-fallback mode.

#### Scenario: Steering calibration detects stall despite ±1° mechanical stop chatter
- **WHEN** the steering motor reaches a mechanical stop and chatters back and forth by `±1°`.
- **THEN** calibration detects the stop without waiting for the `5 s` timeout, reverses to find the opposite stop, and completes normally.

#### Scenario: Steering calibration rejects stale completion after profile reset or forget
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration runs.
- **THEN** steering calibration stops the motor without applying stale limits or marking steering ready, returns to Ready, and rejects.

#### Scenario: Steering calibration rejects while driving
- **WHEN** the caller triggers steering calibration while the vehicle drives.
- **THEN** the system rejects the request without stopping the vehicle or interrupting drive monitoring.

#### Scenario: Steering calibration times out if no stall occurs
- **WHEN** steering fails to reach a mechanical stop within the `5 s` homing timeout.
- **THEN** the system stops the steering motor and fails calibration. Steering stays unready without invalid limits.

#### Scenario: Steering calibration rejects zero-span mechanical jam
- **WHEN** detected left and right steering stops span less than `20°`.
- **THEN** calibration fails without applying session limits and restores Ready state (or Emergency Stop if a fault occurred).

### Requirement: One-meter speed calibration run
Starting 1-meter speed calibration SHALL require Ready state and calibrated session steering. The system SHALL center the wheels and drive about `1.0 m` straight regardless of motor wiring direction. It SHALL brake smoothly to a stop, release the motor, and abort without saving on stall or timeout.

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

### Requirement: Exclusive vehicle control during calibration
While a calibration routine runs, the system SHALL reject manual drive speed, steering, and braking commands. Calibration SHALL keep exclusive control over the vehicle's motors.

#### Scenario: Manual driving commands rejected during calibration
- **WHEN** the user sends a speed, steering, or brake command while steering or speed calibration runs.
- **THEN** the system rejects the manual command without interrupting the running calibration.

### Requirement: Session straight-roll steering trim
If hub heading data exists after homing, steering calibration SHALL run up to `3` test rolls up to `40 cm`. Each roll SHALL reverse back after stopping to trim center within `2°` drift. It SHALL shrink distance on obstacles down to `20 cm` or use mechanical midpoint without heading.

#### Scenario: Converges straight tracking across forward roll and return pass
- **WHEN** mechanical homing finds a center midpoint, forward roll 1 drifts clockwise by `12°`, the car reverses to start, and roll 2 drifts `1.0°`.
- **THEN** trimming stops inside the `2°` deadband, releases the drive motor, applies the refined center for the session, marks steering ready, and reports `2` trim attempts.

#### Scenario: Finishes in one roll when initial homing is already straight
- **WHEN** the first `40 cm` forward roll finishes with settled heading drift within `2°`.
- **THEN** no return reverse or additional roll runs, the drive motor releases, steering applies the initial midpoint for the session, and calibration reports `1` attempt.

#### Scenario: Selects best measured center if yaw drift worsens or fails to converge
- **WHEN** roll 1 drifts `6°` and later trimmed rolls drift worse (`14°` and `10°`).
- **THEN** calibration picks the straightest center (`6°` drift), releases the drive motor, centers steering there, and applies it for the session.

#### Scenario: Falls back to mechanical midpoint when heading telemetry is absent
- **WHEN** mechanical stop-to-stop homing finishes on a hub without heading telemetry.
- **THEN** no test drive roll runs, the system applies the mechanical midpoint for the session, and calibration reports homing-fallback mode.

#### Scenario: Shrinks roll distance on forward stall when enough clear space remains
- **WHEN** forward roll 1 hits an obstacle and stalls while at least `20 cm` (`75%` of reached travel) remains available.
- **THEN** the driver brakes, discards the skewed heading reading, and shrinks the roll distance to `75%` of reached travel. It then reverses to start and retries outside the `3`-attempt budget.

#### Scenario: Aborts without applying limits when clear space drops below minimum or stall retries exhaust
- **WHEN** a forward obstacle cuts available roll space below `20 cm` or exceeds `2` obstacle retries.
- **THEN** the drive motor brakes and releases, steering stays unready without session limits, the vehicle returns to Ready, and calibration reports an insufficient-space error.

#### Scenario: Stops forward roll early on sharp veer and reverses exact distance
- **WHEN** live heading drifts by `15°` mid-roll before reaching `40 cm`.
- **THEN** the forward roll brakes early, waits for coasting to stop, trims steering from settled drift, and reverses the exact traveled distance before the next attempt.

#### Scenario: Aborts without applying limits if return-reverse stalls or straight roll times out
- **WHEN** the vehicle stalls during a return-reverse pass or exceeds the `6 s` roll timeout.
- **THEN** the drive motor brakes and releases, steering stays unready without session limits, the vehicle returns to Ready, and calibration fails.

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
