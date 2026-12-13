# Design

## Context

- `VehicleDriver` (`src/driver/vehicle-driver.ts`) already implements 2-pass stall steering homing (`runSteeringCalibrationFlow`) and 2-step `CALIBRATING` speed calibration (`SpeedCalibrationSession`).
- `src/lwp/codec.ts` currently decodes `0x45` Port Value Single payloads up to 4 bytes (`int8`, `int16 LE`, `int32 LE`), while `TechnicHub 88012` internal Orientation IMU (`0x003B`, port `0x63`, Mode `0`) emits 6-byte `3 × Int16LE` frames.
- While stationary, turning the front steering linkage produces zero vehicle body yaw, so straight tracking can only be verified and trimmed closed-loop by driving a short forward roll while measuring Hub IMU yaw drift.
- Sequencing 1m Speed Calibration after calibrated steering (`isSteeringReady() === true`, centered to `centerPos`) ensures the car tracks straight during speed measurement, removing guesswork when reading distance on `SpeedCalRuler`.

See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Subscribe to volatile Hub IMU orientation frames (`0x003B` / `0x63`) on connect, unwrap `[-180, 180]` yaw wraparounds into continuous clockwise-positive `headingDeg`, and tolerate older mocks/hubs without IMU frames.
- Keep Steering Calibration a **single-step** autonomous routine (`runSteeringCalibration()`): stop-to-stop homing + closed-loop IMU straight-roll trim inside fixed asymmetric `(leftLimit, rightLimit)`, picking the empirically lowest-drift center and falling back to `rawCenterPos` if IMU telemetry is absent.
- Enforce Steering-before-Speed gating (`isSteeringReady()` + centered `centerPos` in `startSpeedCalibration()`), Cancel-free 2-step Speed Calibration (`Start -> SpeedCalRuler -> Save`), locked `beforeCommit` guards inside `withHubLock`, and reusable `SpeedCalRuler` in `src/components/`.

**Non-Goals:**
- Adding a manual `SteeringCalDial` / `previewSteeringCenter()` API in this change (autonomous IMU self-calibration is tested first; manual dial fallback can be reconsidered only if physical testing shows the IMU cannot converge cleanly).
- Persisting IMU-trimmed `centerPos` across power cycles / reconnects (`isSteeringReady()` remains session-scoped and resets on connect/disconnect/epoch change).
- Building the full `CalibrateTab` view from `mobile-cockpit-ui` in this change.

## Architecture & Flow

```text
  [READY]
     │
     ▼  1. runSteeringCalibration()   (canCalibrate)
  [CALIBRATING]
     ├─ Watchdog on steerPort: 2-pass stall homing -> fixed [leftLimit, rightLimit], rawCenterPos
     ├─ IMU present?
     │   ├─ NO  ──▶ fallback: centerPos = rawCenterPos
     │   └─ YES ──▶ Watchdog on drivePort:
     │              rollCap = 0.4 m nominal (min clear threshold = 0.2 m)
     │              for attempt = 1..3:
     │                moveSteerAndWait(currentCenter)  // wait until <=2° & slow (or 250ms mock fallback)
     │                if lastForwardDeg >= 1: reverse lastForwardDeg -> waitDriveStopped()
     │                forward <= rollCap (or stop early on |Δyaw| >= 15°) -> brake (127)
     │                if stalled: discard pass yaw; nextCap = floor(actualDeg * 0.75)
     │                  if nextCap < minRollTargetDeg or stallRetries >= 2 -> release drive (0) -> abort unsaved
     │                  else shrink rollCap = nextCap, waitDriveStopped(), record post-coast lastForwardDeg -> retry
     │                waitDriveStopped() -> Δyaw, record post-coast (centerPos, |Δyaw|, lastForwardDeg)
     │                if |Δyaw| <= 2° -> break
     │                step = clamp(round(-Δyaw * 0.35), -8, +8)
     │                next centerPos clamped to 50% half-span inside (leftLimit, rightLimit)
     │              release drive brake hold (StartPower(drivePort, 0)); pick best (centerPos, |Δyaw|)
     └─ GoToAbsolutePosition(finalCenterPos) -> commitHubCalibration(..., beforeCommit)
     │
     ▼  isSteeringReady() = true
  [READY]  (now canStartSpeedCalibration === true!)
     │
     ▼  2. startSpeedCalibration()    (canStartSpeedCalibration)
  [CALIBRATING]
     ├─ moveSteerAndWait(centerPos)
     ├─ Watchdog on drivePort -> drive 1m target encoder travel -> brake (127) -> waitDriveStopped() -> release (0) -> disarm watchdog
     ├─ User measures distance on SpeedCalRuler (0.80..1.20 m, 1 cm steps, kCal preview)
     └─ saveSpeedCalibration(measuredMeters) -> commitHubCalibration(..., beforeCommit) -> [READY]
```

