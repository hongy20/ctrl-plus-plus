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
   - Leave `STEER_SPEED`, `STEER_MAX_POWER`, `STEER_END_STATE`, `STEER_STALL_SETTLE_MS`, `STEER_STALL_MOTION_MIN_DEG`, `STEER_STALL_MAX_WAIT_MS`, and `STEER_RELEASE_POWER` unchanged.

2. **Single Remembered Target (`lastSteerTargetPos` in `VehicleDriver`)**
   - Add `private lastSteerTargetPos: number | null = null` and `private lastSteerCorrectionAt = 0` on `VehicleDriver`.
   - Update `lastSteerTargetPos` at every `encodeGoToAbsolutePosition` write path:
     - `setSteering()` (around line 825)
     - U-turn `sendSteer` callback (around line 309)
     - `maybeEngageDrivingHeadingHold()` / `engageDistanceCalHeadingHold()` (alongside `headingHoldLastSentPos` at lines 1546, 1574) and `stepHeadingHoldOnImu()` (line 1898)
     - `disengageHeadingHold()` post-stop recenter (line 1630)
   - Keep `lastSteerTargetPos` intact when `SteeringReleaseController` fires in `READY`.
   - Reset `lastSteerTargetPos = null` and `lastSteerCorrectionAt = 0` wherever `sessionSteering` is cleared (disconnect, unexpected drop, new session reset, calibration reset).
   - *Alternative considered:* Tracking target inside `SteeringReleaseController`. Rejected because `SteeringReleaseController` only lives during `READY` settle windows, whereas target tracking spans `READY`, `DRIVING`, U-turn, and heading hold.

3. **Suppress Stall-Settle Release in `DRIVING`**
   - Restrict `armSteerSettleRelease()` and its `isStillValid()` callback (`src/driver/vehicle-driver.ts:1486-1510`) to `this.state === 'READY'` only.
   - Skip arming at `setSteering()` line 844 when `this.state === 'DRIVING'`, and cancel any pending release on transition into `DRIVING`.
   - Keep `armSteerSettleRelease(this.steerReleaseEpoch)` on `DRIVING -> READY` transitions (U-turn end at line 349, post-stop recenter at line 1640, and clean stop / brake-to-stop / stall-blocked transitions so parked wheels always release).
   - *Alternative considered:* Passing a mode flag into `SteeringReleaseController`. Keeping the `READY`-only guard in `VehicleDriver` is simpler and prevents accidental release scheduling from any `DRIVING` call site.

4. **Telemetry-Driven Correction Loop in `DRIVING`**
   - Subscribe on `steerPort` telemetry updates (reusing `subscribeTelemetry` inside `VehicleDriver`).
   - Run only when all guards hold: `this.state === 'DRIVING'`, `this.sessionSteering !== null`, `this.lastSteerTargetPos !== null`, `this.adapter.isConnected()`, `!this.disconnecting`, `!this.lowBatteryCutoff`, and `!this.headingHoldWriteInFlight`.
   - Also trigger one check when entering `DRIVING` (if fresh steering telemetry is already available) so a parked miss or stall immediately schedules its re-send as driving begins without waiting for the next steering encoder delta.
   - Compute `error = Math.abs(tel.angleDeg - this.lastSteerTargetPos)`. If `error > STEER_TARGET_TOLERANCE_DEG` and `now - this.lastSteerCorrectionAt >= STEER_CORRECTION_MIN_INTERVAL_MS`, set `lastSteerCorrectionAt = now` and dispatch `sendOrdinary(encodeGoToAbsolutePosition(steerPort, targetPos, STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0))` guarded by `steerCommandEpoch`.
   - When `headingHold.isEngaged()` is true, `lastSteerTargetPos` already holds heading hold's latest written target (or `cal.centerPos` on engage), so the correction loop only reinforces that exact target and never writes a conflicting angle.
   - *Alternative considered:* Polling on a separate `setInterval`. Rejected because driving telemetry + the `READY -> DRIVING` entry check covers both parked misses (immediate) and in-flight drift with no extra timer lifecycle. (If bench testing reveals the hub stops emitting `steerPort` updates while wheels are scrubbed stationary, the entry check still fires the initial re-send.)

5. **Alternatives Rejected**
   - **Stronger parked move (Option C):** Raising `STEER_SPEED`/`STEER_MAX_POWER` while parked may still stall on high-grip surfaces and does not fix drift while driving.
   - **Aim-past-and-return overshoot:** Adds extra steering travel, gear backlash complexity, and calibration-stop risk before we confirm whether simple re-sends are ignored by the hub's internal completion window.

## Risks / Trade-offs

- **[Risk] Repeated re-sends at full lock against tire scrub** → Bounded to `STEER_CORRECTION_MIN_INTERVAL_MS = 150 ms` (~6.7 commands/s) only while `DRIVING`; passive-brake release resumes in `READY`.
- **[Risk] Steering motor hum/buzz while `DRIVING`** → Explicitly accepted by the user to maintain steering accuracy continuously while driving.
- **[Risk] Hub internal `±2°` completion deadband may ignore a simple re-send of a `2°` miss** → Documented in task `3.2` for physical `42124` bench verification; if observed, follow up with an aim-past-and-return change.
- **[Risk] BLE queue contention with drive commands** → Writes use `sendOrdinary`, are rate-limited to `150 ms`, and check `steerCommandEpoch` plus safety/state guards so emergency stop and disconnect preempt immediately.
- **[Risk] Existing unit tests expecting `StartPower(127)` release during `DRIVING`** → Update `vehicle-driver.test.ts` and `steering-release.test.ts` to assert hold during `DRIVING` and release in `READY` / on `DRIVING -> READY`.

## Open Questions

- Does the Technic Hub `88012` execute a repeated `GoToAbsolutePosition` to the same target when the steering motor is only `2°` off while the car is rolling? (Check during physical `42124` bench verification in task `3.2`.)
