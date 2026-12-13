# Spec Delta

## REMOVED Requirements

### Requirement: Calibration tuning constants
**Reason**: Removed internal constant-export specification so calibration requirements describe observable behaviors and user-meaningful thresholds rather than code symbols.
**Migration**: Observable thresholds appear directly in the behavioral calibration requirements below.

### Requirement: Speed calibration run
**Reason**: Refactored requirement title and wording to omit method signatures, encoder math, and raw motor packet arguments.
**Migration**: Replaced by `One-meter speed calibration run` below.

### Requirement: Calibration control interlock
**Reason**: Refactored requirement title and wording to omit driver class names, state constants, and method calls.
**Migration**: Replaced by `Exclusive vehicle control during calibration` below.

### Requirement: IMU straight-roll steering trim constants
**Reason**: Removed internal constant-export specification so straight-roll trim describes observable distances, attempt limits, and angles rather than code constants.
**Migration**: User-meaningful trim parameters appear directly in `Straight-roll steering trim` below.

### Requirement: IMU straight-roll steering trim
**Reason**: Refactored requirement title and wording to omit internal variable names, method signatures, and motor commands.
**Migration**: Replaced by `Straight-roll steering trim` below.

### Requirement: Save empirical speed calibration
**Reason**: Refactored requirement title and wording to omit internal locking primitives, state names, and variable names.
**Migration**: Replaced by `Saving measured speed calibration` below.

### Requirement: Speed calibration theoretical distance readout
**Reason**: Refactored requirement title and wording to omit function names and internal gear-ratio formulas.
**Migration**: Replaced by `Expected calibration distance readout` below.

## ADDED Requirements

### Requirement: One-meter speed calibration run
Starting 1-meter speed calibration SHALL require Ready state and calibrated session steering, center the wheels first, drive approximately `1.0 m` straight regardless of motor wiring orientation, brake smoothly to a settled stop, release the motor, and abort cleanly without saving on stall or timeout.

#### Scenario: Speed calibration rejects while driving
- **WHEN** 1-meter speed calibration is started while the vehicle is actively driving
- **THEN** the request is rejected without entering calibration

#### Scenario: Impossible wheel dimensions reject before moving
- **WHEN** configured wheel dimensions cannot produce a valid forward calibration travel distance
- **THEN** speed calibration rejects before starting the drive motor and stays in Ready

#### Scenario: Either motor orientation stops at the one-meter target travel
- **WHEN** steering is calibrated and the drive motor completes the `1.0 m` target wheel travel in either forward or reverse motor orientation
- **THEN** the drive motor actively brakes, waits for coasting to stop, and releases the wheels

#### Scenario: Speed calibration aborts on drive stall or timeout
- **WHEN** the vehicle hits an obstacle during the 1-meter run or fails to reach the target distance within `10 s`
- **THEN** the drive motor brakes and releases, the run fails without changing the saved speed correction, and the vehicle returns to Ready

#### Scenario: Speed calibration aborts on drive stall despite minor wheel chatter
- **WHEN** the vehicle stalls against an obstacle and the wheels chatter back and forth by less than `2°`
- **THEN** speed calibration detects the stall promptly, brakes and releases the drive motor, and rejects without modifying speed calibration

#### Scenario: Speed calibration rejects before steering is calibrated
- **WHEN** 1-meter speed calibration is started in the current session before steering calibration has completed
- **THEN** the request rejects immediately without entering calibration or moving the vehicle

#### Scenario: Speed calibration centers steering before driving
- **WHEN** 1-meter speed calibration begins after steering calibration found a steering center
- **THEN** steering moves to that center and waits to settle before starting the 1-meter straight drive

### Requirement: Exclusive vehicle control during calibration
While a calibration routine is running, the system SHALL reject manual drive speed, steering, and braking commands so calibration retains exclusive control over the vehicle's motors.

#### Scenario: Manual driving commands rejected during calibration
- **WHEN** a speed, steering, or brake command is issued while steering or speed calibration is in progress
- **THEN** the manual command is rejected and does not interrupt the running calibration

### Requirement: Straight-roll steering trim
When hub heading data is available after mechanical-stop homing, steering calibration SHALL center steering and run up to `3` short straight test rolls (up to `40 cm`, reversing back after coasting stops) to refine center within `2°` drift, shrinking space on obstacles (down to `20 cm`) or falling back to mechanical midpoint if heading is unavailable.

#### Scenario: Converges straight tracking across forward roll and return pass
- **WHEN** mechanical homing finds a center midpoint, forward roll 1 drifts clockwise by `12°`, the car reverses cleanly to its starting spot after coasting stops, and roll 2 with trimmed steering drifts only `1.0°`
- **THEN** trimming stops early inside the `2°` straightness deadband, releases the drive motor, moves steering to the refined center, saves calibration, marks steering ready, and reports `2` trim attempts

#### Scenario: Finishes in one roll when initial homing is already straight
- **WHEN** the first `40 cm` forward roll finishes with settled heading drift within `2°`
- **THEN** no return reverse or additional roll runs, the drive motor releases, steering saves the initial midpoint, and calibration reports `1` attempt

#### Scenario: Selects best measured center if yaw drift worsens or fails to converge
- **WHEN** roll 1 drifts `6°` and subsequent trimmed rolls drift worse (`14°` and `10°`)
- **THEN** calibration chooses the straightest measured center (`6°` drift), releases the drive motor, centers steering there, and saves it without applying a worse angle

#### Scenario: Falls back to mechanical midpoint when heading telemetry is absent
- **WHEN** mechanical stop-to-stop homing completes on a hub without heading telemetry
- **THEN** no test drive roll runs, the mechanical midpoint is saved cleanly, and calibration reports homing-fallback mode

