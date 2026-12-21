# Design

## Context

See `proposal.md` (`Why`) for the user-reported symptoms and bench trace motivation. The current implementation has:
- `runSteeringCalibrationFlow()` (`src/driver/calibration.ts:706-835`):
  - Pass 1 (`706-743`) holds `pass1.stopAngleDeg` via `encodeGoToAbsolutePosition(..., STEER_CAL_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` before `waitDriveStopped()` and `reverseReturn(forwardDeg1)`, so the vehicle backs along the left arc to start.
  - Pass 2 (`745-815`) brakes drive (`StartPower(127)`), validates `rightLimit - leftLimit >= MIN_STEER_SPAN_DEG`, waits for coast stop, and then sends `centerPos` (`777-786`) **before** `reverseReturn(forwardDeg2)` (`791-797`), causing the buggy to back straight along its turned right heading instead of retracing the right arc.
- `HeadingHoldController.update()` (`src/driver/heading-hold.ts:60-147`):
  - Computes `rawRate = (errorDeg - prevErrorDeg) / dtSec` on every incoming orientation packet (`100-104`). In the recorded reverse trace, pitch/roll vibration emits unchanged-heading packets every `~48 ms`, causing `rawRate` to alternate between `~20°/s` and `0°/s` and making `dTerm` sawtooth.
  - Sets `insideDeadbandSteady = absError <= HEADING_HOLD_DEADBAND_DEG && Math.abs(prevErrorDeg) <= HEADING_HOLD_DEADBAND_DEG` (`107-108`), which zeroes `dTerm` mid-swing across `±1°` (e.g. `t=2494 ms`: `err +1 -> 0` dropped `dTerm` from `-0.255` to `0`, flipping output to `-4°` against the swing; same at `t=3808 ms` and `t=6102 ms`).
- `VehicleDriver.stepHeadingHoldOnImu()` (`src/driver/vehicle-driver.ts:1920-2027`):
  - Sends `encodeGoToAbsolutePosition(..., STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` whenever `|targetPos - headingHoldLastSentPos| >= 2` and `>= 100 ms` elapsed (`1988-2013`).
  - In the reverse trace (`leftLimit = -42°`, `rightLimit = +30°`, `centerPos = -2°`), negative caster loaded steering into backlash stops (`-7°` drifted `+12°/s`, `-8°` drifted `-6°/s`) and stalled the servo at `STEER_MAX_POWER = 75` for `788 ms` (`t=2488–3276 ms`) and `1,071 ms` (`t=4004–5075 ms`) while small `2°` pull-backs (`-19 -> -16 -> -14`) repeatedly discarded the hub's active move (`0x82 0x05`).
- `src/core/constants.ts`: currently defines `STEER_MAX_POWER = 75`, `STEER_CAL_MAX_POWER = 40`, `HEADING_HOLD_DERIVATIVE_TAU_SEC = 0.15`, `HEADING_HOLD_KD = 0.015`, `HEADING_HOLD_KI = 0.008`, `HEADING_HOLD_KP = 0.03`, `HEADING_HOLD_DEADBAND_DEG = 1.0`.

## Goals / Non-Goals

**Goals:**
- Make Pass 2 of rolling steering calibration mirror Pass 1 so the vehicle returns along its right arc back to its starting spot before centering steering.
- Give driving steering and calibration hold/centering moves full servo torque (`STEER_MAX_POWER = 100`) to overcome reverse negative-caster stiction while keeping stop-seeking sweeps gentle (`STEER_CAL_MAX_POWER = 40`).
- Eliminate quantized-IMU derivative sawtooth and mid-swing `D` dropout inside `HeadingHoldController`.
- Prevent minor noise-driven pull-backs from preempting active lagging steering moves on the hub (`0x82 0x05`).
- Keep all BLE traffic strictly session-only (`GoToAbsolutePosition`, `StartSpeed`, `StartPower`).

**Non-Goals:**
- Redesigning the mechanical steering linkage or backlash compensation model.
- Changing `HEADING_HOLD_KP`, `HEADING_HOLD_KI`, `HEADING_HOLD_KD`, `HEADING_HOLD_MAX_CORRECTION_NORM`, or `HEADING_HOLD_MAX_HZ`.
- Modifying `mobile-cockpit-ui` or adding new UI controls.

## Decisions

1. **Symmetric Pass-2 Stop Hold & Post-Return Midpoint Centering (`src/driver/calibration.ts`)**
   - After `pass2 = await rollingSeekStop(STEER_CAL_SPEED * ctx.steerPolarity)` and `StartPower(drivePort, 127)`, validate `Math.abs(rightLimit - leftLimit) >= MIN_STEER_SPAN_DEG` (aborting without reversing on a mechanical jam, preserving the existing jam scenario).
   - Send `encodeGoToAbsolutePosition(ctx.steerPort, pass2.stopAngleDeg, STEER_CAL_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)` to lock steering at the second stop (mirroring Pass 1).
   - Run `await waitDriveStopped(driveStopCtx)`, compute `forwardDeg2`, and if `forwardDeg2 >= 1`, run `await reverseReturn(forwardDeg2)` followed by `await waitDriveStopped(driveStopCtx)` while steering stays held at `pass2.stopAngleDeg`.
   - After the vehicle stops back at start, call `await moveSteerAndWait(..., centerPos, STEER_CAL_SPEED, STEER_MAX_POWER)` before `StartPower(drivePort, 0)` and `verifyHubCalibrationCommit`.
   - *Alternative considered:* Reverse straight with `centerPos` on both sides — rejected because Pass 1 already retraces its left arc cleanly, and reversing straight after turning moves the buggy away from its starting mark on both sides.

