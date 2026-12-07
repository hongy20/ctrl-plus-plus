# Design

## Context

- `VehicleDriver` (`src/driver/vehicle-driver.ts`) already implements a 2-step `CALIBRATING` flow for empirical speed calibration via `SpeedCalibrationSession` (`src/driver/calibration.ts`), while steering calibration (`runSteeringCalibrationFlow`) previously homed, centered, saved, and returned to `READY` in one shot.
- `VehicleDriver.setSteering(angleNorm)` already maps `[-1, +1]` asymmetrically around `centerPos` toward `leftLimit` and `rightLimit`, scaled by `steeringClampRatio`. Keeping `leftLimit` and `rightLimit` fixed at the measured mechanical stops preserves full physical lock on both sides while allowing manual center adjustment.
- `eslint.config.js` enforces the same `UI -> src/session/*, src/core/*` import boundary on both `src/bench/**` and `src/components/**`. Placing reusable widgets in `src/components/` allows `BenchApp` to mount them immediately and `mobile-cockpit-ui` (`CalibrateTab`) to reuse them verbatim.

See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Unify Steering Calibration and 1m Speed Calibration under an identical, Cancel-free 2-step **Start -> Visual Adjust -> Save** lifecycle inside `CALIBRATING`.
- Eliminate any race between live steering trimming and driving (`setSpeed`, `setSteering`, `brake`) using the `CALIBRATING` state interlock while keeping `emergencyStop()` and `disconnect()` unblocked.
- Keep steering trim session-only with asymmetric fixed stops and safe bounds strictly inside `(leftLimit, rightLimit)`, paired with reusable pointer-captured `SteeringCalDial` and `SpeedCalRuler` components under `src/components/`.

**Non-Goals:**
- Persisting manual steering trim offsets across power cycles or auto-applying prior trim to future `startSteeringCalibration()` runs.
- Changing the steering auto-homing stall detection algorithm (`< 2°` chatter deadband and `STALL_HOLD_MS`).
- Building the full `CalibrateTab` view from `mobile-cockpit-ui` in this change.

## Decisions

1. **Unified 2-step `CALIBRATING` lifecycle (no Cancel buttons, no `setSpeed` race)**
   - *Decision*: Replace `runSteeringCalibrationFlow()` with `SteeringCalibrationSession` in `src/driver/calibration.ts`, mirroring `SpeedCalibrationSession`:
     - `startSteeringCalibration()` enters `CALIBRATING`, resets `isSteeringReady()` to `false`, arms the steering watchdog during the 2-pass stall homing routine, moves to `rawCenterPos = Math.round((leftLimit + rightLimit) / 2)`, disarms the watchdog, and **stays in `CALIBRATING`** with `completed: true` (without persisting to `HubProfile` yet).
     - `previewSteeringCenter(trimDeg)` runs in `CALIBRATING` after homing completes, commands `GoToAbsolutePosition` live, and updates only the pending session's `centerPos` in memory.
     - `saveSteeringCalibration(trimDeg?)` commits `{ leftLimit, rightLimit, centerPos }`, sets `isSteeringReady()` to `true`, clears the pending session, and returns to `READY`.
     - Remove `cancelSpeedCalibration()` and `Cancel Speed Cal` so Speed Cal uses the identical `Start -> SpeedCalRuler -> Save` lifecycle.
   - *Rationale*: Because `CALIBRATING` already blocks `setSpeed()`, `setSteering()`, `brake()`, `startSteeringCalibration()`, and `startSpeedCalibration()` in `ALLOWED_ACTIONS`, driving can never begin with wheels at an uncommitted trim angle, while `emergencyStop()` and `disconnect()` remain unblocked and clear both pending calibration sessions synchronously.
   - *Alternative*: Trimming inside `READY` with a separate `steeringTrimInFlight` interlock. Rejected to match the user's preference for a uniform 2-step `CALIBRATING` flow shared by both steering and speed calibration.

