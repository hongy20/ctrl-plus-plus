# Design

## Context

- `imu-calibration-flow` provides session-calibrated steering (`isSteeringReady()`, symmetric normalized mapping around calibrated `centerPos`), calibrated distance/speed conversions, and continuous unwrapped `headingDeg` telemetry from the Technic Hub orientation IMU (`0x003B`).
- `drive-stall-detection` introduces encoder-based stall detection during `DRIVING`, but uses a `2000 ms` startup grace matched to `DRIVE_ACC_TIME_MS` and transitions straight into `READY` with `isBlocked() = true`.
- A narrow-space K-turn uses crisp low-speed legs (`useProfile = 0`, no 2-second acceleration ramp), expects occasional wall contact inside tight hallways (`350 ms` grace), and must reverse course smoothly across forward and reverse opposite-lock legs toward a single `180°` target.

See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Execute closed-loop `180°` (`-8°` tolerance => `172°`) U-turns in open space (single arc) or narrow spaces (multi-point K-turn up to `7` legs) using only stock `42124` sensors.
- Detect wall contact quickly (`350 ms` grace, `250 ms` stall window, signed forward-direction progress, `< 2°` chatter deadband) without damaging gearing, and abort cleanly if trapped in an impassable gap.
- Allow instant human teleop (`setSpeed`, `setSteering`, `brake`) and safety (`emergencyStop`, disconnect, low-battery, watchdog) preemption with zero stale maneuver packets.

**Non-Goals:**
- Ultrasonic/distance obstacle avoidance before contact (stock `42124` has no distance sensor; legs detect contact via encoder stall).
- Adding a new `DRIVER_STATES` enum member (preserving `mobile-guards.ts` and `VALID_TRANSITIONS` unchanged).
- Multi-waypoint path planning or open-loop timed dead reckoning.

## Architecture & Leg State Flow

```text
  [READY] (isSteeringReady && live headingDeg !== null)
     │
     ▼  runUTurn(direction)
  [DRIVING]  (UTurnController active; commandEpoch owned; DriveStallMonitor bypassed)
     │
     ├──▶ Leg k (odd = forward + dir lock; even = reverse + opposite lock)
     │      1. GoToAbsolutePosition(steerLock) -> settle 250 ms
     │      2. StartSpeed(drivePort, legSpeedPct, useProfile=0)
     │      3. Loop on IMU/encoder/timer until any exit condition:
     │         - signedYaw >= 172°           ==> Target Reached! Brake -> Center steer -> [READY]
     │         - wall stall (350ms+250ms)    ==> Brake -> check trapped (2 low-progress stalls?)
     │         - |Δangle| >= 0.6 m targetDeg ==> Brake -> next leg (or max_legs=7)
     │         - leg elapsed >= 6000 ms      ==> Brake -> next leg (or max_legs=7)
     │
     └──▶ Any teleop (setSpeed/setSteering/brake), E-STOP, disconnect, watchdog, epoch change:
            Abort synchronously via commandEpoch -> stop maneuver timer/listeners -> resolve { completed: false, reason: 'aborted' }
```

## Decisions

1. **Operate inside `DRIVING` with `commandEpoch` preemption (`src/driver/maneuvers.ts`)**
   - *Decision*: `runUTurn()` transitions `READY -> DRIVING`, arms the drive telemetry watchdog, tracks an active `UTurnController` in `VehicleDriver`, and ties every step/timer/callback to the captured `commandEpoch`. Any `setSpeed()`, `setSteering()`, `brake()`, `emergencyStop()`, unexpected disconnect, or calibration epoch rotation cancels `UTurnController` synchronously BEFORE incrementing `commandEpoch` and executing the caller's command.
   - *Rationale*: Keeps `DRIVER_STATES` (`6` states) untouched so `mobile-guards.ts`, state-machine tests, and telemetry watchdogs work without extra states, while guaranteeing one-tap teleop override.

2. **Monotonic cumulative signed yaw math across alternating forward/reverse legs**
   - *Decision*: Convert `direction` (`'left'` => `yawSign = -1`, `'right'` => `yawSign = +1`, matching clockwise-positive `headingDeg`) at maneuver start (`startHeading = getHeadingDeg()`). Track progress throughout all legs as `signedYawDeg = (currentHeadingDeg - startHeading) * yawSign`.
     - Forward + Left steers `-1.0`, turning counter-clockwise (`headingDeg` decreases, so `signedYawDeg` increases).
     - Reverse + Right steers `+1.0` and drives backward, continuing counter-clockwise nose rotation (`headingDeg` keeps decreasing, so `signedYawDeg` still increases monotonically!).
   - *Rationale*: Using cumulative signed difference from `startHeading` (enabled by unwrapped `headingDeg`) eliminates angle-wrapping bugs and avoids subtracting opposite signs on reverse legs.

