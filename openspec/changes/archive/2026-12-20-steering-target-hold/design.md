# Design

## Context

See `proposal.md` (`Why`) for the issue #57 bench trace behind this change. Currently:
- `src/core/constants.ts` defines `STEER_SPEED = 12`, `STEER_MAX_POWER = 75`, `STEER_END_STATE = 127`, `STEER_STALL_SETTLE_MS = 250`, `STEER_STALL_MOTION_MIN_DEG = 2`, `STEER_STALL_MAX_WAIT_MS = 1500`, and `STEER_RELEASE_POWER = 127`.
- `VehicleDriver.setSteering()` (`src/driver/vehicle-driver.ts:786-846`) writes `encodeGoToAbsolutePosition(steerPort, targetPos, STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` and unconditionally calls `armSteerSettleRelease(releaseEpoch)` at line 844 whenever heading hold is disengaged—even in `DRIVING`.
- `armSteerSettleRelease()` (`src/driver/vehicle-driver.ts:1486-1510`) permits both `READY` and `DRIVING` in its entry guard and `isStillValid()` callback, so `SteeringReleaseController` (`src/driver/steering-release.ts`) sends `encodeStartPower(steerPort, STEER_RELEASE_POWER)` after `250 ms` of `< 2°` motion in both states.
- `VehicleDriver` tracks `headingHoldLastSentPos` only for heading hold writes (lines 1546, 1574, 1615, 1898), not for manual steering, U-turn steering (line 309), or post-stop recentering (line 1630).

## Goals / Non-Goals

**Goals:**
- Keep parked (`READY`) steering quiet via the existing `SteeringReleaseController` passive-brake release while retaining the latest commanded steering target across release.
- Hold steering continuously during `DRIVING` by suppressing passive-brake release and re-sending the remembered target (simple re-send) whenever `|measuredDeg - targetPos| > 1°`, rate-limited to `150 ms`.
- Keep heading hold authoritative when engaged so target tracking and correction never fight `HeadingHoldController`.
- Keep all BLE traffic session-only (`GoToAbsolutePosition`, `StartPower`) with no hub property persistence or firmware changes.

**Non-Goals:**
- Overshoot / aim-past-and-return logic to defeat any hub-internal `±2°` position completion deadband (deferred as a follow-up if bench testing shows simple re-sends are ignored).
- Increasing parked steering speed or max power (kept at `STEER_SPEED = 12`, `STEER_MAX_POWER = 75` for now).
- UI steering actual-vs-target gauge (belongs to `mobile-cockpit-ui`).

## Decisions

1. **Constants (`src/core/constants.ts`)**
   - Add `STEER_TARGET_TOLERANCE_DEG = 1` so `2°` misses (e.g. `-9°` vs `-7°`, `+7°` vs `+9°`) exceed tolerance while `±1°` encoder chatter counts as reached.
   - Add `STEER_CORRECTION_MIN_INTERVAL_MS = 150` (~6.7 commands/s ceiling) to bound BLE traffic while keeping rolling corrections responsive.
   - Raise `STEER_SPEED` from `12` to `50` so small Heading Hold and manual adjustments break stiction quickly and reduce servo phase lag.
   - Update Heading Hold gains: reduce `HEADING_HOLD_KI` from `0.02` to `0.008`, and add `HEADING_HOLD_KD = 0.015` with `HEADING_HOLD_DERIVATIVE_TAU_SEC = 0.15` for EMA-filtered yaw-rate damping.
   - Leave `STEER_MAX_POWER`, `STEER_END_STATE`, `STEER_STALL_SETTLE_MS`, `STEER_STALL_MOTION_MIN_DEG`, `STEER_STALL_MAX_WAIT_MS`, and `STEER_RELEASE_POWER` unchanged.

2. **Single Remembered Target (`lastSteerTargetPos` in `VehicleDriver`)**
   - Add `private lastSteerTargetPos: number | null = null`, `private lastSteerCorrectionAt = 0`, `private lastSteerObservedDeg: number | null = null`, and `private lastSteerProgressAt = 0` on `VehicleDriver`.
   - Update `lastSteerTargetPos` at every `encodeGoToAbsolutePosition` write path:
     - `setSteering()` (around line 825)
     - U-turn `sendSteer` callback (around line 309)
     - `maybeEngageDrivingHeadingHold()` / `engageDistanceCalHeadingHold()` (alongside `headingHoldLastSentPos` at lines 1546, 1574) and `stepHeadingHoldOnImu()` (line 1898)
     - `disengageHeadingHold()` post-stop recenter (line 1630)
   - Record actual send time (`sentAt = Date.now()`, `0` when engaging heading hold without sending) in `rememberSteerTarget()` so `steer:correct` does not double-send within `150 ms`.
   - Keep `lastSteerTargetPos` intact when `SteeringReleaseController` fires in `READY`.
   - Reset all four tracking fields wherever `sessionSteering` is cleared or committed.

