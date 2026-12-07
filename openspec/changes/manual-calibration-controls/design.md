# Design

## Context

- `VehicleDriver` (`src/driver/vehicle-driver.ts`) already supports empirical speed calibration via `SpeedCalibrationSession` (`src/driver/calibration.ts`) and asymmetric steering mapping (`setSteering(angleNorm)` maps `[-1, +1]` asymmetrically around `centerPos` toward `leftLimit` and `rightLimit`, scaled by `steeringClampRatio`).
- `runSteeringCalibrationFlow()` saves `{ leftLimit, rightLimit, centerPos }` with `centerPos = Math.round((leftLimit + rightLimit) / 2)`. Because `HubProfile.steering` limits stay fixed at the auto-homed mechanical stops unless re-homed, `rawCenterPos` is always recoverable directly from `leftLimit` and `rightLimit` without adding new persisted schema fields.
- `VehicleDriver.refreshHubProfile()` reloads `HubProfile` from storage whenever LED color or parameters are edited via `session.hub`, so live trim changes must also commit to `HubProfile` under the per-hub lock rather than living solely in memory.
- `eslint.config.js` enforces the same `UI -> src/session/*, src/core/*` import boundary on both `src/bench/**` and `src/components/**`. Placing reusable widgets in `src/components/` allows `BenchApp` to mount them immediately and `mobile-cockpit-ui` (`CalibrateTab`) to reuse them verbatim.

See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Allow immediate, Save/Cancel-free live steering center adjustment in `READY` after auto-homing, bounded safely inside the hub's clamped left/right steering range with asymmetric fixed stops.
- Keep steering center trim strictly session-only so the next auto-homing run or BLE reconnect re-centers cleanly from fresh mechanical stops.
- Provide tactile, phone-friendly, pointer-captured `SpeedCalRuler` and `SteeringCalDial` components under `src/components/` driven purely through `VehicleSession` and `src/core/*`.

**Non-Goals:**
- Persisting manual steering trim offsets across power cycles or auto-applying prior trim to future `runSteeringCalibration()` runs.
- Changing the steering auto-homing stall detection algorithm (`runSteeringCalibrationFlow`).
- Building the full `CalibrateTab` view from `mobile-cockpit-ui` in this change.

## Decisions

1. **Asymmetric fixed stops & polarity-aware bounds (`computeSteeringTrimBounds`)**
   - *Decision*: Keep `leftLimit` and `rightLimit` fixed at the auto-homed mechanical stops and adjust only `centerPos`, computing bounds in a pure helper `computeSteeringTrimBounds(leftLimit, rightLimit, steeringClampRatio, steerPolarity)`:
     - `rawCenterPos = Math.round((leftLimit + rightLimit) / 2)`
     - `leftHalf = rawCenterPos - leftLimit`, `rightHalf = rightLimit - rawCenterPos`
     - `encMin = Math.max(leftLimit + 1, rawCenterPos - Math.floor(leftHalf * steeringClampRatio))`
     - `encMax = Math.min(rightLimit - 1, rawCenterPos + Math.floor(rightHalf * steeringClampRatio))`
     - For `steerPolarity === 1`: `minTrimDeg = encMin - rawCenterPos`, `maxTrimDeg = encMax - rawCenterPos`
     - For `steerPolarity === -1`: `minTrimDeg = rawCenterPos - encMax`, `maxTrimDeg = rawCenterPos - encMin`
     - `targetCenterPos = rawCenterPos + Math.round(trimDeg) * steerPolarity`
   - *Rationale*: Preserves full measured physical lock on both sides while ensuring `centerPos` never reaches/passes the clamped steering limits or collapses either steering half-span (`(leftLimit, rightLimit)` strictly maintained). Because `rawCenterPos` depends only on `leftLimit` and `rightLimit`, `0°` on the dial always denotes the auto-homed midpoint even after trimming.
   - *Alternative*: Symmetric shrinking around a shifted center (`halfSpan = min(center - left, right - center)`). Rejected per user choice so full mechanical travel in both directions stays intact.

2. **Immediate live apply with storage commit + race protection**
   - *Decision*: Extend `commitHubCalibration(hubId, expectedEpoch, patch, onCommitted?, beforeCommit?)` in `src/core/storage.ts` so `applyCalibrationCommit()` invokes `beforeCommit?.()` **inside** `withHubLock` immediately after checking `expectedEpoch` and immediately before `writeStoredProfile(updated)` and `onCommitted?.()`. `VehicleDriver.setSteeringCenterTrim(trimDeg)` validates `READY`, active connection, `!this.disconnecting`, `isSteeringReady()`, and `trimDeg` within `[minTrimDeg, maxTrimDeg]`, captures `cmdEpoch = this.commandEpoch`, `trimSeq = ++this.steeringTrimSeq`, and `expectedEpoch = getHubCalibrationEpoch(hubId)`, sends `encodeGoToAbsolutePosition(steerPort, targetCenterPos, STEER_SPEED, STEER_MAX_POWER, STEER_END_STATE, 0)`, and then calls `commitHubCalibration(hubId, expectedEpoch, { leftLimit, rightLimit, centerPos }, onCommitted, beforeCommit)` where `beforeCommit` re-checks `this.state === 'READY'`, `this.steeringReady`, `!this.disconnecting`, `this.adapter.isConnected()`, `this.commandEpoch === cmdEpoch`, and `this.steeringTrimSeq === trimSeq` inside the lock (throwing to abort without writing or invoking `onCommitted` if stale/superseded; any pre-call check is only a fast path, never the race guard). Re-running `runSteeringCalibration()` overwrites `centerPos` with `(leftLimit + rightLimit) / 2`, and `connect()` resets `steeringReady = false`, keeping trim session-only.
   - *Rationale*: Eliminates Save/Cancel buttons while ensuring even a contended `navigator.locks` grant cannot allow a stale async trim to overwrite `centerPos` after `emergencyStop()`, disconnect, profile reset, or a newer trim drag, and prevents `refreshHubProfile()` (e.g., on LED change) from wiping the active trim.
   - *Alternative*: Keeping trim strictly in `VehicleDriver` RAM without committing `centerPos`. Rejected because `refreshHubProfile()` reloads `HubProfile` from `localStorage` and would clobber the trimmed center.