3. **Short-grace signed + chatter stall detection inside `UTurnController` + `isBlocked()` bypass**
   - *Decision*: While `UTurnController` is active, bypass `drive-stall-detection`'s generic `DriveStallMonitor` stop (`isBlocked()` stays false during a U-turn) so obstacle contact triggers a clean K-turn leg reversal instead of halting mid-turn. Inside each leg (after `UTURN_STEER_SETTLE_MS`), drive using `useProfile = 0` (`UTURN_SPEED_MPS = 0.25`) and run a leg stall tracker: ignore `< UTURN_STALL_GRACE_MS` (`350 ms`), reset the stall anchor whenever signed encoder progress along leg drive direction `>= 2°` (rejecting `< 2°` motor tooth chatter or downward slope rollback), and declare stall if stalled for `UTURN_STALL_WINDOW_MS` (`250 ms`).
   - *Rationale*: `useProfile = 0` accelerates to `0.25 m/s` rapidly so `350 ms` grace catches walls gently, whereas `2000 ms` grace from teleop would push against a wall for 2 seconds. Using signed progress along the commanded drive direction catches both dead stops and wheel rollback on slopes.

4. **Trapped-corridor guard (`2` consecutive low-progress stalls)**
   - *Decision*: Track per-leg `legYawGainDeg` and `legTravelMeters`. Count consecutive legs ending by `'stall'` with `legYawGainDeg < UTURN_TRAPPED_MIN_YAW_DEG` (`5°`) AND `legTravelMeters < UTURN_TRAPPED_MIN_METERS` (`0.05 m`). If the counter reaches `2`, brake, center steering, return to `READY`, and resolve `{ completed: false, reason: 'trapped', ... }`. Any non-stalled leg or leg exceeding either progress threshold resets the counter to `0`.
   - *Rationale*: Prevents endless forward/reverse hammering if the buggy is boxed in on both ends.

5. **Clean finish & return semantics**
   - *Decision*: On `'target_reached'`, `'trapped'`, or `'max_legs'`, stop watchdog, send electrical brake (`StartPower(drivePort, 127)`), command `GoToAbsolutePosition` back to `centerPos` (`0` normalized), transition to `READY`, and resolve `UTurnResult` (`{ completed, reason, direction, legsUsed, turnedDeg, durationMs }`). On teleop or safety `'aborted'`, resolve `{ completed: false, reason: 'aborted', ... }` cleanly without rejecting a user preemption as an unhandled exception, reserving rejected promises for invalid start preconditions.
   - *Rationale*: Human teleop preemption (`setSpeed` / `brake`) is intentional control handoff, not a crash.

## Constants & Integration Contract

- **Tuning constants (`src/core/constants.ts`):**
  - `UTURN_TARGET_YAW_DEG = 180`
  - `UTURN_YAW_TOLERANCE_DEG = 8`
  - `UTURN_SPEED_MPS = 0.25`
  - `UTURN_MAX_LEG_METERS = 0.6`
  - `UTURN_MAX_LEGS = 7`
  - `UTURN_LEG_TIMEOUT_MS = 6000`
  - `UTURN_STEER_SETTLE_MS = 250`
  - `UTURN_STALL_GRACE_MS = 350`
  - `UTURN_STALL_WINDOW_MS = 250`
  - `UTURN_TRAPPED_MIN_YAW_DEG = 5`
  - `UTURN_TRAPPED_MIN_METERS = 0.05`
- **Session & Bench APIs:**
  - `VehicleDriver.runUTurn(direction = 'left')` returns `Promise<UTurnResult>` (`completed`, `reason: 'target_reached' | 'trapped' | 'max_legs' | 'aborted'`, `direction`, `legsUsed`, `turnedDeg`, `durationMs`).
  - `session.drive` exposes `runUTurn(direction?)` (recorded by `DebugLogger` under `drive.runUTurn`) and `isManeuverActive()`.
  - `SessionCapabilities` exposes `canRunUTurn` (`true` only in `READY` with `isSteeringReady()`, live IMU heading `!== null`, healthy battery, and no active maneuver).
  - `BenchApp` provides `U-Turn Left` and `U-Turn Right` triggers and renders the `UTurnResult` status summary.

## Risks / Trade-offs

- **[Slippery tile / loose gravel may yield lower heading turn per leg]** → Multi-point K-turn accommodates up to `7` legs automatically; leg timeout (`6000 ms`) guarantees bounded completion time.
- **[Physical steering linkage latency when snapping full left <-> full right]** → Dedicated `UTURN_STEER_SETTLE_MS` (`250 ms`) pause between full-lock command and starting drive prevents initial arc skew. Tune on physical `42124` in Task 5.2.
- **[`mobile-cockpit-ui` Drive Cockpit Integration]** → U-turn button placement in `DriveTab` can invoke `session.drive.runUTurn(...)` once verified on `BenchApp`, leaving `mobile-cockpit-ui` untouched in this change.
