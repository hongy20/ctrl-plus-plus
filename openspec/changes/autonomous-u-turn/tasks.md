# Tasks

## 1. Constants & Contracts

- [ ] 1.1 Export all `UTURN_*` tuning constants (`UTURN_TARGET_YAW_DEG = 180`, `UTURN_YAW_TOLERANCE_DEG = 8`, `UTURN_SPEED_MPS = 0.25`, `UTURN_MAX_LEG_METERS = 0.6`, `UTURN_MAX_LEGS = 7`, `UTURN_LEG_TIMEOUT_MS = 6000`, `UTURN_STEER_SETTLE_MS = 250`, `UTURN_STALL_GRACE_MS = 350`, `UTURN_STALL_WINDOW_MS = 250`, `UTURN_TRAPPED_MIN_YAW_DEG = 5`, `UTURN_TRAPPED_MIN_METERS = 0.05`) in `src/core/constants.ts` and add `UTurnDirection`, `UTurnExitReason`, and `UTurnResult` types to `src/core/contracts.ts`.

## 2. Closed-Loop Multi-Point `UTurnController`

- [ ] 2.1 Implement `UTurnController` in `src/driver/maneuvers.ts` supporting alternating forward/reverse opposite-lock legs (`useProfile = 0`), steering settle (`UTURN_STEER_SETTLE_MS`), signed unwrapped yaw progress tracking, encoder travel cutoff (`UTURN_MAX_LEG_METERS`), short-grace signed + `< 2°` chatter wall stall detection, trapped-corridor abort (2 consecutive low-progress stalls), leg timeout, max-legs limit, and clean brake + center-steer finish.
- [ ] 2.2 Add comprehensive unit tests in `src/driver/maneuvers.test.ts` covering single-arc open-space 180° turn (`'left'` and `'right'`), multi-point narrow-space K-turn triggered by wall stalls (including `±1°` chatter), slope rollback stall, trapped-corridor abort, max-legs cap, leg timeout, and synchronous `abort()`.

## 3. Driver Wiring & Instant Preemption

- [ ] 3.1 Integrate `UTurnController` into `VehicleDriver` (`src/driver/vehicle-driver.ts`): add `runUTurn(direction?: UTurnDirection)` and `isManeuverActive()`, validate `READY` / `isSteeringReady()` / live `getHeadingDeg()` / battery / idle maneuver preconditions, bypass generic `DriveStallMonitor` stop while maneuver owns `DRIVING`, and preempt synchronously via `commandEpoch` in `setSpeed()`, `setSteering()`, `brake()`, `emergencyStop()`, disconnect handlers, and `attachEpochListener()`.
- [ ] 3.2 Add unit tests in `src/driver/vehicle-driver.test.ts` verifying preconditions, single- and multi-leg runs, teleop preemption (`setSpeed`, `setSteering`, `brake`) emitting zero stale maneuver packets, and `emergencyStop` / disconnect / low-battery / watchdog preemption.

## 4. Session Facade, Bench UI & Integration Tests

- [ ] 4.1 Expose `session.drive.runUTurn(direction?)`, `session.drive.isManeuverActive()`, and `SessionCapabilities.canRunUTurn` in `src/session/vehicle-session.ts` with `DebugLogger` capture (`drive.runUTurn`); update `src/session/vehicle-session.test.ts` and add closed-loop U-turn and preemption regression scenarios to `src/__integration__/driver-lifecycle.test.ts`.
- [ ] 4.2 Add `U-Turn Left` and `U-Turn Right` controls (gated by `caps.canRunUTurn`) and `UTurnResult` status readout inside section `4. Drive & Safety` of `src/bench/BenchApp.tsx`, and verify in `src/bench/BenchApp.test.tsx`.

## 5. Verification

- [ ] 5.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`, confirming strict OpenSpec validation, zero lint/type errors, `>= 80%` test coverage, and clean Vite build.
- [ ] 5.2 Verify on physical `42124` hardware bench after completing IMU steering + speed calibration: run `U-Turn Left` / `U-Turn Right` in open space (1-arc `180°` stop) and in a narrow corridor/boxed obstacle test (multi-point wall-stall reversal & trapped safeguard), confirm instant `brake()` / `E-STOP` override, and capture debug JSON traces.
