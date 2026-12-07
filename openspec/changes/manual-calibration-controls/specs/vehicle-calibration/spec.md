# Spec Delta

## MODIFIED Requirements

### Requirement: Steering auto-homing calibration
`startSteeringCalibration()` SHALL require `state === 'READY'`, capture hub epoch, enter `CALIBRATING`, reset `isSteeringReady()` false, drive both ways at `STEER_CAL_SPEED` / `STEER_CAL_MAX_POWER` until stall (`< 2°` chatter for `STALL_HOLD_MS`) or `CALIBRATION_STALL_TIMEOUT_MS`, validate `span >= MIN_STEER_SPAN_DEG`, move to `rawCenterPos`, disarm watchdog, and remain in `CALIBRATING` awaiting save.

#### Scenario: Successful steering calibration computes center and persists limits
- **WHEN** `startSteeringCalibration()` detects left stall at `-110` and right stall at `+90`
- **THEN** it computes `rawCenterPos = -10`, commands `GoToAbsolutePosition` to `-10`, disarms the watchdog, keeps `isSteeringReady()` false, and remains in `CALIBRATING` until `saveSteeringCalibration()` commits `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }`, sets `isSteeringReady()` to `true`, and transitions to `READY`

#### Scenario: Steering calibration detects stall despite ±1° mechanical stop chatter
- **WHEN** the steering motor hits a mechanical stop at `-33°` and alternates `-32° ↔ -33°` every ~45 ms with noisy velocity spikes
- **THEN** calibration detects the stall within `STALL_HOLD_MS` (+ polling interval) without waiting for `CALIBRATION_STALL_TIMEOUT_MS`, reverses for pass 2, and completes homing normally

#### Scenario: Steering calibration rejects stale completion after profile reset or forget
- **WHEN** `resetHubCalibration()`, `forgetHub()`, or a preset change advances the hub calibration epoch while `startSteeringCalibration()` is running
- **THEN** steering calibration stops without marking homing complete or setting `isSteeringReady()` to `true`, returns connected `CALIBRATING` to `READY`, and rejects

#### Scenario: Steering calibration rejects while driving
- **WHEN** `startSteeringCalibration()` is invoked while `getState() === 'DRIVING'`
- **THEN** the call rejects without stopping the active drive or switching the watchdog away from drive telemetry

#### Scenario: Steering calibration times out if no stall occurs
- **WHEN** the steering motor fails to stall within `CALIBRATION_STALL_TIMEOUT_MS`
- **THEN** the driver stops the steering motor, aborts calibration, rejects the promise, returns to `READY`, and leaves stored calibration unchanged

#### Scenario: Steering calibration rejects zero-span mechanical jam
- **WHEN** `Math.abs(rightLimit - leftLimit) < MIN_STEER_SPAN_DEG`
- **THEN** calibration fails without overwriting stored limits and restores `READY` (or `EMERGENCY_STOP` on fault)

## REMOVED Requirements

### Requirement: Save or cancel empirical speed calibration
**Reason**: Removed `cancelSpeedCalibration()` and replaced with Cancel-free `Save empirical speed calibration` so both Steering Calibration and 1m Speed Calibration share the identical Start -> Visual Adjust -> Save flow in `CALIBRATING`.
**Migration**: Use `saveSpeedCalibration(measuredMeters)` to commit `kCal`, or use `emergencyStop()`, `disconnect()`, or calibration epoch rotation (`resetHubCalibration()`, `forgetHub()`, preset or tire-diameter updates) to clear pending runs.

## ADDED Requirements

### Requirement: Save empirical speed calibration
`saveSpeedCalibration(measuredMeters)` SHALL require connected `CALIBRATING`, completed speed run, finite `measuredMeters > 0`, and matching `tireDiameterMm`, validating epoch and locked `beforeCommit` inside `withHubLock` before saving `kCal` and returning `READY`. `emergencyStop()`, disconnect, and epoch rotations clear pending runs (epoch rotation returns connected `CALIBRATING` to `READY`).