3. **Suppress Stall-Settle Release in `DRIVING`**
   - Restrict `armSteerSettleRelease()` and its `isStillValid()` callback to `this.state === 'READY' && this.sessionSteering !== null`.
   - Skip arming at `setSteering()` when `this.state === 'DRIVING'`, and cancel any pending release on transition into `DRIVING`.
   - Keep `armSteerSettleRelease(this.steerReleaseEpoch)` on `DRIVING -> READY` transitions (U-turn end, post-stop recenter, clean stop, brake-to-stop, stall-blocked).

4. **Non-Interrupting Telemetry-Driven Correction Loop in `DRIVING`**
   - Subscribe on `steerPort` telemetry updates (reusing `subscribeTelemetry` inside `VehicleDriver`), plus run one check on `READY -> DRIVING` entry.
   - Run only when all guards hold: `this.state === 'DRIVING'`, `this.sessionSteering !== null`, `this.lastSteerTargetPos !== null`, `this.adapter.isConnected()`, `!this.disconnecting`, `!this.lowBatteryCutoff`, `!this.headingHold.isEngaged()`, and `!this.headingHoldWriteInFlight`.
   - Skip re-sends when steering is actively moving closer to `target` by `>= STEER_STALL_MOTION_MIN_DEG` (`2°`), updating `lastSteerProgressAt = now` so in-flight moves are never interrupted (`0x82 0x05`).
   - Re-send `encodeGoToAbsolutePosition(steerPort, target, STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` only when `|angleDeg - target| > STEER_TARGET_TOLERANCE_DEG` and both `lastSteerProgressAt` and `lastSteerCorrectionAt` are at least `STEER_CORRECTION_MIN_INTERVAL_MS` (`150 ms`) old.

5. **PID Yaw-Rate Damping & Anti-Windup (`src/driver/heading-hold.ts`)**
   - Compute EMA-filtered error derivative `filteredErrorRateDegSec` with `alpha = dtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + dtSec)`.
   - Apply `dTerm = HEADING_HOLD_KD * filteredErrorRateDegSec` when `|liveSpeedMps| >= HEADING_HOLD_MIN_SPEED_MPS` and not sitting steadily inside the `±1°` deadband (so a fast swing back across reference counter-steers early before overshoot).
   - Gate integral accumulation when the controller is already saturated in the same direction as `errorDeg` (conditional anti-windup), keeping `integralDegSec` clamped to `±(HEADING_HOLD_MAX_CORRECTION_NORM / HEADING_HOLD_KI)`.

6. **Alternatives Rejected**
   - **BLE queue coalescing (issue #61):** Solves bursts of unsent commands in `WebBleHubAdapter.ordinaryQueue`, not on-hub `0x82 0x05` interruption of an actively executing `GoTo` move. Dropped for this change.
   - **Aim-past-and-return overshoot:** Deferred unless bench testing shows simple re-sends are ignored by the hub's internal completion window.

## Risks / Trade-offs

- **[Risk] Repeated re-sends at full lock against tire scrub** → Bounded to `STEER_CORRECTION_MIN_INTERVAL_MS = 150 ms` (~6.7 commands/s) only while `DRIVING`; passive-brake release resumes in `READY`.
- **[Risk] Steering motor hum/buzz while `DRIVING`** → Explicitly accepted by the user to maintain steering accuracy continuously while driving.
- **[Risk] Hub internal `±2°` completion deadband may ignore a simple re-send of a `2°` miss** → Documented in task `3.2` for physical `42124` bench verification; if observed, follow up with an aim-past-and-return change.
- **[Risk] BLE queue contention with drive commands** → Writes use `sendOrdinary`, are rate-limited to `150 ms`, and check `steerCommandEpoch` plus safety/state guards so emergency stop and disconnect preempt immediately.
- **[Risk] Existing unit tests expecting `StartPower(127)` release during `DRIVING`** → Update `vehicle-driver.test.ts` and `steering-release.test.ts` to assert hold during `DRIVING` and release in `READY` / on `DRIVING -> READY`.

## Open Questions

- Does the Technic Hub `88012` execute a repeated `GoToAbsolutePosition` to the same target when the steering motor is only `2°` off while the car is rolling? (Check during physical `42124` bench verification in task `3.2`.)
