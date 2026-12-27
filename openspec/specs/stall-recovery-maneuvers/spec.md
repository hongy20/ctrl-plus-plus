# stall-recovery-maneuvers Specification

## Purpose

Executes closed-loop recovery maneuvers after forward or reverse drive stalls using calibrated steering, wheel travel distance, live heading feedback, and instant manual or safety override.

## Requirements

### Requirement: Closed-loop forward-stall reverse-and-turn escape
In Ready with calibrated steering, healthy battery, live heading, and no active maneuver, the system SHALL execute a forward-stall escape (`left 90°`, `right 90°`, or `180°`). It SHALL center and reverse up to `0.25 m` (`6 s` timeout or stall), brake, then alternate full-lock legs toward `84°` (`90°`) or `172°` (`180°`). It SHALL switch on `0.6 m`, `6 s`, or stall, abort after `2` low-progress stalls or `7` legs, and finish centered in Ready.

#### Scenario: Forward-stall escape rejects without preconditions
- **WHEN** the user requests a forward-stall escape while disconnected, driving, calibrating, or in Emergency Stop, or with uncalibrated steering, low-battery cutoff, unavailable live heading, or an active maneuver.
- **THEN** the system rejects the request before moving any motor and leaves vehicle state unchanged.

#### Scenario: Open-space reverse clearance and single forward turn leg complete 90° or 180°
- **WHEN** a forward-stall escape (`left 90°`, `right 90°`, or `180°`) starts in open space.
- **THEN** the vehicle centers steering, reverses straight up to `0.25 m`, brakes to a stop, and turns in the requested direction until reaching `84°` (for `90°`) or `172°` (for `180°`). The vehicle finishes stopped and centered in Ready and reports completed.

#### Scenario: Reverse clearance ends early on a wall stall and transitions to the turn leg
- **WHEN** the vehicle hits a wall behind it before reversing `0.25 m` during the initial clearance leg.
- **THEN** the vehicle brakes to a stop, switches immediately to the forward full-lock turn leg without aborting on the first stall, and continues toward the target angle.

#### Scenario: Wall stall during a 90° turn switches legs to finish the turn
- **WHEN** the forward full-lock turn leg stalls against an obstacle after turning `50°` during a `90°` escape.
- **THEN** the vehicle brakes, steers opposite lock, and reverses until cumulative turn reaches `84°`, then finishes stopped and centered in Ready and reports completed.

#### Scenario: Trapped corridor aborts safely after two consecutive low-progress stalls
- **WHEN** two consecutive maneuver legs end in stalls with under `5°` turn progress and under `0.05 m` travel.
- **THEN** the maneuver stops without more legs, centers steering, returns to Ready, and reports a trapped abort.

#### Scenario: Reaching the maximum leg limit stops cleanly in Ready
- **WHEN** `7` total turn legs complete before reaching the target turn angle.
- **THEN** the drive motor brakes, steering centers, vehicle state returns to Ready, and the maneuver reports reaching the leg limit.

### Requirement: Closed-loop reverse-stall forward 90-degree pull-out
In Ready with calibrated steering, healthy battery, live heading, and no active maneuver, the system SHALL execute a reverse-stall pull-out toward `left 90°` or `right 90°`. It SHALL start directly with a forward full-lock leg toward `84°` cumulative turn, switching legs on `0.6 m` travel, `6 s` timeout, or wall stall. It SHALL abort after `2` consecutive low-progress stalls (under `5°` turn and under `0.05 m` travel) or after `7` legs, and SHALL finish braked and centered in Ready.

#### Scenario: Reverse-stall pull-out rejects without preconditions
- **WHEN** the user requests a reverse-stall pull-out while disconnected, driving, calibrating, or in Emergency Stop, or with uncalibrated steering, low-battery cutoff, unavailable live heading, or an active maneuver.
- **THEN** the system rejects the request before moving any motor and leaves vehicle state unchanged.

#### Scenario: Open-space forward arc completes 90° pull-out and centers in Ready
- **WHEN** a reverse-stall pull-out (`left 90°` or `right 90°`) starts in open space and heading turns `84°` during the first forward full-lock leg.
- **THEN** the drive motor brakes to a stop, steering centers, vehicle state returns to Ready, and the maneuver reports completed in `1` leg.

#### Scenario: Wall stall during reverse-stall pull-out reverses opposite lock to finish
- **WHEN** the forward full-lock leg stalls against a wall after turning `45°` during a `90°` pull-out.
- **THEN** the vehicle brakes, steers opposite lock, and reverses until cumulative turn reaches `84°`, then finishes stopped and centered in Ready and reports completed.

#### Scenario: Trapped corridor or maximum leg limit stops reverse-stall pull-out safely in Ready
- **WHEN** two consecutive legs end in low-progress stalls (under `5°` turn and under `0.05 m` travel) or `7` legs complete before reaching `84°`.
- **THEN** the drive motor brakes, steering centers, vehicle state returns to Ready, and the maneuver reports a trapped abort or leg-limit stop.

### Requirement: Instant override and session availability for recovery maneuvers
Manual speed, steering, or braking commands, emergency stop, low-battery cutoff, telemetry watchdog timeout, or disconnect SHALL cancel an active recovery maneuver immediately without stale motor commands and report aborted. The session SHALL expose recovery-maneuver execution, active-maneuver status, and availability in Ready with calibrated steering, healthy battery, and no active maneuver, and SHALL log runs when diagnostic recording is active.

#### Scenario: Manual command preempts an active recovery maneuver immediately
- **WHEN** the user sends a manual speed, steering, or brake command during an active recovery maneuver.
- **THEN** pending maneuver steps and timers cancel immediately without stale motor commands. Manual control takes over, and the maneuver reports aborted.

#### Scenario: Safety event or disconnect aborts an active recovery maneuver and preserves fault state
- **WHEN** emergency stop, low-battery cutoff, telemetry watchdog timeout, or Bluetooth disconnect occurs during a recovery maneuver.
- **THEN** the maneuver aborts immediately without later motor commands. Emergency Stop or Disconnected state remains active, and the maneuver reports aborted.

#### Scenario: Session availability and diagnostic logging reflect recovery maneuver readiness and outcome
- **WHEN** the hub is connected in Ready with calibrated steering, healthy battery, and no active maneuver, and diagnostic recording is active.
- **THEN** recovery-maneuver availability reports enabled. Starting a recovery maneuver records a diagnostic entry, reports active-maneuver status as true while running, and returns it to false once finished.