## Decisions

1. **Fused Hub Orientation (`0x003B`, port `0x63`, Mode `0`) over raw Gyro (`0x003A`) + unwrap math & `42124` baseline**
   - *Decision*: During `connect()`, discover any attached I/O with `ioTypeId === HUB_IMU_ORIENTATION_IO_TYPE_ID` (`0x003b`, falling back to `HUB_IMU_ORIENTATION_PORT = 0x63`), deduplicating via `subscribedImuPort` so `PortInputFormatSetup(port, 0, HUB_IMU_DELTA_DEG, true)` and initial `PortValueRequest(port)` are sent only once even when `0x04` attach arrives during handshake. Decode 6-byte `0x45` frames into `int16Tuple: [axis0, axis1, axis2]`, read `rawYaw = int16Tuple[profile.imuYawAxis]`, and unwrap `[-180, 180]` crossings into continuous `headingDeg`:
     - `rawDelta = ((rawYaw - prevRawYaw + 540) % 360) - 180`
     - `headingDeg += rawDelta * profile.imuYawPolarity` (`+` = clockwise)
     - Update `BUGGY_42124` (`src/core/catalog.ts`) to match official physical `42124` hardware: `stockTireDiameterMm: 75.1` (`69909`), `driveGearRatio: 28 / 36` (`32498` motor gear -> `65413` diff ring, with internal `6589` spider bevels at `1:1`), `imuYawAxis: 0`, and `imuYawPolarity: -1`.
   - *Rationale*: Hub firmware sensor-fuses Euler degrees on `0x003B`, eliminating raw deg/s LSB scaling error and Bluetooth integration drift. Fixing `28 / 36` and `75.1 mm` eliminates the ~`3.14×` travel overshoot seen in initial `42124` bench testing (`1187°` vs `3735°` for 1m), and deduplicating `subscribedImuPort` avoids duplicate subscriptions.

