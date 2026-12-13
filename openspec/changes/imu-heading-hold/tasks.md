# Tasks

## 1. Constants and controller

- [ ] 1.1 Add the `HEADING_HOLD_*` tuning constants from `design.md` to `src/core/constants.ts`; verify `npm run lint` passes.
- [ ] 1.2 Implement the pure `HeadingHoldController` (`engage`, `update`, `reset`) in `src/driver/heading-hold.ts`: settle window, reference capture, deadband, PI with direction sign, anti-windup, minimum-speed gating, stale-IMU `null`, and a `diverging` guard. Verify with `src/driver/heading-hold.test.ts`, which covers forward and reverse sign, integral convergence, no wind-up at standstill, and the stale-IMU and settle behaviour.
- [ ] 1.3 Switch post-homing calibration steering positioning to `STEER_MAX_POWER` (fallback centre, roll-trim re-centring, final centre in `calibration.ts`; speed-cal centring in `vehicle-driver.ts`), keeping homing `StartSpeed` at `STEER_CAL_MAX_POWER`. Verify with updated `calibration-braking.test.ts` / `vehicle-driver.test.ts` assertions on the encoded power bytes.

## 2. Driver integration

- [ ] 2.1 Extract a `computeSteerTarget(norm)` helper from `setSteering` without changing its output. Verify the existing `vehicle-driver.test.ts` steering-mapping tests still pass unchanged.
- [ ] 2.2 Wire the controller into `VehicleDriver`: track the user's steering norm and the steering command epoch; engage on centred steering plus a non-zero speed in `DRIVING` plus fresh IMU, and re-engage on a direction change or steering returning to centre; run on each IMU frame; send rate-limited, minimum-step `GoToAbsolutePosition` corrections. Verify with new `vehicle-driver.test.ts` cases for engagement, the reverse sign, and write rate limiting.
- [ ] 2.3 Implement disengagement for: user steering outside the deadband, stop or brake hold, stale IMU, disable, emergency stop, low-battery cutoff, drive-stall stop, disconnect, `CALIBRATING`, and epoch change. Send the single `centerPos` write only for stop, stale-IMU and disable. Verify in `vehicle-driver.test.ts` that no heading-hold write lands after an override (including the in-flight epoch race).
- [ ] 2.4 Record `HeadingHold` engage and disengage `state` debug entries (reference, direction, reason). Verify in tests that read the logger.

## 3. Session and Bench UI

- [ ] 3.1 Add `session.drive.setHeadingHoldEnabled`, `isHeadingHoldEnabled` (session-scoped, on by default) and `getHeadingHoldStatus`, with change notifications, to `src/session/vehicle-session.ts`. Verify in `vehicle-session.test.ts`.
- [ ] 3.2 Add a `Heading Hold` toggle and an active readout (reference, error °, correction %) to `src/bench/BenchApp.tsx` without shifting the layout, keeping to the ESLint UI boundary. Verify in `BenchApp.test.tsx`.

## 4. Integration regression

- [ ] 4.1 Add a `src/__integration__/` scenario based on the drift pattern in the 2026-12-08 bench trace (steering encoder steady at `centerPos`, IMU yaw drifting counter-clockwise while driving forward at `0.72 m/s`). Assert that heading hold sends clockwise corrections, re-engages with the opposite sign when reversing, and returns to `centerPos` after braking. Store any trace fixture with `meta.hubId` removed.

## 5. Verification

- [ ] 5.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build` with zero errors and at least 80% coverage.
- [ ] 5.2 On the physical `42124` floor bench: first confirm the sign (steer `+0.3` forward produces increasing, clockwise `headingDeg`). Then, after `Steer 0%` from full left and from full right, drive about 1.5 m forward and about 1.5 m backward with the hold on and off. Record the heading drift for each run (target under 5°), tune the `HEADING_HOLD_*` gains if needed, and save the debug JSON traces.

## Workflow follow-up

- Reconcile `autonomous-u-turn` so an active maneuver suspends heading hold (or disengages it with reason `maneuver`) before applying that change.
- Archive this change once it is verified and reviewed.