#### Scenario: Completed speed calibration run saves empirical kCal
- **WHEN** `startSpeedCalibration()` completes its target encoder travel and `saveSpeedCalibration(1.08)` is called
- **THEN** `kCal` is updated to `1.08 / theoreticalMeters` (`theoreticalMeters = (targetDeg / 360 / driveGearRatio) * Math.PI * (tireDiameterMm / 1000)`), persisted in the active `HubProfile`, and state returns to `READY`

#### Scenario: Early save before run completion is rejected
- **WHEN** `saveSpeedCalibration(1.0)` is called while `startSpeedCalibration()` is still in progress and has not reached `targetDeg`
- **THEN** `saveSpeedCalibration()` rejects without persisting `kCal`, motor calibration state remains governed by the active run, and the driver does not enter `READY` prematurely

#### Scenario: Save after tire diameter change is rejected
- **WHEN** `tireDiameterMm` changes after `startSpeedCalibration()` starts or completes and `saveSpeedCalibration(1.0)` is subsequently called
- **THEN** the epoch rotation clears the pending speed run, returns connected `CALIBRATING` to `READY`, and `saveSpeedCalibration(1.0)` rejects without persisting a stale `kCal`

#### Scenario: Save after calibration reset with unchanged diameter is rejected
- **WHEN** `resetHubCalibration()` clears calibration after `startSpeedCalibration()` starts or completes (even with `tireDiameterMm` unchanged) and `saveSpeedCalibration(1.0)` is called
- **THEN** the pending speed run clears, connected `CALIBRATING` returns to `READY`, and `saveSpeedCalibration(1.0)` rejects without persisting a stale `kCal`

#### Scenario: Save after forgetting hub is rejected even if profile is recreated
- **WHEN** `forgetHub()` deletes the hub after `startSpeedCalibration()` starts or completes, the same `hubId` is recreated, and `saveSpeedCalibration(1.0)` is called
- **THEN** saving the stale run's `kCal` is rejected without overwriting the recreated profile

#### Scenario: Stale speed save after emergency stop or disconnect is rejected
- **WHEN** `startSpeedCalibration()` finishes, `emergencyStop()` or BLE disconnect occurs, and `saveSpeedCalibration(1.0)` is then called
- **THEN** `saveSpeedCalibration()` rejects without modifying `kCal`, and `EMERGENCY_STOP` or `DISCONNECTED` remains active

### Requirement: Live steering center preview and save
After `startSteeringCalibration()` finishes in connected `CALIBRATING`, `previewSteeringCenter(trimDeg)` SHALL validate finite `trimDeg` in safe clamped `[minTrimDeg, maxTrimDeg]` inside `(leftLimit, rightLimit)` and send `GoToAbsolutePosition` live without saving; `saveSteeringCalibration(trimDeg?)` SHALL lock out previews, move to final `centerPos`, commit with `beforeCommit` under `withHubLock`, set `isSteeringReady()` true, and enter `READY`.

#### Scenario: Live preview moves wheels clockwise and save commits asymmetric stops
- **WHEN** `startSteeringCalibration()` finishes with `{ leftLimit: -110, rightLimit: 90, rawCenterPos: -10 }` (`steerPolarity: 1`, `steeringClampRatio: 0.75`), `previewSteeringCenter(8)` runs, and `saveSteeringCalibration()` commits
- **THEN** `previewSteeringCenter(8)` moves `steerPort` to `-2` without writing `HubProfile`, `saveSteeringCalibration()` commits `{ leftLimit: -110, rightLimit: 90, centerPos: -2 }`, sets `isSteeringReady()` true, transitions to `READY`, and subsequent `setSteering(1.0)` maps asymmetrically between `-2` and `90` scaled by `0.75`

#### Scenario: Negative steerPolarity maps clockwise trim toward physical right
- **WHEN** `steerPolarity` is `-1`, homing detects `[-110, 90]`, and `previewSteeringCenter(8)` or `saveSteeringCalibration(8)` runs
- **THEN** `centerPos` resolves to `-18` (`-10 + 8 * -1`, toward physical right) and `GoToAbsolutePosition` commands `-18` on `steerPort`