2. **Asymmetric fixed stops & polarity-aware bounds (`computeSteeringTrimBounds`)**
   - *Decision*: Keep `leftLimit` and `rightLimit` fixed at the auto-homed mechanical stops and adjust only `centerPos`, computing bounds via `computeSteeringTrimBounds(leftLimit, rightLimit, steeringClampRatio, steerPolarity)`:
     - `rawCenterPos = Math.round((leftLimit + rightLimit) / 2)`
     - `leftHalf = rawCenterPos - leftLimit`, `rightHalf = rightLimit - rawCenterPos`
     - `encMin = Math.max(leftLimit + 1, rawCenterPos - Math.floor(leftHalf * steeringClampRatio))`
     - `encMax = Math.min(rightLimit - 1, rawCenterPos + Math.floor(rightHalf * steeringClampRatio))`
     - For `steerPolarity === 1`: `minTrimDeg = encMin - rawCenterPos`, `maxTrimDeg = encMax - rawCenterPos`
     - For `steerPolarity === -1`: `minTrimDeg = rawCenterPos - encMax`, `maxTrimDeg = rawCenterPos - encMin`
     - `targetCenterPos = rawCenterPos + Math.round(trimDeg) * steerPolarity`
     - `getSteeringTrimState()` returns `null` unless a completed steering run awaits save in `CALIBRATING`, and always computes `trimDeg = (centerPos - rawCenterPos) * steerPolarity`.
   - *Rationale*: Preserves full measured physical lock on both sides while preventing `centerPos` from reaching or collapsing either clamped stop `(leftLimit, rightLimit)`. Anchoring `0°` on `rawCenterPos` ensures dial `0°` always corresponds to the auto-homed midpoint.

