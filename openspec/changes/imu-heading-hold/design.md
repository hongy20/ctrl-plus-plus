# Design

## Context

- `setSteering(angleNorm)` (`src/driver/vehicle-driver.ts`) maps the user's command onto the calibrated `[leftLimit, centerPos, rightLimit]` range and sends one `GoToAbsolutePosition` with `STEER_END_STATE = 127` (hold). There is no closed loop after that.
- `TelemetryManager` already unwraps Hub IMU yaw into a continuous, clockwise-positive `headingDeg` with an `updatedAt` timestamp. Frames arrive about every 45 ms, about 22 Hz (`HUB_IMU_DELTA_DEG = 1`).
- Evidence from the 2026-12-08 `42124` trace (see `proposal.md` - Why): the steering encoder holds within 1° of its target, yet the body yaws about 39° over 1.6 m. The drift starts within about 0.5 s of moving and is not linear: it first goes 13° one way, then about 52° the other way. That is consistent with the wheels moving within linkage play as load builds. Position-only fixes (sending the command again, waiting for the encoder) therefore cannot help.
- Drive commands already send `StartSpeed` and brake ramps write at `BRAKE_TICK_HZ = 20`, so steering writes need rate limiting to keep the ordinary GATT queue healthy.

## Goals / Non-Goals

**Goals:**
- Keep straight-line runs (forward and reverse) within a few degrees of the starting heading, using the IMU, without the user doing anything.
- Make the hold invisible when it is not needed: when inactive, a centred command still means exactly `centerPos`.
- Keep every existing safety override synchronous and authoritative over the hold.

**Non-Goals:**
- Holding a heading while the user steers (curve-rate control or yaw-rate steering). The hold only works when steering is centred.
- Learning or persisting a per-direction steering bias across runs or sessions. Linkage play makes the bias depend on the previous steering direction, so a remembered value can be wrong.
- Changing steering calibration, `centerPos`, or the IMU trim in `runSteeringCalibration()`.
- Correcting the lateral offset already built up (the path stays parallel, not on the original line).

## Decisions

1. **Close the loop on IMU yaw instead of the steering encoder.**
   - *Decision*: Correct the steering target based on body heading error.
   - *Alternatives*: (a) Send the steering command again, or push harder (`STEER_MAX_POWER`) until the encoder reaches `centerPos`. Rejected: the trace shows the encoder already at target. (b) Add a fixed per-direction offset. Rejected: the play flips with load and with the previous steering direction.

2. **Pure `HeadingHoldController` in `src/driver/heading-hold.ts`, owned by `VehicleDriver`.**
   - *Decision*: A side-effect-free class with three methods: `engage(now, directionSign)`; `update(now, headingDeg, imuUpdatedAt, liveSpeedMps)`, which returns `{ correctionNorm } | null` while settling or with no fresh IMU data; and `reset()`. `VehicleDriver` decides when to engage or disengage, maps `correctionNorm` through a shared `computeSteerTarget(norm)` helper taken out of `setSteering`, and does the rate limiting and writes.
   - *Rationale*: The controller can be unit tested with synthetic heading sequences. It follows the existing `drive-stall.ts` / `braking.ts` split.

3. **PI control in normalized steering units, with the sign set by direction.**
   - *Decision*: `correctionNorm = clamp(dir * (KP * e + KI * I), ±MAX)`, where `e = ref - heading` (clockwise positive) and `dir = sign(commandedSpeed)`. Positive norm means steer right, which is clockwise yaw when moving forward. When reversing, the same wheel angle rotates the body the other way, hence `dir`. Working in norm units reuses the `steerPolarity` / clamp-ratio mapping and keeps the gains independent of the vehicle.
   - *Integral*: accumulates only while `|liveSpeed| >= HEADING_HOLD_MIN_SPEED_MPS` (so no wind-up at standstill or during a stall). It is clamped so `|KI * I| <= MAX` and reset on every engagement.
   - *Alternative*: Pure P control. Rejected: linkage play is a persistent bias that P alone leaves as a steady error.

4. **Engagement triggers, settle window and reference capture.**
   - *Decision*: Engage on: start from standstill, a change of commanded direction, user steering returning inside the deadband while `DRIVING`, or IMU data becoming fresh again. Record the reference after `HEADING_HOLD_SETTLE_MS` so the yaw left over from a just-finished turn does not get locked in as the reference. With the 2 s drive ramp, the vehicle barely moves during the settle window from standstill.
   - *Trigger on IMU frames*: the controller runs on each fresh IMU frame (`TelemetryManager` notification), not on a separate timer, so it never acts on stale data.

