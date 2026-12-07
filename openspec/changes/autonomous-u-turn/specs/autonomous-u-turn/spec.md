# Spec Delta

## Purpose

Defines a closed-loop multi-point 180° autonomous U-turn maneuver inside `DRIVING` using calibrated steering, calibrated encoder travel, short-grace drive stall leg reversals, trapped-corridor abort protection, continuous Hub IMU yaw heading, and instant human/safety preemption.

## ADDED Requirements

### Requirement: Autonomous U-turn tuning constants
`src/core/constants.ts` SHALL export `UTURN_TARGET_YAW_DEG = 180`, `UTURN_YAW_TOLERANCE_DEG = 8`, `UTURN_SPEED_MPS = 0.25`, `UTURN_MAX_LEG_METERS = 0.6`, `UTURN_MAX_LEGS = 7`, `UTURN_LEG_TIMEOUT_MS = 6000`, `UTURN_STEER_SETTLE_MS = 250`, `UTURN_STALL_GRACE_MS = 350`, `UTURN_STALL_WINDOW_MS = 250`, `UTURN_TRAPPED_MIN_YAW_DEG = 5`, and `UTURN_TRAPPED_MIN_METERS = 0.05`.

#### Scenario: Autonomous U-turn constants match canonical values
- **WHEN** consumer modules or unit tests import U-turn constants
- **THEN** every constant matches its canonical name and specified numeric value

### Requirement: Closed-loop multi-point U-turn execution
`VehicleDriver.runUTurn(direction = 'left')` SHALL require connected `READY`, `isSteeringReady()`, live IMU heading, and idle maneuver state; alternate full-lock forward and opposite-lock reverse legs in `DRIVING` (`useProfile = 0`) ending on yaw `>= 172°`, stall (`350 ms` grace + `250 ms` signed/`< 2°` chatter), `0.6 m`, or `6000 ms`; and brake/center to `READY` (aborting on 2 low-progress stalls or 7 legs).

#### Scenario: U-turn rejects without READY state, calibrated steering, or live IMU heading
- **WHEN** `runUTurn()` is called while disconnected, `DRIVING`, `CALIBRATING`, `EMERGENCY_STOP`, with `isSteeringReady() === false`, or with `getHeadingDeg() === null`
- **THEN** the call rejects before sending any motor command and leaves driver state unchanged

#### Scenario: Open-space U-turn completes in a single forward arc
- **WHEN** `runUTurn('left')` starts in open space and IMU heading turns counter-clockwise across `172°` within the first forward full-left leg
- **THEN** the driver brakes drive (`StartPower(drivePort, 127)`), centers steering (`setSteering(0)` / `centerPos`), transitions to `READY`, and resolves `{ completed: true, reason: 'target_reached', legsUsed: 1, ... }`

#### Scenario: Narrow-space U-turn reverses on wall stall to finish K-turn
- **WHEN** leg 1 (`left`, forward) stalls against a wall after `95°` of yaw (`< 172°`), causing `runUTurn('left')` to brake, steer opposite lock (`right`), reverse leg 2 until cumulative signed yaw reaches `172°`, and stop
- **THEN** cumulative signed yaw advances monotonically across both legs, the driver ends stopped and centered in `READY`, and `runUTurn('left')` resolves `{ completed: true, reason: 'target_reached', legsUsed: 2, ... }`

#### Scenario: Trapped corridor aborts safely after two consecutive low-progress stalls
- **WHEN** two consecutive U-turn legs both terminate via stall with `< UTURN_TRAPPED_MIN_YAW_DEG` (`5°`) yaw gain and `< UTURN_TRAPPED_MIN_METERS` (`0.05 m`) travel
- **THEN** the maneuver stops without running further legs, centers steering, returns to `READY`, and resolves `{ completed: false, reason: 'trapped', ... }`

#### Scenario: Exceeding maximum legs stops cleanly in READY
- **WHEN** `UTURN_MAX_LEGS` (`7`) legs complete without cumulative signed yaw reaching `172°`
- **THEN** the driver brakes, centers steering, transitions to `READY`, and resolves `{ completed: false, reason: 'max_legs', legsUsed: 7, ... }`

### Requirement: Instant human and safety override for active maneuvers
`setSpeed()`, `setSteering()`, `brake()`, `emergencyStop()`, `disconnect()`, low-battery cutoff, watchdog silence, and hub epoch rotation SHALL abort an active `runUTurn()` synchronously without emitting stale maneuver packets, allowing teleop takeover or safety latch while interrupted `runUTurn()` resolves `{ completed: false, reason: 'aborted', ... }`.

#### Scenario: Manual teleop preempts an active U-turn immediately
- **WHEN** `setSpeed(0.5)`, `setSteering(0)`, or `brake()` is called mid-U-turn
- **THEN** pending U-turn timers and steps abort synchronously via command epoch, no stale maneuver steering/drive packet transmits after preemption, teleop executes normally, and `runUTurn()` resolves `{ completed: false, reason: 'aborted', ... }`

#### Scenario: Safety or disconnect event aborts active U-turn and preserves fault state
- **WHEN** `emergencyStop()`, BLE disconnect, low-battery cutoff, or watchdog timeout occurs during an active U-turn
- **THEN** `UTurnController` aborts immediately without post-fault packets, `EMERGENCY_STOP` or `DISCONNECTED` remains active, and `runUTurn()` resolves `{ completed: false, reason: 'aborted', ... }`

### Requirement: Session and Bench U-turn integration
`session.drive` SHALL expose `runUTurn(direction?)` (logged via `DebugLogger`) and `isManeuverActive()`, `SessionCapabilities` SHALL expose `canRunUTurn`, and `BenchApp` SHALL provide `U-Turn Left` / `U-Turn Right` triggers with result status.

#### Scenario: Capabilities and Bench UI reflect U-turn readiness and execution
- **WHEN** the hub is in `READY` with calibrated steering, live IMU heading, OK battery, and no active maneuver
- **THEN** `caps.canRunUTurn` is `true`, clicking `U-Turn Left` or `U-Turn Right` on `BenchApp` invokes `session.drive.runUTurn(...)` with `DebugLogger` recording `drive.runUTurn`, `isManeuverActive()` is `true` while turning and `false` afterwards, and status renders the `UTurnResult` summary
