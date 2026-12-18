# Design

## Context

- `setSteering(angleNorm)` (`src/driver/vehicle-driver.ts`) maps the user's command onto calibrated `[leftLimit, centerPos, rightLimit]` and sends one `GoToAbsolutePosition` with `STEER_END_STATE = 127` (hold). There is no closed loop afterward.
- `TelemetryStore` (`src/driver/telemetry.ts`) already unwraps Hub IMU yaw into a continuous, clockwise-positive `headingDeg` with an `updatedAt` timestamp. Frames arrive roughly every 45 ms (~22 Hz at `HUB_IMU_DELTA_DEG = 1`).
- Physical `42124` floor evidence (`proposal.md` - Why):
  - Stationary steering homing loads the tires laterally against the floor and can trigger `StallTracker` early before reaching true mechanical end stops.
  - During straight driving (`2026-12-08` trace), the steering encoder held within `1°` of target while body yaw still drifted ~`39°` over `1.6 m` as linkage play unloaded.
  - During calibration (`2026-12-12` trace), `STEER_CAL_MAX_POWER = 40` centering stopped short (`11` vs `7`) and rolled off center (`10 → 1`) compared to runtime `STEER_MAX_POWER = 75`, while forward and reverse drifts differed.
- Drive commands send `StartSpeed` and brake ramps write at `BRAKE_TICK_HZ = 20`, so heading-hold steering writes must be rate-limited to keep the ordinary GATT queue responsive.

## Goals / Non-Goals

**Goals:**
- Find true left and right mechanical stops by sweeping steering gently while rolling slowly forward, reversing back to the starting spot after each side, and centering under driving hold power (`STEER_MAX_POWER`).
- Remember the straight/home steering intention established by calibration across stops, brakes, and direction reversals until the user steers manually.
- Keep straight-line driving (forward and reverse) and 1-meter speed calibration runs within a few degrees of starting heading using closed-loop IMU yaw feedback.
- Keep every existing safety override synchronous and authoritative over calibration and heading hold.

**Non-Goals:**
- Holding a heading while the user steers away from center (curve-rate or yaw-rate control).
- Learning or persisting per-direction steering offsets across runs or sessions (linkage play flips with load and previous steering direction).
- Keeping a separate multi-pass static straight-roll center trim after rolling homing.
- Correcting lateral offset already built up before heading hold engages or corrects.

## Decisions

