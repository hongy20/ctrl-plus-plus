# Spec Delta

## REMOVED Requirements

### Requirement: Steering auto-homing calibration
**Reason**: Steering limits and center are now session-only rather than persisted in hub profiles, requiring session-scoped requirement and scenario titles.
**Migration**: Replaced by `Session steering auto-homing calibration` below.

### Requirement: Straight-roll steering trim
**Reason**: Straight-roll trim now applies refined steering center for the active session rather than saving to hub profiles.
**Migration**: Replaced by `Session straight-roll steering trim` below.

## ADDED Requirements

### Requirement: Session steering auto-homing calibration
When steering calibration starts in Ready, the system SHALL mark steering unready, slowly drive steering left and right until both mechanical stops are found across at least a `20°` span, run straight-roll trim if heading data is available, apply the calibrated limits and center for the current session if still valid, mark steering ready, and return to Ready.

#### Scenario: Successful steering calibration computes center and applies session limits
- **WHEN** mechanical homing finds left and right steering stops without hub heading data
- **THEN** steering moves to the midpoint between stops, applies the limits and center for the current session, marks steering ready, returns to Ready, and reports homing-fallback results

#### Scenario: Steering calibration detects stall despite ±1° mechanical stop chatter
- **WHEN** the steering motor reaches a mechanical stop and chatters back and forth by `±1°`
- **THEN** calibration detects the stop promptly without waiting for the `5 s` timeout, reverses to find the opposite stop, and completes normally

#### Scenario: Steering calibration rejects stale completion after profile reset or forget
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration is running
- **THEN** steering calibration stops the motor without applying stale limits or marking steering ready, returns to Ready, and rejects

#### Scenario: Steering calibration rejects while driving
- **WHEN** steering calibration is triggered while the vehicle is actively driving
- **THEN** the request rejects without stopping the vehicle or interrupting drive monitoring

#### Scenario: Steering calibration times out if no stall occurs
- **WHEN** steering fails to reach a mechanical stop within the `5 s` homing timeout
- **THEN** the steering motor stops, calibration fails, and steering remains unready without applying invalid limits

#### Scenario: Steering calibration rejects zero-span mechanical jam
- **WHEN** detected left and right steering stops span less than `20°`
- **THEN** calibration fails without applying session limits and restores Ready state (or Emergency Stop if a fault occurred)

### Requirement: Session straight-roll steering trim
When hub heading data is available after mechanical-stop homing, steering calibration SHALL center steering and run up to `3` short straight test rolls (up to `40 cm`, reversing back after coasting stops) to refine center within `2°` drift, shrinking space on obstacles (down to `20 cm`) or falling back to mechanical midpoint if heading is unavailable.

#### Scenario: Converges straight tracking across forward roll and return pass
- **WHEN** mechanical homing finds a center midpoint, forward roll 1 drifts clockwise by `12°`, the car reverses cleanly to its starting spot after coasting stops, and roll 2 with trimmed steering drifts only `1.0°`
- **THEN** trimming stops early inside the `2°` straightness deadband, releases the drive motor, moves steering to the refined center, applies it for the current session, marks steering ready, and reports `2` trim attempts

#### Scenario: Finishes in one roll when initial homing is already straight
- **WHEN** the first `40 cm` forward roll finishes with settled heading drift within `2°`
- **THEN** no return reverse or additional roll runs, the drive motor releases, steering applies the initial midpoint for the current session, and calibration reports `1` attempt

#### Scenario: Selects best measured center if yaw drift worsens or fails to converge
- **WHEN** roll 1 drifts `6°` and subsequent trimmed rolls drift worse (`14°` and `10°`)
- **THEN** calibration chooses the straightest measured center (`6°` drift), releases the drive motor, centers steering there, and applies it for the current session without applying a worse angle

#### Scenario: Falls back to mechanical midpoint when heading telemetry is absent
- **WHEN** mechanical stop-to-stop homing completes on a hub without heading telemetry
- **THEN** no test drive roll runs, the mechanical midpoint is applied cleanly for the current session, and calibration reports homing-fallback mode

#### Scenario: Shrinks roll distance on forward stall when enough clear space remains
- **WHEN** forward roll 1 hits an obstacle and stalls while at least `20 cm` of shrunken roll distance (`75%` of reached travel) remains available
- **THEN** the driver brakes, discards the impact-skewed heading reading, shrinks the roll distance to `75%` of reached travel, reverses back to start, and retries without counting against the `3`-attempt budget

#### Scenario: Aborts without applying limits when clear space drops below minimum or stall retries exhaust
- **WHEN** a forward obstacle reduces available clear roll space below `20 cm` or exceeds `2` obstacle retries
- **THEN** the drive motor brakes and releases, no session steering limits are applied, steering stays unready, the vehicle returns to Ready, and calibration fails with an insufficient-space error

#### Scenario: Stops forward roll early on sharp veer and reverses exact distance
- **WHEN** live heading drifts by `15°` mid-roll before reaching `40 cm`
- **THEN** the forward roll brakes early, waits for coasting to stop, trims steering from the settled drift, and reverses by the exact traveled distance before the next attempt

#### Scenario: Aborts without applying limits if return-reverse stalls or straight roll times out
- **WHEN** the vehicle stalls during a return-reverse pass or exceeds the `6 s` roll timeout
- **THEN** the drive motor brakes and releases, no session steering limits are applied, steering stays unready, the vehicle returns to Ready, and calibration fails