3. **Preview vs. Save serialization & locked `beforeCommit` guard**
   - *Decision*: Extend `commitHubCalibration(hubId, expectedEpoch, patch, onCommitted?, beforeCommit?)` in `src/core/storage.ts` so `applyCalibrationCommit()` invokes `beforeCommit?.()` **inside** `withHubLock` right after verifying `expectedEpoch` and immediately before `writeStoredProfile(updated)` and `onCommitted?.()`.
     - Inside `SteeringCalibrationSession`: track `saving: boolean` and `previewSeq: number`. `previewSteeringCenter(trimDeg)` rejects immediately if `!pending?.completed || pending.saving`, captures `seq = ++pending.previewSeq`, validates `trimDeg`, updates pending `centerPos`, and sends `encodeGoToAbsolutePosition(steerPort, targetCenterPos, STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)`. `saveSteeringCalibration(trimDeg?)` rejects if `!pending?.completed || pending.saving`, validates optional `trimDeg` (defaulting to current pending `centerPos`), sets `pending.saving = true` and bumps `++pending.previewSeq` synchronously, always sends `encodeGoToAbsolutePosition` to the final `centerPos` (serialized behind any earlier preview in the adapter's FIFO GATT queue), and commits `{ leftLimit, rightLimit, centerPos }` via `commitHubCalibration(..., beforeCommit)` where `beforeCommit` checks inside `withHubLock` that `this.pending === runState`, `state === 'CALIBRATING'`, `adapter.isConnected()`, `!disconnecting`, and `!lowBatteryCutoff`. On error before leaving `CALIBRATING`, `pending.saving` resets to `false` only if `this.pending === runState`.
     - `SpeedCalibrationSession.save()` uses the exact same locked `beforeCommit` guard inside `withHubLock`.
   - *Rationale*: Prevents a concurrent preview from racing save, guarantees the hardware steering motor receives the final saved `centerPos` even if an earlier preview failed or lagged, and ensures even a contended `navigator.locks` grant cannot commit a stale calibration after `emergencyStop()`, disconnect, or epoch rotation.

4. **Hub epoch invalidation without Cancel**
   - *Decision*: In `VehicleDriver.attachEpochListener(hubId)`, when `onHubCalibrationEpochChange` fires (triggered by `Reset Cal`, `forgetHub`, preset switch, or `tireDiameterMm` change), abort and clear any pending `SteeringCalibrationSession` or `SpeedCalibrationSession` run (stopping the active calibration motor if mid-pass, disarming watchdog) and, if `state === 'CALIBRATING'` while connected and `!disconnecting`, transition back to `READY`. Also wire epoch cancellation inside `SteeringCalibrationSession.start()` / `SpeedCalibrationSession.start()`.
   - *Rationale*: With `Cancel` buttons removed, `Reset Cal` (and parameter changes like `tireDiameterMm` or preset switch) must cleanly unlock the driver back to `READY` so the UI is never trapped in `CALIBRATING`.

5. **Speed Ruler (`0.80 m .. 1.20 m`) + exact `kCal` preview**
   - *Decision*: Center `SpeedCalRuler` on `SPEED_CAL_TARGET_METERS = 1.0` with `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` (`0.80 m .. 1.20 m`) and `SPEED_CAL_RULER_STEP_METERS = 0.01` (`1 cm`), paired with `-1 cm` / `+1 cm` / `1.00 m` buttons and a compact numeric `<input type="number">` fallback (`> 0`). Expose `session.calibration.getSpeedTheoreticalMeters()` (returning the bound run's `theoreticalMeters` while pending/completed, or the active profile's theoretical 1 m distance otherwise) so live `kCal` preview matches `saveSpeedCalibration()`'s exact denominator (`computeTheoreticalMeters`).
   - *Rationale*: A `±0.20 m` window gives ~`8–10 px/cm` touch precision on mobile screens instead of cramping `0.50–1.50 m`, while the numeric fallback handles rare outliers.

6. **Top-arc clock dial geometry (`±60°`) + `createLatestCoalescer` + optimistic drag state**
   - *Decision*: Render `SteeringCalDial` as a top-centered SVG clock arc (`-60°` at ~10 o'clock to `+60°` at ~2 o'clock around `0°` at 12 o'clock). Map pointer coordinates via `Math.atan2(dx, -dy)` clamped to `[-60°, +60°]`, scaling the negative half proportionally to `[minTrimDeg, 0]` and the positive half to `[0, maxTrimDeg]` so `0°` always sits straight up at 12 o'clock even when `[minTrimDeg, maxTrimDeg]` differs by `1°`. Guard pointer capture with `el.setPointerCapture?.(e.pointerId)` for `jsdom` compatibility. Track an optimistic `dragTrimDeg` locally during active drags (syncing back to `trimDeg` on settle/error), and dispatch live `onChange` calls through `createLatestCoalescer` (max 1 in-flight write, latest-wins queue, duplicate suppression, `cancel()` on exiting `CALIBRATING` and before invoking `saveSteering()`).
   - *Rationale*: Magnifies fine center-trim angles into a comfortable thumb arc while keeping `0°` anchored at 12 o'clock and preventing WebBLE GATT queue saturation during fast drags.

7. **Reusability across `BenchApp` and future `mobile-cockpit-ui`**
   - *Decision*: Keep `SpeedCalRuler` and `SteeringCalDial` as pure controlled components in `src/components/` (`valueMeters`, `theoreticalMeters`, `disabled`, `onChange` on `SpeedCalRuler`; `trimDeg`, `minTrimDeg`, `maxTrimDeg`, `leftLimit`, `centerPos`, `rightLimit`, `disabled`, `onChange` on `SteeringCalDial`) without internal Save/Cancel buttons; host views (`BenchApp`, future `CalibrateTab`) render `Save Steering Cal` and `Save Speed Cal` alongside them.
   - *Rationale*: Both `BenchApp` and future `CalibrateTab` pass state from `VehicleSession` with zero layout coupling.

## Risks / Trade-offs

- **[Changing `steeringClampRatio` mid-calibration after a large preview trim]** → If `updateHubParameters({ steeringClampRatio })` tightens clamp bounds below a previously previewed `centerPos` while in `CALIBRATING`, `getSteeringTrimState().trimDeg` continues reporting the actual signed offset `(centerPos - rawCenterPos) * steerPolarity` without mutating the pending `centerPos`, while `SteeringCalDial` clamps only the visual knob position to `[minTrimDeg, maxTrimDeg]` and subsequent `previewSteeringCenter()` / `saveSteeringCalibration(trimDeg)` calls validate against the tightened bounds. Documented in unit tests.
- **[Removing `cancelSpeedCalibration` and `Cancel` buttons]** → Users cannot exit an in-progress calibration via a dedicated Cancel button; instead `E-STOP` -> `Resume`, `Reset Cal`, or `Disconnect` safely aborts and returns to `READY` / `DISCONNECTED`. Keeps UI minimal and uniform across steering and speed calibration.
- **[`mobile-cockpit-ui` is an in-flight sibling change]** → Its `hub-setup-views` spec, `design.md`, and `tasks.md` (`CalibrateTab`) still reference `runSteeringCalibration`, `Cancel Run`, and numeric `<input>`; reconcile them to the Cancel-free 2-step flow using `SteeringCalDial`, `SpeedCalRuler`, and `createLatestCoalescer` before applying `mobile-cockpit-ui` (captured in `tasks.md` follow-up).
