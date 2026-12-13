# Spec Delta

## Purpose

Executes an autonomous `180°` U-turn in open or tight spaces using calibrated steering, wheel travel distance, live heading feedback, wall-contact reversals, trapped-corridor protection, and instant manual or safety override.

## ADDED Requirements

### Requirement: Closed-loop multi-point U-turn execution
When started in Ready with calibrated steering, live heading telemetry, and no active maneuver, the system SHALL execute alternating full-lock forward and opposite-lock reverse legs until turning at least `172°`, stopping and centering steering cleanly; it SHALL switch legs on `0.6 m` travel, `6 s` timeout, or wall stall (`350 ms` grace, `250 ms` window), and abort after `2` consecutive low-progress stalls or `7` legs.

#### Scenario: U-turn rejects without Ready state, calibrated steering, or live heading
- **WHEN** a U-turn is requested while disconnected, driving, calibrating, in Emergency Stop, with uncalibrated steering, or with heading telemetry unavailable
- **THEN** the request rejects before moving any motor and leaves vehicle state unchanged

#### Scenario: Open-space U-turn completes in a single forward arc
- **WHEN** a left U-turn starts in open space and heading turns counter-clockwise across `172°` during the first forward full-left leg
- **THEN** the drive motor brakes to a stop, steering centers, vehicle state returns to Ready, and the maneuver reports completed in `1` leg

#### Scenario: Narrow-space U-turn reverses on wall stall to finish K-turn
- **WHEN** forward full-left leg 1 stalls against a wall after turning `95°`, causing the vehicle to brake, steer opposite lock, and reverse until total turn reaches `172°`
- **THEN** cumulative turn advances smoothly across both legs, the vehicle finishes stopped and centered in Ready, and the maneuver reports completed in `2` legs

#### Scenario: Trapped corridor aborts safely after two consecutive low-progress stalls
- **WHEN** two consecutive legs end in stalls with less than `5°` turn progress and less than `0.05 m` travel
- **THEN** the maneuver stops without attempting more legs, centers steering, returns to Ready, and reports a trapped abort

#### Scenario: Exceeding maximum legs stops cleanly in Ready
- **WHEN** `7` legs complete without total turn reaching `172°`
- **THEN** the drive motor brakes, steering centers, vehicle state returns to Ready, and the maneuver reports reaching the leg limit

### Requirement: Instant human and safety override for active maneuvers
Manual speed, steering, or braking commands, emergency stop, disconnect, low-battery cutoff, telemetry watchdog timeout, and calibration resets SHALL immediately cancel an active U-turn without sending stale maneuver commands, allowing immediate manual takeover or preserving fault state while reporting the maneuver as aborted.

#### Scenario: Manual teleop preempts an active U-turn immediately
- **WHEN** a manual speed, steering, or brake command is issued mid-U-turn
- **THEN** pending maneuver steps and timers cancel immediately, no stale maneuver motor command sends afterward, manual control takes over normally, and the interrupted U-turn reports aborted

#### Scenario: Safety or disconnect event aborts active U-turn and preserves fault state
- **WHEN** emergency stop, Bluetooth disconnect, low-battery cutoff, or telemetry watchdog timeout occurs during an active U-turn
- **THEN** the maneuver aborts immediately without post-fault commands, Emergency Stop or Disconnected state stays active, and the interrupted U-turn reports aborted

### Requirement: Session and bench U-turn integration
The session SHALL expose U-turn execution, active-maneuver state, and U-turn control availability (enabled when Ready with calibrated steering, live heading, healthy battery, and no active maneuver), record runs in diagnostic logs when active, and provide U-Turn Left and U-Turn Right triggers with outcome feedback in the bench workspace.

#### Scenario: Capabilities and bench UI reflect U-turn readiness and execution
- **WHEN** the hub is in Ready with calibrated steering, live heading, healthy battery, and no active maneuver
- **THEN** U-turn availability is enabled, triggering U-Turn Left or U-Turn Right in the bench workspace starts the maneuver (recording a diagnostic entry when enabled), active-maneuver status reads true while turning and false afterward, and the workspace displays the outcome summary