2. **Autonomous distance-agnostic, adaptive IMU steering trim inside `runSteeringCalibration()`**
   - *Decision*: After 2-pass mechanical stall homing finds fixed `[leftLimit, rightLimit]` (`rawCenterPos = Math.round((leftLimit + rightLimit) / 2)`):
     - If `getHeadingDeg() === null`, fall back immediately (`mode: 'homing-fallback'`, `finalCenterPos = rawCenterPos`, `attempts: 0`).
     - Wait for steering centering (`moveSteerAndWait`: resolves immediately if already within `±2°` and settled, waits up to `1500 ms` until `|angle - target| <= 2°` and slow `< 30 deg/s` or `StallTracker` settles when fresh steer frames arrive, or `250 ms` if a mock emits no steer telemetry) BEFORE each forward or reverse roll so drive never launches with steering mid-travel.
     - Because `kCal` is uncalibrated prior to Speed Calibration, treat `STEER_ROLL_TRIM_METERS = 0.4` strictly as a nominal encoder upper bound rather than trusted floor distance. Run up to `STEER_ROLL_TRIM_MAX_ATTEMPTS = 3` forward passes at `STEER_ROLL_TRIM_SPEED = 35` (`STEER_ROLL_TRIM_TIMEOUT_MS = 6000` + `< 2°` chatter stall check), brake (`StartPower(drivePort, 127)`), and call `waitDriveStopped()` (minimum `250 ms`, extending up to `1200 ms` while fresh drive coasting frames arrive until `StallTracker` reports stopped) before reading settled `headingEnd` and measuring post-coast `actualDeg`.
     - Stop a forward pass early (`outcome: 'early-yaw'`) if live `|Δyaw|` reaches `STEER_ROLL_TRIM_EARLY_YAW_DEG = 15°` mid-roll so severe misalignment stops before curving into walls.
     - If a forward pass stalls (`outcome: 'stalled'`), discard its impact-skewed yaw and compute `nextTargetDeg = Math.floor(actualDeg * STEER_ROLL_TRIM_SHRINK_RATIO)` (`0.75`). If `nextTargetDeg < minRollTargetDeg` (`STEER_ROLL_TRIM_MIN_METERS = 0.2`) or `stallRetries >= STEER_ROLL_TRIM_MAX_STALL_RETRIES` (`2`), release `StartPower(drivePort, 0)` and abort unsaved with `"not enough clear space"`. Otherwise wait `waitDriveStopped()`, shrink the roll cap to `nextTargetDeg`, record post-coast `lastForwardDeg`, re-center steering (`moveSteerAndWait`), reverse the exact `lastForwardDeg`, and retry without consuming an attempt slot.
     - Before any re-attempt (`lastForwardDeg >= 1`), wait for steering centering and reverse the exact post-coast `lastForwardDeg` (`-STEER_ROLL_TRIM_SPEED * drivePolarity`) -> `waitDriveStopped()` back to the starting patch; reverse stalls and roll timeouts brake (`127`), release (`0`), and abort unsaved.
     - Use conservative under-damped gain `STEER_ROLL_TRIM_GAIN = 0.35`, deadband `STEER_ROLL_TRIM_DEADBAND_DEG = 2.0`, per-step cap `STEER_ROLL_TRIM_MAX_STEP_DEG = 8`, and tight bounds inside fixed stops:
       `halfLeft = rawCenterPos - leftLimit`, `halfRight = rightLimit - rawCenterPos`,
       `minCenter = Math.max(leftLimit + 1, rawCenterPos - Math.floor(halfLeft * STEER_ROLL_TRIM_MAX_OFFSET_RATIO))`,
       `maxCenter = Math.min(rightLimit - 1, rawCenterPos + Math.floor(halfRight * STEER_ROLL_TRIM_MAX_OFFSET_RATIO))`
       (`STEER_ROLL_TRIM_MAX_OFFSET_RATIO = 0.5`).
       Candidate offset update maps through `steerPolarity`: `candidateCenter = clamp(currentCenter + step * steerPolarity, minCenter, maxCenter)` where `step = clamp(Math.round(-deltaYaw * STEER_ROLL_TRIM_GAIN), -8, 8)`.
     - Always retain the evaluated attempt with the smallest `|Δyaw|`; after exiting the trim loop, release drive brake hold (`StartPower(drivePort, 0)`) so idle `0x45` motor chatter stops in `READY`, move `GoToAbsolutePosition` to the winning `finalCenterPos`, and persist `{ leftLimit, rightLimit, centerPos: finalCenterPos }`.
   - *Rationale*: Waiting for actual steering centering & drive coast settling prevents skewed rolls and accumulated return drift on real hubs, while releasing `StartPower(drivePort, 0)` stops endless PWM/encoder jitter logs once idle in `READY`.

3. **Steering-first gating (`isSteeringReady()`), centering wait, and brake release in 1m Speed Cal**
   - *Decision*: `VehicleDriver.startSpeedCalibration()` rejects unless `isSteeringReady()` is `true` and `hubProfile.calibration.centerPos !== null`. Once entering `CALIBRATING`, it waits via `moveSteerAndWait` to `centerPos` before starting `SpeedCalibrationSession.start()`, which after reaching `targetDeg` brakes (`127`), waits `waitDriveStopped()`, and releases `StartPower(drivePort, 0)` before marking `isCompleted() === true` (and releases `127` -> `0` on stall/timeout abort). `VehicleSession.getCapabilities()` adds `canStartSpeedCalibration = canCalibrate && this.driver.isSteeringReady()`.
   - *Rationale*: Guarantees wheels are physically centered before driving 1m, ensures the car is stationary before unlocking `SpeedCalRuler`/`Save Speed Cal`, and releases PWM hold when finished.

