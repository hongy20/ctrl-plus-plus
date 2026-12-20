# Tasks

## 1. Driver Constants & Target Hold Logic

- [x] 1.1 Add `STEER_TARGET_TOLERANCE_DEG = 1` and `STEER_CORRECTION_MIN_INTERVAL_MS = 150` in `src/core/constants.ts`, and track `lastSteerTargetPos` / `lastSteerCorrectionAt` in `src/driver/vehicle-driver.ts` at every steering `encodeGoToAbsolutePosition` write (`setSteering`, U-turn `sendSteer`, heading hold engage/step, and post-stop recenter), clearing them whenever `sessionSteering` resets. Verify with `npm run build`.
- [x] 1.2 Suppress stall-settle passive-brake release while in `DRIVING` by restricting `armSteerSettleRelease()` and its `isStillValid()` guard to `READY`, canceling any pending release on entry to `DRIVING`, and keeping settle release armed on `DRIVING -> READY` transitions (clean stop, brake to stop, stall `Blocked`, U-turn end, and post-stop recenter). Verify unit assertions pass for both `READY` release and `DRIVING` hold.
- [x] 1.3 Implement the telemetry-driven `DRIVING` steering correction loop in `src/driver/vehicle-driver.ts` (plus a one-shot check on `READY -> DRIVING` entry): when `|angleDeg - lastSteerTargetPos| > STEER_TARGET_TOLERANCE_DEG`, re-send the same target via `sendOrdinary` at most once every `STEER_CORRECTION_MIN_INTERVAL_MS`, keeping heading hold's latest written target authoritative when engaged, and disabling corrections in `READY`, `CALIBRATING`, `EMERGENCY_STOP`, `DISCONNECTED`, low-battery cutoff, or while disconnecting.

## 2. Unit & Integration Tests

- [x] 2.1 Update/add co-located unit tests in `src/driver/vehicle-driver.test.ts` and `src/driver/steering-release.test.ts` covering every new and modified scenario in `specs/vehicle-driver/spec.md` (`READY` release keeps target, `DRIVING` suppresses release, parked miss/stall re-send on drive, `±1°` reached no-op, `3°` drift re-send, `150 ms` rate limit, heading hold target precedence, clean stop `DRIVING -> READY` release, safety/non-driving suppression, and target clear on calibration reset).
- [x] 2.2 Add an integration regression in `src/__integration__/steering-target-hold.test.ts` replaying the issue #57 trace pattern against `MockHubAdapter` (parked `-0.5 -> -7°` settling at `-9°` and `+0.5 -> +27°` stalling at `8°`, releasing in `READY`, then starting `DRIVING` and asserting the remembered target is re-sent without overshoot-and-return).

## 3. Verification

- [x] 3.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`, confirming zero validation, lint, or type errors and passing tests/build.
- [x] 3.2 Run a physical LEGO Technic `42124` bench check: press parked `-100%`, `-50%`, `0%`, `+50%`, `+100%` steering then drive forward and in reverse; confirm wheels recover toward each target while rolling, verify heading hold settles quickly without left-right oscillation, and record whether the hub's internal position window ignores repeated `GoToAbsolutePosition` writes for a `2°` miss.

## 4. Heading Hold PID Damping & Non-Interrupting Corrections

- [x] 4.1 Raise `STEER_SPEED` to `50`, soften `HEADING_HOLD_KI` to `0.008`, add `HEADING_HOLD_KD = 0.015` and `HEADING_HOLD_DERIVATIVE_TAU_SEC = 0.15` in `src/core/constants.ts`, and implement EMA-filtered derivative damping plus saturation anti-windup in `src/driver/heading-hold.ts`.
- [x] 4.2 Skip `steer:correct` in `src/driver/vehicle-driver.ts` while `headingHold.isEngaged()` or while steering is actively moving closer to `target` by `>= STEER_STALL_MOTION_MIN_DEG` (tracking `lastSteerObservedDeg` and `lastSteerProgressAt`).
- [x] 4.3 Update/add tests in `src/driver/heading-hold.test.ts`, `src/driver/vehicle-driver.test.ts`, and `src/__integration__/steering-target-hold.test.ts`, then run `openspec validate --all --strict && npm run lint && npm test && npm run build`.