5. **Write discipline and override safety.**
   - *Decision*: Heading-hold writes go through `sendOrdinary` with their own `steerCommandEpoch`, which every user `setSteering`, emergency stop, disconnect, calibration and epoch change advances. After awaiting, a write whose epoch is stale is dropped from state. Send only when the target moves at least `HEADING_HOLD_MIN_STEP_DEG` and at least `1000 / HEADING_HOLD_MAX_HZ` ms have passed since the last hold write. When the hold disengages because of a stop or because it was disabled, one write to `centerPos` is sent, unless the disengage was caused by a user steering command or a safety path (emergency stop or disconnect already coast the steering).

6. **Initial tuning constants (`src/core/constants.ts`), to be tuned on the `42124` bench.**

   | Constant | Initial value |
   | --- | --- |
   | `HEADING_HOLD_STEER_DEADBAND` | `0.05` (norm) |
   | `HEADING_HOLD_KP` | `0.03` norm/° (10° → 0.3) |
   | `HEADING_HOLD_KI` | `0.02` norm/(°·s) |
   | `HEADING_HOLD_MAX_CORRECTION_NORM` | `0.5` |
   | `HEADING_HOLD_DEADBAND_DEG` | `1.0` |
   | `HEADING_HOLD_MIN_SPEED_MPS` | `0.05` |
   | `HEADING_HOLD_SETTLE_MS` | `300` |
   | `HEADING_HOLD_IMU_STALE_MS` | `300` |
   | `HEADING_HOLD_MIN_STEP_DEG` | `2` |
   | `HEADING_HOLD_MAX_HZ` | `10` |

7. **Calibration positions steering with the driving hold power.**
   - *Decision*: In `calibration.ts` (fallback centre, `moveSteerAndWait` roll-trim re-centring, final centre) and in the speed-cal `moveSteerAndWait` in `vehicle-driver.ts`, pass `STEER_MAX_POWER` instead of `STEER_CAL_MAX_POWER`, keeping `STEER_CAL_SPEED`. The homing `StartSpeed` stop-seeking pushes keep `STEER_CAL_MAX_POWER`, so pushing against the end stops stays gentle.
   - *Rationale*: The 2026-12-12 floor trace shows the power-40 hold stopped short (`11` vs `7`) and was pushed `10 → 1` while rolling. The trimmed `centerPos` was therefore measured under different steering stiffness than runtime (`75`). Matching the hold makes the trim result valid for driving, and gives heading hold a better starting point.
   - *Alternative*: Raise `STEER_CAL_MAX_POWER` for everything. Rejected: homing would then push the stops harder for no benefit, and the homing traces (same limits lifted and on the floor) show the stop seek already works.

8. **Session API, debug logging, and Bench UI integration.**
   - *Session API (`VehicleSession`)*: `session.drive` exposes `setHeadingHoldEnabled(enabled)`, `isHeadingHoldEnabled()`, and `getHeadingHoldStatus()`, returning `{ active, referenceHeadingDeg, errorDeg, correctionNorm }` while active and `null` otherwise. Heading hold is enabled by default per session (volatile, never persisted to the Hub) and notifies subscribers when its state changes.
   - *Debug logging (`DebugLogger`)*: Records a `state` entry tagged `HeadingHold` on each engage (with reference heading and direction) and each disengage (with reason such as `'disabled'`, `'user_steer'`, `'stopped'`, `'stale_imu'`, `'diverging'`, `'emergency_stop'`).
   - *Bench UI (`BenchApp`)*: Renders a `Heading Hold` toggle bound to `session.drive.setHeadingHoldEnabled(...)` and a reserved readout showing reference heading, error (°), and correction (%) when active without shifting layout.

## Risks / Trade-offs

- **[Wrong `imuYawPolarity` or steering sign makes the loop push the drift further]** → Bench verification of the sign comes first (task 5.x). An integration test covers the sign convention. A runaway guard disengages with reason `diverging` if `|error|` keeps growing past `3 × HEADING_HOLD_MAX_CORRECTION_NORM / HEADING_HOLD_KP` degrees while the correction is saturated.
- **[Linkage play adds dead time, so a high gain oscillates]** → Conservative P, slow I, a 2° minimum step and a 10 Hz cap. The gains are named constants tuned against bench traces.
- **[Extra BLE steering writes compete with drive and brake writes]** → Rate limit, minimum step, and use of the ordinary queue, where emergency writes still take priority.
- **[Low-speed yaw is small and noisy (1° IMU resolution)]** → Deadband, plus a minimum speed before the integral term runs.
- **[Sibling `autonomous-u-turn` drives steering itself]** → That change must suspend the hold while a maneuver is active. Noted as a workflow follow-up.

## Open Questions

- Final gain and limit values come from bench tuning (task 5.2). They do not change the specs or the structure.
