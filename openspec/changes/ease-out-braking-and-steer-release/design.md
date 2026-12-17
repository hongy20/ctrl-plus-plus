# Design

## Context

See `proposal.md` (`Why`) for the bench findings behind both changes. Current implementations:
- `BrakeController` (`src/driver/braking.ts`) decrements speed linearly by `(effectiveIntensity * BRAKE_MAX_DECEL_MPS2) / BRAKE_TICK_HZ` per `50 ms` tick (`BRAKE_TICK_HZ = 20`, `BRAKE_MAX_DECEL_MPS2 = 0.8`, `DEFAULT_BRAKE_INTENSITY = 0.6`).
- `VehicleDriver.setSteering()` (`src/driver/vehicle-driver.ts`) sends `encodeGoToAbsolutePosition(..., STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` where `STEER_END_STATE = 127`. Despite `endState = 127`, when tire scrub or linkage flex stops the servo a few degrees short of the rolling-calibrated limit (`±1°` to `4°`), the hub's internal position controller never exits the active phase, continuing to drive PWM current indefinitely.

## Goals / Non-Goals

**Goals:**
- Deliver crisp, responsive full stops within `~800 ms` at `DEFAULT_BRAKE_INTENSITY = 0.6` using a cubic ease-out velocity curve, with proportionally shorter durations for partial brakes.
- Eliminate stationary and driving steering motor buzz at mechanical or scrub stops in both `READY` and `DRIVING` via telemetry-monitored stall-settle release.
- Keep all Bluetooth commands volatile/session-only (`StartPower`, `StartSpeed`, `GoToAbsolutePosition`) without modifying hub firmware or persisting steering limits.

**Non-Goals:**
- Narrowing the calibrated steering span or re-introducing a clamp ratio (full `100%` of the calibrated stop span remains addressable).
- Modifying `HeadingHoldController` loop gains or applying stall-settle release mid-loop while active heading hold is issuing closed-loop corrections.
- Changing UI tap-vs-hold thresholds (`BRAKE_TAP_MAX_MS`, `BRAKE_TAP_STEP_RATIO`) or `Drive` view layouts.

## Decisions

1. **Cubic Ease-Out Braking Formula (`src/core/constants.ts`, `src/driver/braking.ts`)**
   - Replace `BRAKE_MAX_DECEL_MPS2 = 0.8` with:
     - `BRAKE_FULL_STOP_DURATION_MS = 800`
     - `BRAKE_MIN_DURATION_MS = 100`
   - For active deceleration where `startMag = Math.abs(liveSpeedMps) > targetMag`:
     - `dropRatio = (startMag - targetMag) / startMag` (`1.0` for full stop; `< 1.0` for partial slowdown so partial brake scales shorter naturally).
     - `intensityScale = DEFAULT_BRAKE_INTENSITY / effectiveIntensity` (`1.0` at `0.6`, `0.6` at `1.0`, longer at `< 0.6`).
     - `durationMs = Math.max(BRAKE_MIN_DURATION_MS, BRAKE_FULL_STOP_DURATION_MS * dropRatio * intensityScale)`.
   - On each `20 Hz` tick (`tickMs = 50 ms`, `stepCount` incremented from `1`):
     - `elapsedMs = Math.max(stepCount * tickMs, Date.now() - startAt)` so fake timers behave deterministically while real BLE stalls still advance progress.
     - `u = Math.min(1, elapsedMs / durationMs)`, `remaining = Math.max(0, 1 - u)`.
     - `currentMag = targetMag + (startMag - targetMag) * remaining ** 3` (cubic ease-out: steep initial drop, asymptotic smooth finish into `targetMag`).
     - Full stop finishes when `u >= 1 || currentMag < HOLD_BRAKE_SPEED_MPS` (sending `StartPower(127)` hold and calling `onStopped()`).
     - Partial slowdown finishes when `u >= 1 || currentMag <= targetMag + 1e-9` (sending exact `directionSign * targetMag`).
   - *Alternative considered:* Quadratic ease-out (`remaining ** 2`). Rejected because user explicitly asked for a harder initial drop and gentler tail (`remaining ** 3`). Also keeps `BRAKE_MIN_DURATION_MS = 100` so tiny speed steps still execute at least two smooth ticks without snapping abruptly.

