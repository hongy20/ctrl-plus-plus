# Spec Delta

## REMOVED Requirements

### Requirement: One-meter speed calibration run
**Reason**: Replaced by `One-meter distance calibration run` and `Pre-drive straight-tracking trim during distance calibration`, because the 1-meter routine calibrates floor distance rather than speed and confirms straight wheel centering before the 1-meter drive.
**Migration**: Run pre-drive back-and-forth orientation trim before starting the `1.0 m` drive under `One-meter distance calibration run`.

### Requirement: Calibration steering positioning uses driving hold power
**Reason**: Updated requirement wording and scenario titles from speed calibration to distance calibration, adding pre-drive straight-tracking trim steering centering.
**Migration**: Replaced by the updated `Calibration steering positioning uses driving hold power` requirement below.

### Requirement: Saving measured speed calibration
**Reason**: Renamed to `Saving measured distance calibration` and updated terminology from speed calibration / speed correction to distance calibration / distance correction.
**Migration**: Replaced by `Saving measured distance calibration` below.

### Requirement: Expected calibration distance readout
**Reason**: Updated requirement wording and scenario titles from speed calibration / speed correction to distance calibration / distance correction.
**Migration**: Replaced by the updated `Expected calibration distance readout` requirement below.

## ADDED Requirements

### Requirement: Pre-drive straight-tracking trim during distance calibration
With heading data arriving within `500 ms`, the system SHALL run up to `5` short forward-and-reverse passes (`40 cm` max, `15°` veer cutoff, `20 cm` obstacle shrink floor, `2` retries). Each pass SHALL reverse exact travel to start. Within `2°` drift, it SHALL update session center and start the `1.0 m` drive. Else it SHALL trim within half-span and abort on failure. Without startup heading, it SHALL use the homed center.

#### Scenario: Confirms straight tracking on first pass and returns to start before 1-meter drive
- **WHEN** distance calibration centers steering to the homed midpoint, receives fresh heading data, rolls forward up to `40 cm`, and stops with settled heading drift within `2°`.
- **THEN** the vehicle reverses the exact traveled distance back to the start mark, keeps the confirmed home steering center for the session, and starts the `1.0 m` drive from the start mark.

#### Scenario: Converges straight tracking across back-and-forth passes and updates session home center
- **WHEN** forward trim pass 1 drifts clockwise by `12°`, the vehicle reverses back to the start mark, adjusts the candidate home center left, and pass 2 finishes within `2°` drift.
- **THEN** the vehicle reverses back to the start mark, updates the session home steering center to the refined position, and starts the `1.0 m` drive from the start mark.

#### Scenario: Aborts without starting 1-meter drive if straight tracking fails to converge
- **WHEN** `5` back-and-forth trim passes complete or adjustments hit the trim limit while settled heading drift still exceeds `2°`.
- **THEN** the drive motor brakes and releases, the session home steering center stays unchanged, the `1.0 m` drive does not start, the vehicle returns to Ready, and distance calibration fails.

#### Scenario: Shrinks trim roll distance on forward obstacle when enough clear space remains
- **WHEN** a forward trim pass hits an obstacle and stalls while at least `20 cm` (`75%` of reached travel) remains available.
- **THEN** the system brakes, discards the skewed heading reading, shrinks the trim distance to `75%` of reached travel, reverses back to the start mark, and retries outside the `5`-attempt budget.

#### Scenario: Aborts when forward obstacle leaves insufficient clear space or exhausts retries
- **WHEN** a forward obstacle cuts available trim space below `20 cm` or exceeds `2` obstacle retries.
- **THEN** the drive motor brakes and releases, the session home steering center stays unchanged, the `1.0 m` drive does not start, the vehicle returns to Ready, and distance calibration fails with an insufficient-space error.

#### Scenario: Stops trim pass early on sharp veer and reverses exact distance
- **WHEN** live heading drifts by `15°` during a forward trim pass before reaching `40 cm`.
- **THEN** the forward trim pass brakes early, waits for coasting to stop, adjusts the candidate home center from settled drift, and reverses the exact traveled distance back to the start mark before the next pass.