1. **Rolling steering auto-homing with reverse-to-start passes (`src/driver/calibration.ts`, `src/core/contracts.ts`).**
   - *Pass 1 (first stop & return)*: Notify `onPhaseChange('homing-forward')`, record initial `drivePort` angle, start slow forward motion (`encodeStartSpeed(drivePort, STEER_CAL_ROLL_SPEED * drivePolarity, 100, 0)`), and gently seek the first stop (`encodeStartSpeed(steerPort, -STEER_CAL_SPEED * steerPolarity, STEER_CAL_MAX_POWER)`). Monitor `steerPort` (`StallTracker`, `CALIBRATION_STALL_TIMEOUT_MS = 5000`) and `drivePort` (`StallTracker` plus `STEER_CAL_MAX_ROLL_METERS = 0.6` travel limit via `computeSpeedCalTargetDeg`). Once steering stalls at `firstStop`, brake drive (`StartPower(drivePort, 127)`), command `GoToAbsolutePosition(steerPort, firstStop, STEER_CAL_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` so steering does not drift under coasting/reverse load, wait via `waitDriveStopped` (`STEER_CAL_SETTLE_MS = 250` min settle + coast settle), and measure post-coast `forwardDeg1`. Notify `onPhaseChange('homing-return')`, reverse `forwardDeg1` at `-STEER_CAL_ROLL_SPEED * drivePolarity` (guarded by `STEER_CAL_RETURN_TIMEOUT_MS = 6000` and drive `StallTracker`), brake drive, and `waitDriveStopped`.
   - *Pass 2 (second stop, midpoint centering, & return)*: Notify `onPhaseChange('homing-forward')`, record `drivePort` start angle, roll forward at `STEER_CAL_ROLL_SPEED * drivePolarity` while seeking the opposite stop (`+STEER_CAL_SPEED * steerPolarity`, `STEER_CAL_MAX_POWER`). On steer stall at `secondStop`, brake drive (`StartPower(drivePort, 127)`), compute `leftLimit = Math.min(firstStop, secondStop)` and `rightLimit = Math.max(firstStop, secondStop)`. If `Math.abs(rightLimit - leftLimit) < MIN_STEER_SPAN_DEG` (`20°`), release drive (`StartPower(drivePort, 0)`), cut steering power (`StartPower(steerPort, 0)`), and throw immediately without running pass-2 return reverse.
   - *Pass-2 return centering*: Compute `centerPos = Object.is(Math.round((leftLimit + rightLimit) / 2), -0) ? 0 : Math.round((leftLimit + rightLimit) / 2)`. Wait via `waitDriveStopped` to measure exact post-coast `forwardDeg2`, command `GoToAbsolutePosition(steerPort, centerPos, STEER_CAL_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` so steering centers while rolling back (avoiding static floor scrub and unwinding pass-2's arc), notify `onPhaseChange('homing-return')`, reverse `forwardDeg2` back toward start (`STEER_CAL_RETURN_TIMEOUT_MS` + drive `StallTracker`), brake drive, and `waitDriveStopped`. Confirm steering settled at `centerPos` via `moveSteerAndWait(..., STEER_MAX_POWER)`, release drive (`StartPower(drivePort, 0)`), run `verifyHubCalibrationCommit(hubId, expectedEpoch, ...)` with `beforeCommit()`, and commit `{ leftLimit, rightLimit, centerPos }`.
   - *Dual-port watchdog (`src/driver/vehicle-driver.ts`)*: During `homing-forward`, both `steerPort` and `drivePort` actively turn. `VehicleDriver` tracks a set of monitored ports (`monitoredPorts`) and per-port telemetry timestamps: telemetry feeds the `1000 ms` `WatchdogTimer` only once every monitored port has a recent update, and `HeartbeatPoller` polls any monitored port silent past `WATCHDOG_POLL_SKIP_WINDOW_MS`, so silence > `1000 ms` on either motor triggers emergency stop. During `homing-return`, `monitoredPorts` narrows to `drivePort`.
   - *Contract cleanup (`src/core/contracts.ts`)*: Simplify `SteeringCalibrationResult` to `{ leftLimit: number; rightLimit: number; centerPos: number }` and remove `STEERING_CALIBRATION_MODES` and `SteeringCalibrationMode` since static `imu-roll` vs `homing-fallback` trim modes are gone.
   - *Alternatives*: (a) Keep stationary homing and only raise `STEER_CAL_MAX_POWER`. Rejected: pushing harder while parked still fights tire scrub and risks twisting linkage stops instead of measuring real rolling stops. (b) Center steering before reversing pass 2 without rolling. Rejected: centering at standstill reintroduces tire scrub.

2. **Close the loop on IMU yaw instead of the steering encoder.**
   - *Decision*: Correct the steering target based on body heading error.
   - *Alternatives*: (a) Re-send `centerPos` or raise `STEER_MAX_POWER` alone. Rejected: the 2026-12-08 trace proves the steering encoder already stays at `centerPos` while linkage play drifts body yaw. (b) Store a fixed bias per direction. Rejected: linkage play flips with previous steering direction and load.

3. **Pure `HeadingHoldController` in `src/driver/heading-hold.ts`, owned by `VehicleDriver`.**
   - *Decision*: Side-effect-free class with `engage(now, directionSign, immediateHeadingDeg?)`, `update(now, headingDeg, imuUpdatedAt, liveSpeedMps)` returning `{ correctionNorm } | null` (plus status fields `{ active, referenceHeadingDeg, errorDeg, correctionNorm }`), and `reset()`. `VehicleDriver` owns engagement/disengagement lifecycle, maps `correctionNorm` through a shared `computeSteerTarget(norm)` helper extracted from `setSteering`, and handles rate limiting and ordinary GATT writes.
   - *Rationale*: Follows the `drive-stall.ts` / `braking.ts` architecture and enables deterministic unit testing with synthetic heading traces.

4. **Remembered straight/home steering intention (`VehicleDriver`).**
   - *Decision*: Maintain `userSteerNorm: number | null`. Successful steering calibration initializes `userSteerNorm = 0` (`sessionSteering` ready + straight intention). `setSteering(angleNorm)` updates `userSteerNorm = clamp(angleNorm, -1, 1)` and advances `steerCommandEpoch`. Stopping, braking, drive stall, and direction reversals keep `userSteerNorm` untouched; connect, disconnect, steering calibration start, hub forget, preset change, and full calibration reset clear `userSteerNorm = null` alongside `sessionSteering`.
   - *Rationale*: After homing returns the vehicle straight and centered, driving immediately remembers straight/home intention without forcing an extra manual `Steer 0%` click, while any manual turn stays honored across stops until centered again.

5. **PI control in normalized steering units, with sign set by direction.**
   - *Decision*: `correctionNorm = clamp(dir * (KP * e + KI * I), ±MAX)`, where `e = ref - heading` (clockwise positive) and `dir = sign(commandedSpeed)`. Positive norm means steer right (clockwise yaw forward); in reverse, the same wheel angle yaws counter-clockwise, hence multiplying by `dir`.
   - *Integral*: Accumulates only when `|e| > HEADING_HOLD_DEADBAND_DEG` and `|liveSpeed| >= HEADING_HOLD_MIN_SPEED_MPS` (no wind-up at standstill or during stalls), clamped so `|KI * I| <= HEADING_HOLD_MAX_CORRECTION_NORM`, and reset on every engagement.
   - *Alternative*: Pure P control. Rejected: steady mechanical linkage play leaves a persistent residual yaw rate without integral action.

6. **Engagement triggers, settle window, reference capture, and 1-meter speed calibration integration.**
   - *Decision*:
     - During `DRIVING`: engage when `headingHoldEnabled`, `sessionSteering !== null`, `userSteerNorm !== null && |userSteerNorm| < HEADING_HOLD_STEER_DEADBAND`, `commandedSpeedMps !== 0`, and fresh IMU (`now - imu.updatedAt <= HEADING_HOLD_IMU_STALE_MS`). Re-engage cleanly (reset PI + capture new reference) on start from standstill, commanded direction flip, `setSteering` returning inside deadband while `DRIVING`, or fresh IMU recovery. Wait `HEADING_HOLD_SETTLE_MS = 300` before locking `referenceHeadingDeg` so residual yaw from a just-ended turn settles out.
     - During 1-meter speed calibration (`VehicleDriver.startSpeedCalibration()`): after `moveSteerAndWait(centerPos, STEER_SPEED, STEER_MAX_POWER)` settles the wheels at center, if `headingHoldEnabled` and fresh IMU heading exists, capture `immediateHeadingDeg = getHeadingDeg()` and call `engage(now, +1, immediateHeadingDeg)` so reference locks immediately without waiting `300 ms`. Run heading-hold updates on incoming IMU frames while `speedCal.start()` drives (using `SPEED_CAL_DRIVE_SPEED` nominal speed sign `+1`), checking `activeCalibrationRunId` and `steerCommandEpoch` so no stale write escapes if speed cal stalls, times out, aborts, or hits emergency stop. On normal completion of `speedCal.start()`, disengage with reason `'stopped'` and send one return-to-`centerPos` command before resolving.
   - *Trigger on IMU frames*: Evaluate controller updates on each fresh IMU notification (or immediately on stale detection in `TelemetryStore`/poll), never on an independent blind timer, so stale sensor readings never actuate steering.

7. **Write discipline and override safety.**
   - *Decision*: Heading-hold writes use `sendOrdinary` with `steerCommandEpoch`, incremented synchronously by `setSteering`, `emergencyStop`, `disconnect`, `runSteeringCalibration`, `startSpeedCalibration` finish/abort, `handleDriveStall`, and calibration epoch changes. After awaiting `sendOrdinary`, stale epochs discard post-write state updates. Only send when `|targetPos - lastSentTarget| >= HEADING_HOLD_MIN_STEP_DEG` and `now - lastWriteAt >= 1000 / HEADING_HOLD_MAX_HZ`.
   - *Exit re-center*: Send one `GoToAbsolutePosition(..., centerPos, STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` ONLY when disengaging with reason `'stopped'`, `'stale_imu'`, or `'disabled'` while `userSteerNorm` stays inside deadband. Never send a trailing steering command on `'user_steer'`, `'emergency_stop'`, `'disconnect'`, `'low_battery'`, `'drive_stall'`, `'calibration'`, `'epoch'`, `'diverging'`, or aborted speed cal.

8. **Tuning constants (`src/core/constants.ts`).**

   | Constant | Action | Value | Purpose |
   | --- | --- | --- | --- |
   | `STEER_CAL_ROLL_SPEED` | Add | `25` | Slow forward/reverse drive speed (%) during rolling homing |
   | `STEER_CAL_MAX_ROLL_METERS` | Add | `0.6` | Max forward displacement (m) per homing pass before aborting |
   | `STEER_CAL_RETURN_TIMEOUT_MS` | Add | `6000` | Timeout (ms) per reverse-to-start return pass |
   | `STEER_CAL_SETTLE_MS` | Add | `250` | Minimum coast/settle wait (ms) between homing phases |
   | `STEER_ROLL_TRIM_*` (13 constants) | Remove | — | Replaced by rolling homing + IMU heading hold |
   | `HEADING_HOLD_STEER_DEADBAND` | Add | `0.05` | Normalized user steering threshold counted as straight |
   | `HEADING_HOLD_KP` | Add | `0.03` | Proportional gain (`norm/deg`) |
   | `HEADING_HOLD_KI` | Add | `0.02` | Integral gain (`norm/(deg·s)`) |
   | `HEADING_HOLD_MAX_CORRECTION_NORM` | Add | `0.5` | Max correction (`50%` of calibrated half-span) |
   | `HEADING_HOLD_DEADBAND_DEG` | Add | `1.0` | On-course yaw error deadband (`±1°`) |
   | `HEADING_HOLD_MIN_SPEED_MPS` | Add | `0.05` | Standstill gate for integral accumulation |
   | `HEADING_HOLD_SETTLE_MS` | Add | `300` | Settle window (ms) before locking reference during driving |
   | `HEADING_HOLD_IMU_STALE_MS` | Add | `300` | Max IMU age (ms) considered fresh |
   | `HEADING_HOLD_MIN_STEP_DEG` | Add | `2` | Minimum steering target delta (°) per hold write |
   | `HEADING_HOLD_MAX_HZ` | Add | `10` | Maximum heading-hold steering command rate (Hz) |

9. **Calibration steering positioning uses `STEER_MAX_POWER`.**
   - *Decision*: Homing stop-seeking `StartSpeed` writes keep `STEER_CAL_MAX_POWER = 40` so mechanical stop pushes stay gentle. Holding `firstStop` during pass-1 braking, centering to `centerPos` during pass-2 return reverse + settle check (`moveSteerAndWait`), and centering in `startSpeedCalibration()` all use `STEER_MAX_POWER = 75` (same stiffness as runtime driving).

10. **Session API, debug logging, and Bench UI integration.**
    - *Session API (`VehicleSession`)*: `session.drive` adds `setHeadingHoldEnabled(enabled: boolean)`, `isHeadingHoldEnabled(): boolean` (session-scoped, default `true`, volatile), and `getHeadingHoldStatus(): HeadingHoldStatus | null` (`{ active: true, referenceHeadingDeg, errorDeg, correctionNorm }` or `null` when inactive), notifying subscribers on changes.
    - *Debug logging (`DebugLogger`)*: Emits `dir: 'state'`, `tag: 'HeadingHold'` entries on engage (with reference heading & direction) and disengage (with exit reason: `'disabled'`, `'user_steer'`, `'stopped'`, `'stale_imu'`, `'diverging'`, `'emergency_stop'`, `'low_battery'`, `'drive_stall'`, `'disconnect'`, `'calibration'`, `'epoch'`).
    - *Bench UI (`BenchApp`)*: Update the reserved `steering-cal-summary` slot to render `Steering Cal: [${leftLimit}°, ${rightLimit}°] · center ${centerPos}°` (or `Steering Cal: --`), and add a `Heading Hold` toggle bound to `session.drive.setHeadingHoldEnabled(...)` plus a fixed-height live readout (reference heading, error `°`, correction `%`, or `--` when inactive) without shifting controls.

11. **On-demand Hub IMU orientation subscription and quiet-interval keepalive polling (`src/driver/telemetry.ts`, `src/driver/vehicle-driver.ts`).**
    - *Why*: Physical `42124` traces (`2026-12-17`) showed two behaviors: (1) subscribing on connect floods BLE notifications and debug logs while parked in `READY` due to `1°` pitch noise, and (2) LEGO Hub IMU orientation packets (`0x45`, mode `0`, delta interval `1°`) are strictly delta-driven and go silent (`1.8–3.9 s`) when the vehicle sits still or drives completely straight, which would trip `HEADING_HOLD_IMU_STALE_MS` (`300 ms`).
    - *Decision*: `TelemetryStore` records `0x003B` (`imuOrientationPort`) passively from `0x04` attach notifications without auto-subscribing during `connect()` or rolling steering homing. `VehicleDriver` subscribes (`PortInputFormatSetup(..., 0, 1, true)` + initial `PortValueRequest`) only when entering `DRIVING` or `startSpeedCalibration()` (before centering so a fresh frame arrives before `speedCal.start()`), and unsubscribes (`PortInputFormatSetup(..., 0, 1, false)`) plus calls `TelemetryStore.clearImu()` (while setting `ignoreImu: true` on `ingest()` when unsubscribed) on transitions to `READY`, `EMERGENCY_STOP` (queued after sending the two emergency motor stop packets), or `DISCONNECTED`.
    - *Quiet-interval keepalive*: Poll `encodePortValueRequest(imuSubscribedPort)` via a dedicated `WATCHDOG_POLL_SKIP_WINDOW_MS` (`120 ms`) resettable quiet-interval keepalive timer whenever active IMU telemetry stays silent `>= 120 ms` (reset on every inbound `0x45` IMU frame and guarded by `imuSubscriptionEpoch`), avoiding `200 ms` motor-poller phase lag (`120 + 200 + RTT > HEADING_HOLD_IMU_STALE_MS = 300 ms`) while keeping dead-straight driving fresh without interfering with steady-state idle BLE traffic.

12. **Active-only background tab-hidden emergency stop (`src/lifecycle/mobile-guards.ts`, `mobile-cockpit-ui` reconciliation).**
    - *Decision*: Restrict `shouldEmergencyStop(state)` in `src/lifecycle/mobile-guards.ts` to `'DRIVING'` and `'CALIBRATING'`, excluding `'READY'` (plus `'DISCONNECTED'`, `'CONNECTING'`, and `'EMERGENCY_STOP'`). Update `openspec/changes/mobile-cockpit-ui/specs/pwa-shell/spec.md`, `design.md`, and `tasks.md` to match.
    - *Rationale*: Parked in `READY`, both motors are already stopped; triggering E-STOP when switching browser tabs forced unnecessary E-STOP recovery before driving or calibrating.

## Risks / Trade-offs

- **[Limited clear floor space during rolling homing]** → `0.6 m` forward cap + `drivePort` `StallTracker` abort cleanly without applying invalid limits; reversing matched post-coast `actualDeg` returns the vehicle close to start between passes and at completion.
- **[Residual heading offset after pass-2 reverse arc]** → Returning from full steering lock while centering on pass 2 unwinds most of the pass-2 arc, and `HeadingHoldController` locks the actual post-launch heading when driving begins rather than assuming zero absolute yaw.
- **[Wrong `imuYawPolarity` or steering sign pushes drift further]** → Runaway guard disengages with reason `'diverging'` if `|error|` exceeds `3 * HEADING_HOLD_MAX_CORRECTION_NORM / HEADING_HOLD_KP` while correction saturates; bench task 6.2 confirms physical sign first, and integration tests verify sign convention.
- **[Linkage play dead-time causing oscillation]** → Conservative P/I gains, `1°` error deadband, `2°` minimum write step, and `10 Hz` write cap keep writes smooth; gains remain named constants in `src/core/constants.ts`.
- **[Sibling change reconciliation]** → `autonomous-u-turn` (`src/driver/maneuvers.ts`) must suspend heading hold while a maneuver owns steering; `battery-curves-and-estop-guard` (`specs/bench-test-ui/spec.md`) references the old trim summary wording and should be reconciled before merging both changes.

## Open Questions

- Final `HEADING_HOLD_*` gains and `STEER_CAL_ROLL_SPEED` / `STEER_CAL_MAX_ROLL_METERS` come from physical `42124` floor tuning (task 6.2).
