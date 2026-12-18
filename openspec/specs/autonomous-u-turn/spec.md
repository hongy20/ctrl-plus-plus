# autonomous-u-turn Specification

## Purpose

Executes an autonomous `180°` U-turn in open or tight spaces using calibrated steering, wheel travel distance, live heading feedback, wall reversals, and instant safety override.

## Requirements

### Requirement: Closed-loop multi-point U-turn execution
In Ready with calibrated steering, live heading, and no active maneuver, the system SHALL alternate full-lock forward and reverse legs until turning `172°`, then center. It SHALL switch legs on `0.6 m` travel, `6 s` timeout, or wall stall (`350 ms` grace, `250 ms` window). It SHALL abort after `2` low-progress stalls or `7` legs.

#### Scenario: U-turn rejects without Ready state, calibrated steering, or live heading
- **WHEN** the user requests a U-turn while disconnected, driving, calibrating, or in Emergency Stop, or with uncalibrated steering or unavailable heading.
- **THEN** the system rejects the request before moving any motor and leaves vehicle state unchanged.

#### Scenario: Open-space U-turn completes in a single forward arc
- **WHEN** a left U-turn starts in open space and heading turns counter-clockwise across `172°` during the first forward full-left leg.
- **THEN** the drive motor brakes to a stop, steering centers, and vehicle state returns to Ready. The maneuver reports completed in `1` leg.

#### Scenario: Narrow-space U-turn reverses on wall stall to finish K-turn
- **WHEN** forward full-left leg 1 stalls against a wall after turning `95°`, and the vehicle brakes, steers opposite lock, and reverses until total turn reaches `172°`.
- **THEN** total turn advances smoothly across both legs, the vehicle finishes stopped and centered in Ready, and the maneuver reports completed in `2` legs.

#### Scenario: Trapped corridor aborts safely after two consecutive low-progress stalls
- **WHEN** two consecutive legs end in stalls with under `5°` turn progress and under `0.05 m` travel.
- **THEN** the maneuver stops without more legs, centers steering, returns to Ready, and reports a trapped abort.

#### Scenario: Exceeding maximum legs stops cleanly in Ready
- **WHEN** `7` legs complete before total turn reaches `172°`.
- **THEN** the drive motor brakes, steering centers, and vehicle state returns to Ready. The maneuver reports reaching the leg limit.

### Requirement: Instant human and safety override for active maneuvers
Manual speed, steering, or braking commands, safety stops, disconnect, watchdog timeout, and resets SHALL cancel an active U-turn immediately without stale commands. They SHALL allow manual control or keep fault state while reporting the maneuver aborted.

#### Scenario: Manual teleop preempts an active U-turn immediately
- **WHEN** the user sends a manual speed, steering, or brake command during a U-turn.
- **THEN** pending maneuver steps and timers cancel immediately without stale motor commands. Manual control takes over, and the maneuver reports aborted.

#### Scenario: Safety or disconnect event aborts active U-turn and preserves fault state
- **WHEN** emergency stop, Bluetooth disconnect, low-battery cutoff, or telemetry watchdog timeout occurs during a U-turn.
- **THEN** the maneuver aborts immediately without later commands. Emergency Stop or Disconnected state stays active, and the maneuver reports aborted.

### Requirement: Session and bench U-turn integration
The session SHALL provide U-turn execution, active-maneuver status, and U-turn availability (enabled in Ready with calibrated steering, live heading, healthy battery, and no active maneuver). It SHALL record runs in diagnostic logs when active, and SHALL provide U-Turn Left and U-Turn Right controls with outcomes in the bench workspace.

#### Scenario: Capabilities and bench UI reflect U-turn readiness and execution
- **WHEN** the hub is in Ready with calibrated steering, live heading, healthy battery, and no active maneuver.
- **THEN** U-turn availability is enabled, and triggering U-Turn Left or U-Turn Right starts the maneuver with a diagnostic entry when enabled. Active-maneuver status reads true while turning and false afterward, and the workspace shows the outcome summary.