2. **Full Driving Steering Hold Power (`src/core/constants.ts`)**
   - Raise `STEER_MAX_POWER` from `75` to `100` while leaving `STEER_CAL_MAX_POWER = 40` unchanged.
   - This raises torque for normal driving, heading hold, return-pass stop holds, and centering moves without risking hard slams during rolling stop-seeking.
   - *Alternative considered:* Separate power constant only for reverse heading hold — rejected as unnecessary complexity; `100` max power is also beneficial against tire scrub in forward driving and parked centering, and `GoToAbsolutePosition` already limits speed via `STEER_SPEED = 50`.

3. **Transition-Based Quantized Yaw-Rate Estimator & Deadband-Crossing Continuity (`src/driver/heading-hold.ts`, `src/core/constants.ts`)**
   - Raise `HEADING_HOLD_DERIVATIVE_TAU_SEC` from `0.15` to `0.25` and add `HEADING_HOLD_SETTLED_RATE_DEG_S = 3.0`.
   - Add controller fields `lastChangedErrorDeg`, `lastHeadingChangeMs`, and `outsideDeadband`, all reset in `engage()`, on initial reference lock, and in `reset()`.
   - When `errorDeg !== lastChangedErrorDeg`: compute `changeDtSec = (now - lastHeadingChangeMs) / 1000`, `instRate = (errorDeg - lastChangedErrorDeg) / changeDtSec`, and EMA-update `filteredErrorRateDegSec` with `alpha = changeDtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + changeDtSec)`, then store `lastChangedErrorDeg = errorDeg` and `lastHeadingChangeMs = now`.
   - When `errorDeg === lastChangedErrorDeg` (unchanged heading on pitch/roll/keepalive packets): compute `quietSec = (now - lastHeadingChangeMs) / 1000`. If `quietSec > 0`, let `bound = 1 / quietSec`; if `Math.abs(filteredErrorRateDegSec) > bound`, decay `filteredErrorRateDegSec` toward `Math.sign(filteredErrorRateDegSec) * bound` with `alpha = dtSec / (HEADING_HOLD_DERIVATIVE_TAU_SEC + dtSec)`. When `!outsideDeadband && absError <= HEADING_HOLD_DEADBAND_DEG`, decay toward `0` instead so settled jitter drains cleanly.
   - Set `outsideDeadband = true` whenever `absError > HEADING_HOLD_DEADBAND_DEG`. Clear `outsideDeadband = false` when `absError <= HEADING_HOLD_DEADBAND_DEG && Math.abs(filteredErrorRateDegSec) < HEADING_HOLD_SETTLED_RATE_DEG_S`.
   - Apply `dTerm = HEADING_HOLD_KD * filteredErrorRateDegSec` whenever `Math.abs(liveSpeedMps) >= HEADING_HOLD_MIN_SPEED_MPS && (absError > HEADING_HOLD_DEADBAND_DEG || outsideDeadband)`.
   - *Alternative considered:* Increasing `HEADING_HOLD_DEADBAND_DEG` — rejected because it degrades straight-line precision without fixing unchanged-heading derivative dropouts or mid-swing `D` zeroing.

4. **Non-Preempting Lag Guard in `VehicleDriver.stepHeadingHoldOnImu` (`src/driver/vehicle-driver.ts`, `src/core/constants.ts`)**
   - Add `HEADING_HOLD_LAG_GUARD_DEG = 4` and `HEADING_HOLD_PREEMPT_BACKOFF_DEG = 6`.
   - Before writing `targetPos` in `stepHeadingHoldOnImu()`, read `steerTel = this.telemetry.getPortTelemetry(this.vehicleProfile.steerPort)`.
   - If `this.headingHoldLastSentPos !== null && steerTel !== null`:
     - `lag = this.headingHoldLastSentPos - steerTel.angleDeg`
     - `desired = targetPos - steerTel.angleDeg`
     - Skip the write when `Math.abs(lag) > HEADING_HOLD_LAG_GUARD_DEG && desired * lag > 0 && Math.abs(desired) < Math.abs(lag) && Math.abs(targetPos - this.headingHoldLastSentPos) < HEADING_HOLD_PREEMPT_BACKOFF_DEG`.
   - Always send when steering is within `4°` of target, when `targetPos` pushes further in the same direction (`|desired| >= |lag|`), when pulling back by `>= 6°`, or when reversing across the current wheel angle (`desired * lag <= 0`).
   - *Alternative considered:* Suppressing all updates until `steerTel` reaches `lastSentPos` — rejected because a fast turn-around or overshoot needs large pull-backs and reversals to send immediately.

## Risks / Trade-offs

- **[Risk] Higher peak current draw or motor warmth at `STEER_MAX_POWER = 100`** → `GoToAbsolutePosition` runs only during active positioning in `DRIVING` and brief calibration holds/centering; `READY` still releases to silent passive braking after `250 ms` settle/stall.
- **[Risk] Holding `pass2.stopAngleDeg` slightly longer during Pass-2 return** → Keeps the stop locked cleanly against floor scrub; if steering calibration fails or times out, `stopMotorsOnFailure()` still brakes and cuts power to both motors.
- **[Risk] Existing unit tests asserting `STEER_MAX_POWER === 75` or Pass-2 pre-return centering** → Update `src/core/catalog.test.ts` (if asserted), `src/driver/calibration-braking.test.ts`, `src/driver/heading-hold.test.ts`, and `src/driver/vehicle-driver.test.ts` to match the new behavior and add `src/__integration__/reverse-heading-hold.test.ts`.
- **[Risk] Lag guard slightly delays tiny pull-backs during slow wheel motion** → Bounded to `< 6°` same-direction pull-backs while lag `> 4°`; once the wheels catch up within `4°` or the heading swings back strongly (`>= 6°` pull-back or reversal), updates send immediately.