#### Scenario: Aborts if return reverse stalls, roll times out, or orientation data stalls mid-trim
- **WHEN** the vehicle stalls during a return reverse pass, a trim pass exceeds `6 s`, or orientation updates stop arriving (`> 300 ms`) during trimming.
- **THEN** the drive motor brakes and releases, the session home steering center stays unchanged, the `1.0 m` drive does not start, the vehicle returns to Ready, and distance calibration fails.

#### Scenario: Falls back to homed center when hub provides no orientation data
- **WHEN** distance calibration centers steering and no hub orientation data arrives within `500 ms`.
- **THEN** no back-and-forth trim passes run, the vehicle keeps the homed steering center, and the `1.0 m` drive starts directly.

#### Scenario: Aborts trim cleanly on profile reset, tire diameter change, or emergency stop
- **WHEN** calibration resets, tire diameter changes, hub forgetting occurs, or emergency stop triggers during pre-drive straight-tracking trim.
- **THEN** trimming stops immediately without changing the session home steering center or starting the `1.0 m` drive, and the system enters Ready or Emergency Stop as appropriate.

### Requirement: One-meter distance calibration run
Starting 1-meter distance calibration SHALL require Ready state and calibrated session steering. The system SHALL center steering, confirm straight tracking via pre-drive back-and-forth orientation trim when heading data is available, and drive about `1.0 m` straight regardless of motor wiring direction, using heading hold when enabled and fresh heading exists. It SHALL brake smoothly to a stop, release the motor, and abort without saving on stall or timeout.

#### Scenario: Distance calibration rejects while driving
- **WHEN** the user starts 1-meter distance calibration while the vehicle drives.
- **THEN** the system rejects the request without entering calibration.

#### Scenario: Impossible wheel dimensions reject before moving
- **WHEN** configured wheel dimensions cannot produce a valid forward calibration travel distance.
- **THEN** the system rejects distance calibration before starting the drive motor and stays in Ready.

#### Scenario: Either motor orientation stops at the one-meter target travel
- **WHEN** steering is calibrated, pre-drive straightness succeeds or falls back without heading data, and the drive motor completes the `1.0 m` target travel in either forward or reverse motor orientation.
- **THEN** the drive motor actively brakes, waits for coasting to stop, and releases the wheels.

#### Scenario: Distance calibration aborts on drive stall or timeout
- **WHEN** the vehicle hits an obstacle during the 1-meter run or misses the target distance within `10 s`.
- **THEN** the drive motor brakes and releases, the run fails without changing saved distance correction, and the vehicle returns to Ready.

#### Scenario: Distance calibration aborts on drive stall despite minor wheel chatter
- **WHEN** the vehicle stalls against an obstacle and the wheels chatter back and forth by less than `2°`.
- **THEN** distance calibration detects the stall, brakes and releases the drive motor, and rejects without changing distance calibration.

#### Scenario: Distance calibration rejects before steering is calibrated
- **WHEN** the user starts 1-meter distance calibration in the current session before steering calibration finishes.
- **THEN** the system rejects the request immediately without entering calibration or moving the vehicle.

#### Scenario: Distance calibration centers steering before driving
- **WHEN** 1-meter distance calibration begins after steering calibration finds a center.
- **THEN** steering moves to that center and waits to settle before starting pre-drive trim or the 1-meter drive.

#### Scenario: Distance calibration uses heading hold when enabled and fresh heading exists
- **WHEN** the 1-meter drive begins after pre-drive straight-tracking confirmation with heading hold enabled and fresh hub heading updates.
- **THEN** heading hold locks the starting heading immediately and trims steering within its limits to keep the 1-meter run straight, returning steering to the confirmed center once stopped.

#### Scenario: Distance calibration holds confirmed center directly when heading hold is unavailable or disabled
- **WHEN** the 1-meter drive runs with heading hold disabled or without fresh hub heading data.
- **THEN** the system sends no heading-hold steering adjustments and holds the confirmed center directly across the 1-meter drive.