2. **Passive Brake (`127`) vs. Float (`0`) for Steering Release (`src/core/constants.ts`, `src/driver/steering-release.ts`)**
   - In LEGO LWP v3 (`0x81 / 0x51` `StartPower`):
     - **`0` (Float):** Leaves the H-bridge outputs open-circuit. Motor stops whining and draws 0 mA, and flexed linkage springs freely back, **but** wheels offer zero electrical damping against pebbles, ruts, or cornering scrub while `DRIVING`.
     - **`127` (Passive Brake):** Shorts the motor terminals inside the H-bridge. Battery draw is still 0 mA and PWM motor whine stops completely (with zero static holding force so flexed linkage still relaxes gently), **while** back-EMF provides viscous damping that helps hold wheel alignment over bumps while `DRIVING` and matches `STEER_END_STATE = 127` upon normal position arrival.
   - Export `STEER_RELEASE_POWER = 127` in `src/core/constants.ts` so passive brake is the single tunable default across both `READY` and `DRIVING` (and easy to compare against `0` if desired).

3. **Dedicated `SteeringReleaseController` (`src/driver/steering-release.ts`)**
   - Constants in `src/core/constants.ts`:
     - `STEER_STALL_SETTLE_MS = 250`
     - `STEER_STALL_MOTION_MIN_DEG = 2` (matches `StallTracker` in `src/driver/calibration.ts`, ignoring `±1°` encoder chatter)
     - `STEER_STALL_MAX_WAIT_MS = 1500`
     - `STEER_RELEASE_POWER = 127`
   - Lifecycle:
     - Armed in `VehicleDriver` (`armSteerSettleRelease(epoch)`) after `setSteering()` completes its `GoToAbsolutePosition` write, and after post-stop `disengageHeadingHold(..., true)` completes its recenter `GoToAbsolutePosition` write.
     - Captures `initial` steering telemetry angle as `anchorAngle` (or `null` if unavailable) and `lastMotionAt = startAt`.
     - Subscribes to `steerPort` telemetry updates (`tel.updatedAt >= startAt`) and polls every `25 ms`. Any displacement `>= STEER_STALL_MOTION_MIN_DEG` updates `anchorAngle` and resets `lastMotionAt`; once `now - lastMotionAt >= STEER_STALL_SETTLE_MS` (including when no new telemetry frames arrive because the steering motor is already stalled), or when `STEER_STALL_MAX_WAIT_MS` elapses, it verifies `isStillValid()` and dispatches `encodeStartPower(steerPort, STEER_RELEASE_POWER)` via `sendOrdinary` and logs `steer:release`.
     - Immediately canceled (`steerRelease.cancel()`) on: new `setSteering()`, `maybeEngageDrivingHeadingHold()`, `engageSpeedCalHeadingHold()`, `stepHeadingHoldOnImu()` steer write, `disengageHeadingHold()`, `runSteeringCalibration()`, `startSpeedCalibration()`, `emergencyStop()`, `disconnect()`, `handleUnexpectedDisconnect()`, and profile/epoch resets that clear `sessionSteering`.
   - *Alternative considered:* Using `GoToAbsolutePosition` with shorter power or lowering `steeringClampRatio` again. Rejected because full `100%` calibrated range should remain available when rolling, and stationary tire scrub can stall steering even at `50%–70%` angles where active PID hold would still buzz.

## Risks / Trade-offs

- **[Fake-timer tests checking `1000 ms` steer release or linear brake steps]** → Update linear-specific unit and integration tests (`calibration-braking.test.ts`, `vehicle-driver.test.ts`, `driver-lifecycle.test.ts`) to match cubic ease-out curves and confirm `setSteering` watchdog tests (which inspect before `250 ms` or clear packets after `500 ms`) stay unaffected.
- **[Repeated `encodeStartPower(steerPort, 127)` on already-completed `GoToAbsolutePosition(..., 127)`]** → `StartPower(127)` is idempotent on LEGO Technic Hub `88012` (re-asserts shorted brake state) and strictly terminates any still-active PID hold loop if position was not reached.
- **[BLE queue contention if release fires right before another command]** → Release uses `sendOrdinary`, checks `steerCommandEpoch === epoch` and `isStillValid()` right before queuing, and catches write errors silently on disconnect/watchdog races.