#### Scenario: Out-of-bounds or non-finite steering trim rejects cleanly
- **WHEN** `previewSteeringCenter(trimDeg)` or `saveSteeringCalibration(trimDeg)` is called with `NaN`, `Infinity`, or an offset beyond `[minTrimDeg, maxTrimDeg]` (or reaching/passing `leftLimit` or `rightLimit`)
- **THEN** the call rejects without sending a motor command or modifying stored `centerPos`, and `CALIBRATING` remains active until valid save or abort

#### Scenario: Preview and save reject before homing completes, outside CALIBRATING, or while saving
- **WHEN** `previewSteeringCenter()` or `saveSteeringCalibration()` is called outside `CALIBRATING`, while homing is still running, during speed calibration, or while `saveSteeringCalibration()` is already in flight
- **THEN** the call rejects without emitting motor commands or overwriting calibration

#### Scenario: Emergency stop, disconnect, or epoch rotation aborts pending steering trim safely
- **WHEN** `emergencyStop()`, disconnect, `resetHubCalibration()`, or `forgetHub()` occurs during `startSteeringCalibration()`, `previewSteeringCenter()`, or `saveSteeringCalibration()`'s lock wait
- **THEN** the pending steering run clears, the locked `beforeCommit` guard prevents stale `centerPos` writes, `EMERGENCY_STOP`/`DISCONNECTED` stays latched (or connected `CALIBRATING` returns to `READY` on epoch rotation), and `setSpeed()` remains blocked until `READY`

### Requirement: Steering trim state and session-only lifecycle
`getSteeringTrimState()` SHALL return `{ trimDeg, minTrimDeg, maxTrimDeg, rawCenterPos, centerPos, leftLimit, rightLimit }` (with `trimDeg` reporting actual `(centerPos - rawCenterPos) * steerPolarity`) while a completed steering run awaits save in `CALIBRATING`, and `null` otherwise. Session trim SHALL reset on reconnect or next `startSteeringCalibration()`.

#### Scenario: Completed steering homing exposes trim state and actual offset
- **WHEN** steering homing completes with `[-110, 90]`, `steeringClampRatio: 0.75`, and `previewSteeringCenter(8)` updates the pending center to `-2`
- **THEN** `getSteeringTrimState()` returns `{ trimDeg: 8, minTrimDeg: -75, maxTrimDeg: 75, rawCenterPos: -10, centerPos: -2, leftLimit: -110, rightLimit: 90 }`, and if `steeringClampRatio` tightens before save, `trimDeg` still reports `8` against the tightened bounds

#### Scenario: Reconnecting or re-homing clears prior session trim
- **WHEN** a trimmed hub reconnects or runs `startSteeringCalibration()` again
- **THEN** `startSteeringCalibration()` re-computes `rawCenterPos = Math.round((leftLimit + rightLimit) / 2)` with `trimDeg === 0` without carrying over any prior trim offset

### Requirement: Speed calibration theoretical distance readout
`getSpeedCalibrationTheoreticalMeters()` SHALL return the theoretical floor distance in meters for the active or completed speed calibration run's bound `(targetDeg, tireDiameterMm, driveGearRatio)`, or for the active profile's current `(tireDiameterMm, driveGearRatio)` and `SPEED_CAL_TARGET_METERS` when no speed run is pending.

#### Scenario: Completed speed run reports bound theoretical meters
- **WHEN** `startSpeedCalibration()` completes for `tireDiameterMm` and `driveGearRatio`
- **THEN** `getSpeedCalibrationTheoreticalMeters()` returns the exact `theoreticalMeters` denominator used by `saveSpeedCalibration(measuredMeters)`

#### Scenario: Idle session reports theoretical meters from active profile
- **WHEN** no speed calibration run is pending and `getSpeedCalibrationTheoreticalMeters()` is called
- **THEN** it returns `(computeSpeedCalTargetDeg(tireDiameterMm, driveGearRatio) / 360 / driveGearRatio) * Math.PI * (tireDiameterMm / 1000)` for the active profile