### Requirement: Calibration steering moves use driving hold power
After gentle pushes find left and right stops during rolling steering homing, every calibration centering move SHALL use normal driving hold stiffness. This applies to midpoint centering during the second return pass, pre-drive straight-tracking trim moves, and 1-meter distance centering so floor friction holds center consistently.

#### Scenario: Rolling homing centers to midpoint with driving hold power
- **WHEN** rolling homing finds valid left and right stops and centers steering during the second return pass.
- **THEN** steering moves to the midpoint using the same hold stiffness used during normal driving.

#### Scenario: Homing stop-seeking pushes stay gentle
- **WHEN** rolling steering calibration sweeps toward the left and right mechanical stops while rolling forward.
- **THEN** the stop-seeking pushes continue using gentle calibration power.

#### Scenario: Distance calibration centers with driving hold power
- **WHEN** 1-meter distance calibration centers steering before straight-tracking trim and between trim passes.
- **THEN** steering moves using normal driving hold stiffness.

### Requirement: Saving measured distance calibration
After a completed 1-meter distance calibration run, the system SHALL save distance correction from a positive distance matching the run's tire size and epoch. It SHALL then return to Ready and SHALL reject early, invalid, or stale saves.

#### Scenario: Completed distance calibration run saves empirical distance correction
- **WHEN** the 1-meter run completes and the user saves a measured distance of `1.08 m` against a `1.00 m` expected distance.
- **THEN** distance correction updates to `1.08`, the system saves it to the active hub profile, and the vehicle returns to Ready.

#### Scenario: Early save before run completion is rejected
- **WHEN** the user tries to save a measured distance while the 1-meter calibration trim or drive still runs.
- **THEN** the system rejects saving without changing stored calibration, and the vehicle stays in calibration.

#### Scenario: Save after tire diameter change is rejected
- **WHEN** the hub's tire diameter changes after a distance calibration run starts or finishes and saving is attempted.
- **THEN** the pending run clears, calibration returns to Ready, and the system rejects saving without applying a stale correction.

#### Scenario: Save after calibration reset with unchanged diameter is rejected
- **WHEN** calibration resets after a distance run starts or finishes, even with diameter unchanged, and saving is attempted.
- **THEN** the pending distance run clears, calibration returns to Ready, and the system rejects saving.

#### Scenario: Save after forgetting hub is rejected even if profile is recreated
- **WHEN** the user forgets a hub after a distance run starts or finishes and creates a new profile. The user then tries to save the old run.
- **THEN** the system rejects saving the stale run without overwriting the recreated profile.

#### Scenario: Stale distance save after emergency stop or disconnect is rejected
- **WHEN** emergency stop or Bluetooth disconnect occurs after a distance run completes and saving is attempted afterward.
- **THEN** the system rejects saving without changing calibration. Emergency Stop or Disconnected state stays active.

### Requirement: Expected calibration floor distance readout
The system SHALL report the expected floor travel distance in meters for a pending distance run using that run's bound wheel settings. When no distance run is pending, it SHALL calculate that distance from the active profile's current wheel settings.

#### Scenario: Completed distance run reports bound expected meters
- **WHEN** a 1-meter distance calibration run completes for the current tire size and gear ratio.
- **THEN** the expected distance readout returns the exact baseline distance used to compute distance correction.

#### Scenario: Idle session reports expected meters from active profile
- **WHEN** no distance calibration run is pending.
- **THEN** the expected distance readout calculates the expected `1.0 m` calibration distance from the active profile's wheel and gear settings.

## MODIFIED Requirements

### Requirement: Exclusive vehicle control during calibration
While a calibration routine runs, the system SHALL reject manual drive speed, steering, and braking commands. Calibration SHALL keep exclusive control over the vehicle's motors.

#### Scenario: Manual driving commands rejected during calibration
- **WHEN** the user sends a speed, steering, or brake command while steering or distance calibration runs.
- **THEN** the system rejects the manual command without interrupting the running calibration.