3. **Speed Ruler window (`0.80 m .. 1.20 m`) + exact `kCal` preview**
   - *Decision*: Center `SpeedCalRuler` on `SPEED_CAL_TARGET_METERS = 1.0` with `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` (`0.80 m .. 1.20 m`) and `SPEED_CAL_RULER_STEP_METERS = 0.01` (`1 cm`), paired with `-1 cm` / `+1 cm` / `1.00 m` buttons and a compact numeric `<input type="number">` fallback (`> 0`). Expose `session.calibration.getSpeedTheoreticalMeters()` (returning the bound run's `theoreticalMeters` while pending/completed, or the active profile's theoretical 1 m distance otherwise) so live `kCal` preview matches `saveSpeedCalibration()`'s exact denominator (`computeTheoreticalMeters`).
   - *Rationale*: A `±0.20 m` span gives roughly `8–10 px/cm` touch precision on mobile screens instead of cramming a `1.00 m` span onto a phone width, while the numeric fallback covers rare extreme outliers without blocking out-of-range saves.

4. **Top-arc clock dial geometry (`±60°` visual sector) + `createLatestCoalescer` + optimistic drag state**
   - *Decision*: Render `SteeringCalDial` as a top-centered SVG clock arc (`-60°` at ~10 o'clock to `+60°` at ~2 o'clock around `0°` at 12 o'clock). Map pointer coordinates via `Math.atan2(dx, -dy)` clamped to `[-60°, +60°]`, scaling the negative half proportionally to `[minTrimDeg, 0]` and the positive half to `[0, maxTrimDeg]` so `0°` always sits straight up at 12 o'clock even when `[minTrimDeg, maxTrimDeg]` differs by `1°`. Guard pointer capture with `el.setPointerCapture?.(e.pointerId)` for `jsdom` compatibility. Track an optimistic `dragTrimDeg` locally during active drags (syncing back to the committed `trimDeg` prop on settle/error), and dispatch live `onChange` calls through `createLatestCoalescer` (max 1 in-flight write, latest-wins queue, duplicate suppression, `cancel()` on exiting `READY`).
   - *Rationale*: Magnifies small center-trim angles into a comfortable thumb arc while keeping `0°` anchored at 12 o'clock and preventing BLE GATT queue saturation during fast drags.

5. **Reusability across `BenchApp` and future `mobile-cockpit-ui`**
   - *Decision*: Keep `SpeedCalRuler` and `SteeringCalDial` as pure controlled components in `src/components/` driven by props (`valueMeters`, `theoreticalMeters`, `disabled`, `onChange` on `SpeedCalRuler`; `trimDeg`, `minTrimDeg`, `maxTrimDeg`, `leftLimit`, `centerPos`, `rightLimit`, `disabled`, `onChange` on `SteeringCalDial`).
   - *Rationale*: Both `BenchApp` and future `CalibrateTab` pass state from `VehicleSession` with zero duplication or coupling to tab layout.

## Risks / Trade-offs

- **[Accidental brush on live dial shifts steering center]** → Mitigated by gating `SteeringCalDial` strictly to `READY` (`canAdjustSteeringCenter` disables it while `DRIVING` or `CALIBRATING`) and providing an always-visible `0°` Reset button right beside `-1°` / `+1°`.
- **[Changing `steeringClampRatio` mid-session after a large trim]** → If `updateHubParameters({ steeringClampRatio })` tightens clamp bounds below an already-trimmed `centerPos`, `getSteeringTrimState().trimDeg` continues reporting the actual signed offset `(centerPos - rawCenterPos) * steerPolarity` without modifying `centerPos`, while `SteeringCalDial` clamps only the visual knob position to `[minTrimDeg, maxTrimDeg]` and subsequent `setSteeringCenterTrim()` commands validate against the tightened `[minTrimDeg, maxTrimDeg]`. Documented in unit tests.
- **[`mobile-cockpit-ui` is an in-flight sibling change]** → Its `CalibrateTab` task/spec must be reconciled before application so it mounts `SpeedCalRuler`, `SteeringCalDial`, and `createLatestCoalescer` instead of a duplicate `<input>` / button form (captured in `tasks.md` follow-up).