4. **Cancel-free 2-step Speed Cal + locked `beforeCommit` + run-ownership safety**
   - *Decision*:
     - Remove `cancelSpeedCalibration()`, `session.calibration.cancelSpeed()`, `canCancelSpeedCalibration`, and `Cancel Speed Cal` so speed cal uses only `Start -> SpeedCalRuler -> Save`.
     - Add `beforeCommit?: () => void` to `commitHubCalibration(hubId, expectedEpoch, patch, onCommitted?, beforeCommit?)` in `src/core/storage.ts`, running inside `withHubLock` right after epoch verification and before writing storage/invoking `onCommitted`. Both `runSteeringCalibration()` and `SpeedCalibrationSession.save()` pass `beforeCommit` checks verifying matching run state, `state === 'CALIBRATING'`, `adapter.isConnected()`, `!disconnecting`, and `!lowBatteryCutoff`.
     - Track monotonic `activeCalibrationRunId` in `VehicleDriver` so watchdog disarm / state cleanup in `catch` / `finally` only runs while the closing run owns `CALIBRATING`.
     - Extend `attachEpochListener(hubId)` so `Reset Cal`, `forgetHub`, preset change, or tire-diameter update aborts active steering/speed runs (sending `StartPower(drivePort, 0)` and `StartPower(steerPort, 0)`), clears `lastSteeringCalResult` and `steeringReady`, disarms watchdog, and returns connected `CALIBRATING` to `READY`.
   - *Rationale*: Prevents contended storage lock races, eliminates overlapping calibration `finally` bugs, and gives `Reset Cal` a clean escape from `CALIBRATING` without Cancel buttons.

5. **Reusable `SpeedCalRuler` component in `src/components/SpeedCalRuler.tsx`**
   - *Decision*: Controlled component (`valueMeters`, `theoreticalMeters`, `disabled`, `onChange`) centered on `SPEED_CAL_TARGET_METERS = 1.0` (`±SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` => `0.80–1.20 m`, `SPEED_CAL_RULER_STEP_METERS = 0.01`), pointer-captured drag (`el.setPointerCapture?.`), `-1 cm` / `+1 cm` / `1.00 m` buttons, live `kCal` preview (`valueMeters / session.calibration.getSpeedTheoreticalMeters()`), and numeric `<input type="number">` fallback (`> 0`).
   - *Rationale*: Strictly adheres to `UI -> src/session/*, src/core/*` ESLint boundary rules so `BenchApp` and future `CalibrateTab` share one component.

## Risks / Trade-offs

- **[Physical `42124` `0x003B` yaw axis index/sign depends on Hub mounting]** → Seeded as configurable `imuYawAxis` / `imuYawPolarity` on `VehicleProfile` (`imuYawAxis: 0`, `imuYawPolarity: -1`) and verified in Task 5.2 before relying on IMU trim.
- **[Tight floor space during steering calibration]** → Shortened nominal cap to `0.4 m` with exact `actualDeg` return-reverse, `15°` early-yaw cutoff, and dynamic stall shrink (`0.75×` down to `0.2 m`); if space shrinks below `0.2 m` or retries run out, calibration aborts cleanly with an explicit insufficient-space error without saving.
- **[Wait-free Cancel removal]** → Without a Cancel button during `CALIBRATING`, users exit an unwanted speed run via `E-STOP -> Resume`, `Reset Cal`, or `Disconnect`.
- **[`mobile-cockpit-ui` is an unapplied sibling change]** → Its `hub-setup-views` spec, `design.md`, and `tasks.md` (`CalibrateTab`) still reference the old `Cancel Run` numeric input; noted in `tasks.md` follow-up so `mobile-cockpit-ui` is reconciled before applying it.
