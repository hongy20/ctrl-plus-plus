# Spec Delta

## ADDED Requirements

### Requirement: Manual steering center trim
In connected `READY` with active `isSteeringReady()`, `setSteeringCenterTrim(trimDeg)` SHALL validate finite `trimDeg` within safe clamped `[minTrimDeg, maxTrimDeg]` strictly inside `(leftLimit, rightLimit)`, command `GoToAbsolutePosition` (`STEER_SPEED`, `STEER_MAX_POWER`, `STEER_END_STATE`, `useProfile = 0`) to `centerPos = rawCenterPos + Math.round(trimDeg) * steerPolarity`, and atomically commit `{ leftLimit, rightLimit, centerPos }` with fixed stops unless superseded or invalidated.

#### Scenario: Positive trim moves center clockwise with asymmetric fixed stops
- **WHEN** `runSteeringCalibration()` finishes with `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }` (`steerPolarity: 1`, `steeringClampRatio: 0.75`) and `setSteeringCenterTrim(8)` is called in `READY`
- **THEN** `GoToAbsolutePosition` moves `steerPort` to `-2`, `HubProfile.calibration` commits `{ leftLimit: -110, rightLimit: 90, centerPos: -2 }` with unchanged stops, and subsequent `setSteering(1.0)` maps asymmetrically between `-2` and `90` scaled by `0.75`

#### Scenario: Negative steerPolarity maps clockwise trim toward physical right
- **WHEN** `steerPolarity` is `-1`, homing persists `{ leftLimit: -110, rightLimit: 90, centerPos: -10 }`, and `setSteeringCenterTrim(8)` is called in `READY`
- **THEN** `centerPos` updates to `-18` (`-10 + 8 * -1`, toward physical right) and `GoToAbsolutePosition` commands `-18` on `steerPort`

#### Scenario: Out-of-bounds or non-finite steering trim rejects cleanly
- **WHEN** `setSteeringCenterTrim(trimDeg)` is called with `NaN`, `Infinity`, or an offset beyond the clamped left/right max bounds `[minTrimDeg, maxTrimDeg]` (or reaching/passing `leftLimit` or `rightLimit`)
- **THEN** the call rejects without sending a motor command or modifying stored `centerPos`

#### Scenario: Steering trim rejects outside READY or before steering homing
- **WHEN** `setSteeringCenterTrim(2)` is called while `isSteeringReady()` is `false` or while in `DISCONNECTED`, `CALIBRATING`, `DRIVING`, or `EMERGENCY_STOP`
- **THEN** the call rejects without moving the steering motor or updating `HubProfile`

#### Scenario: Superseded or interrupted steering trim does not commit stale center
- **WHEN** `emergencyStop()`, disconnect, `resetHubCalibration()`, or a newer `setSteeringCenterTrim()` occurs while an earlier `setSteeringCenterTrim()` command is in flight
- **THEN** the stale trim completion does not overwrite `centerPos` or alter the active safety/calibration state

### Requirement: Steering trim state and session-only lifecycle
`getSteeringTrimState()` SHALL return `null` unless steering is ready with non-null limits, otherwise `{ trimDeg, minTrimDeg, maxTrimDeg, rawCenterPos, centerPos, leftLimit, rightLimit }`. Session steering trim SHALL reset on the next `runSteeringCalibration()` or BLE reconnect without carrying prior trim offsets into new auto-homing runs.

#### Scenario: Trim state reflects current offset and clamped bounds
- **WHEN** steering is homed (`leftLimit: -110`, `rightLimit: 90`, `rawCenterPos: -10`, `steeringClampRatio: 0.75`) and trimmed by `+8°`
- **THEN** `getSteeringTrimState()` returns `{ trimDeg: 8, minTrimDeg: -75, maxTrimDeg: 75, rawCenterPos: -10, centerPos: -2, leftLimit: -110, rightLimit: 90 }`

#### Scenario: Re-homing or reconnecting clears prior session trim
- **WHEN** a trimmed hub reconnects or runs `runSteeringCalibration()` again
- **THEN** `runSteeringCalibration()` re-computes `centerPos = Math.round((leftLimit + rightLimit) / 2)` with `trimDeg === 0` rather than adding the previous session's trim offset

### Requirement: Speed calibration theoretical distance readout
`getSpeedCalibrationTheoreticalMeters()` SHALL return the theoretical floor distance in meters for the active or completed speed calibration run's bound `(targetDeg, tireDiameterMm, driveGearRatio)`, or for the active profile's current `(tireDiameterMm, driveGearRatio)` and `SPEED_CAL_TARGET_METERS` when no speed run is pending.

#### Scenario: Completed speed run reports bound theoretical meters
- **WHEN** `startSpeedCalibration()` completes for `tireDiameterMm` and `driveGearRatio`
- **THEN** `getSpeedCalibrationTheoreticalMeters()` returns the exact `theoreticalMeters` denominator used by `saveSpeedCalibration(measuredMeters)`

#### Scenario: Idle session reports theoretical meters from active profile
- **WHEN** no speed calibration run is pending and `getSpeedCalibrationTheoreticalMeters()` is called
- **THEN** it returns `(computeSpeedCalTargetDeg(tireDiameterMm, driveGearRatio) / 360 / driveGearRatio) * Math.PI * (tireDiameterMm / 1000)` for the active profile
