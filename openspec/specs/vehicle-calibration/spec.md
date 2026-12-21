# vehicle-calibration Specification

## Purpose

Defines mechanical steering homing, straight-roll center trim, two-step 1-meter speed calibration, stale-run protection, and exclusive motor control during calibration.

## Requirements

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

### Requirement: Exclusive vehicle control during calibration
While a calibration routine runs, the system SHALL reject manual drive speed, steering, and braking commands. Calibration SHALL keep exclusive control over the vehicle's motors.

#### Scenario: Manual driving commands rejected during calibration
- **WHEN** the user sends a speed, steering, or brake command while steering or distance calibration runs.
- **THEN** the system rejects the manual command without interrupting the running calibration.

### Requirement: Pre-drive straight-tracking trim during distance calibration
With heading data arriving within `500 ms`, the system SHALL run up to `5` short forward-and-reverse passes (`40 cm` max, `15°` veer cutoff, `20 cm` obstacle shrink floor, `2` retries), reversing exact travel each pass. Within `2°` drift, it SHALL update session center and start the `1.0 m` drive; else it SHALL trim within half-span and abort on failure. Without startup heading, it SHALL warn and use homed center.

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
- **THEN** no back-and-forth trim passes run, the system raises a trim-skipped fallback warning while keeping the homed steering center, and the `1.0 m` drive starts directly.

#### Scenario: Aborts trim cleanly on profile reset, tire diameter change, or emergency stop
- **WHEN** calibration resets, tire diameter changes, hub forgetting occurs, or emergency stop triggers during pre-drive straight-tracking trim.
- **THEN** trimming stops immediately without changing the session home steering center or starting the `1.0 m` drive, and the system enters Ready or Emergency Stop as appropriate.

### Requirement: One-meter distance calibration run
Starting 1-meter calibration SHALL require Ready and calibrated steering. The system SHALL center steering, run pre-drive trim when heading exists, and drive `1.0 m` straight at `1.0` distance correction (using heading hold when enabled and fresh). On completion, it SHALL brake, release drive, reset distance correction to `1.0`, recenter steering, and return to Ready immediately. On failure, it SHALL preserve saved correction and return to Ready.

#### Scenario: Distance calibration rejects while driving
- **WHEN** the user starts 1-meter distance calibration while the vehicle drives.
- **THEN** the system rejects the request without entering calibration.

#### Scenario: Impossible wheel dimensions reject before moving
- **WHEN** configured wheel dimensions cannot produce a valid forward calibration travel distance.
- **THEN** the system rejects distance calibration before starting the drive motor and stays in Ready.

#### Scenario: Either motor orientation stops at the one-meter target travel
- **WHEN** steering is calibrated, pre-drive straightness succeeds or falls back without heading data, and the drive motor completes the `1.0 m` target travel in either forward or reverse motor orientation while a prior non-default distance correction is saved.
- **THEN** the drive motor actively brakes, waits for coasting to stop, and releases the wheels. Saved distance correction resets to `1.0`, steering recenters, and the vehicle returns to Ready immediately without waiting for a save.

#### Scenario: Distance calibration aborts on drive stall or timeout
- **WHEN** the vehicle hits an obstacle during the 1-meter run or misses the target distance within `10 s`.
- **THEN** the drive motor brakes and releases, the run fails without changing saved distance correction, and the vehicle returns to Ready.

#### Scenario: Distance calibration aborts on drive stall despite minor wheel chatter
- **WHEN** the vehicle stalls against an obstacle and the wheels chatter back and forth by less than `2°`.
- **THEN** distance calibration detects the stall, brakes and releases the drive motor, and rejects without changing saved distance correction.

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

### Requirement: Anytime browser-only distance correction saving
Saving measured distance SHALL be an optional, browser-only update that sends no hub commands and needs no prior 1-meter run. When connected with an active profile outside Calibrating, the system SHALL save distance correction from a positive finite measured distance and active expected distance without changing state. It SHALL reject invalid values, Calibrating, disconnected, or missing profiles.

#### Scenario: Saving measured distance works in Ready without running the 1-meter drive
- **WHEN** the hub is connected in Ready with an expected distance of `1.00 m` and the user saves a measured distance of `1.08 m` before running steering or 1-meter calibration.
- **THEN** distance correction updates to `1.08` in the active hub profile, no hub commands send, and the vehicle stays in Ready.

#### Scenario: Saving measured distance works in Driving and Emergency Stop
- **WHEN** the hub is connected in Driving or Emergency Stop and the user saves a positive measured distance.
- **THEN** distance correction updates in the active hub profile, no hub commands send, and the current operating state stays unchanged.

#### Scenario: Saving measured distance rejects while calibrating
- **WHEN** the user tries to save a measured distance while steering calibration or the 1-meter distance calibration run is active.
- **THEN** the system rejects saving without changing stored calibration, and calibration continues uninterrupted.

#### Scenario: Saving invalid or non-positive measured distance is rejected
- **WHEN** the user tries to save zero, negative, or non-finite measured distance.
- **THEN** the system rejects saving without changing stored calibration.

#### Scenario: Saving measured distance after forgetting hub or disconnecting is rejected
- **WHEN** the hub disconnects or its profile is deleted and saving is attempted.
- **THEN** the system rejects saving without writing a profile.

### Requirement: Active-profile expected calibration floor distance readout
The system SHALL always calculate the expected `1.0 m` calibration floor travel distance in meters from the active profile's current wheel and gear settings.

#### Scenario: Expected distance uses active profile wheel and gear settings
- **WHEN** user interfaces read the expected calibration floor distance.
- **THEN** the readout returns the expected `1.0 m` floor travel distance computed from the active profile's current tire diameter and gear ratio (or the default preset when disconnected).