#### Scenario: Shrinks roll distance on forward stall when enough clear space remains
- **WHEN** forward roll 1 hits an obstacle and stalls while at least `20 cm` of shrunken roll distance (`75%` of reached travel) remains available
- **THEN** the driver brakes, discards the impact-skewed heading reading, shrinks the roll distance to `75%` of reached travel, reverses back to start, and retries without counting against the `3`-attempt budget

#### Scenario: Aborts without saving when clear space drops below minimum or stall retries exhaust
- **WHEN** a forward obstacle reduces available clear roll space below `20 cm` or exceeds `2` obstacle retries
- **THEN** the drive motor brakes and releases, stored calibration remains unchanged, steering stays unready, the vehicle returns to Ready, and calibration fails with an insufficient-space error

#### Scenario: Stops forward roll early on sharp veer and reverses exact distance
- **WHEN** live heading drifts by `15°` mid-roll before reaching `40 cm`
- **THEN** the forward roll brakes early, waits for coasting to stop, trims steering from the settled drift, and reverses by the exact traveled distance before the next attempt

#### Scenario: Aborts without saving if return-reverse stalls or straight roll times out
- **WHEN** the vehicle stalls during a return-reverse pass or exceeds the `6 s` roll timeout
- **THEN** the drive motor brakes and releases, stored calibration stays unchanged, steering stays unready, the vehicle returns to Ready, and calibration fails

### Requirement: Saving measured speed calibration
After a completed 1-meter speed calibration run, the system SHALL save the updated speed correction factor from a valid positive measured floor distance (matching the run's tire size and active calibration epoch) and return to Ready, rejecting early, invalid, or stale saves.

#### Scenario: Completed speed calibration run saves empirical speed correction
- **WHEN** the 1-meter run completes and the user saves a measured distance of `1.08 m` against a `1.00 m` expected distance
- **THEN** the speed correction factor updates to `1.08`, saves to the active hub profile, and the vehicle returns to Ready

#### Scenario: Early save before run completion is rejected
- **WHEN** the user attempts to save a measured distance while the 1-meter calibration drive is still running
- **THEN** saving is rejected without changing stored speed calibration and the vehicle does not exit calibration early

#### Scenario: Save after tire diameter change is rejected
- **WHEN** the hub's tire diameter changes after a speed calibration run starts or finishes and saving is attempted
- **THEN** the pending calibration run clears, connected calibration returns to Ready, and saving is rejected without applying a stale correction

#### Scenario: Save after calibration reset with unchanged diameter is rejected
- **WHEN** calibration is reset after a speed calibration run starts or finishes (even with tire diameter unchanged) and saving is attempted
- **THEN** the pending speed run clears, calibration returns to Ready, and saving is rejected

#### Scenario: Save after forgetting hub is rejected even if profile is recreated
- **WHEN** a hub is forgotten after a speed run starts or finishes, a new profile is created for the same hub, and saving the old run is attempted
- **THEN** saving the stale run is rejected without overwriting the recreated profile

#### Scenario: Stale speed save after emergency stop or disconnect is rejected
- **WHEN** an emergency stop or Bluetooth disconnect occurs after a speed run completes and saving is attempted afterward
- **THEN** saving is rejected without changing calibration, and Emergency Stop or Disconnected state remains active

### Requirement: Expected calibration distance readout
The system SHALL report the expected floor travel distance in meters for an active or completed speed calibration run using the wheel settings bound to that run, or for the active vehicle profile's current wheel settings when no speed run is pending.

#### Scenario: Completed speed run reports bound expected meters
- **WHEN** a 1-meter speed calibration run completes for the current tire size and gear ratio
- **THEN** the expected distance readout returns the exact baseline distance used when computing speed correction

#### Scenario: Idle session reports expected meters from active profile
- **WHEN** no speed calibration run is pending
- **THEN** the expected distance readout calculates the expected `1.0 m` calibration distance from the active hub profile's wheel and gear settings

## MODIFIED Requirements

### Requirement: Steering auto-homing calibration
When steering calibration starts in Ready, the system SHALL mark steering unready, slowly drive steering left and right until both mechanical stops are found across at least a `20°` span, run straight-roll trim if heading data is available, save the calibrated limits and center if still valid, mark steering ready, and return to Ready.

#### Scenario: Successful steering calibration computes center and persists limits
- **WHEN** mechanical homing finds left and right steering stops without hub heading data
- **THEN** steering moves to the midpoint between stops, saves the limits and center, marks steering ready, returns to Ready, and reports homing-fallback results

#### Scenario: Steering calibration detects stall despite ±1° mechanical stop chatter
- **WHEN** the steering motor reaches a mechanical stop and chatters back and forth by `±1°`
- **THEN** calibration detects the stop promptly without waiting for the `5 s` timeout, reverses to find the opposite stop, and completes normally

#### Scenario: Steering calibration rejects stale completion after profile reset or forget
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration is running
- **THEN** steering calibration stops the motor without saving stale limits or marking steering ready, returns to Ready, and rejects

#### Scenario: Steering calibration rejects while driving
- **WHEN** steering calibration is triggered while the vehicle is actively driving
- **THEN** the request rejects without stopping the vehicle or interrupting drive monitoring

#### Scenario: Steering calibration times out if no stall occurs
- **WHEN** steering fails to reach a mechanical stop within the `5 s` homing timeout
- **THEN** the steering motor stops, calibration fails, and previously stored calibration remains unchanged

#### Scenario: Steering calibration rejects zero-span mechanical jam
- **WHEN** detected left and right steering stops span less than `20°`
- **THEN** calibration fails without overwriting stored limits and restores Ready state (or Emergency Stop if a fault occurred)
