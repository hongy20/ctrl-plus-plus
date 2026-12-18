# Design

## Context

- `VehicleDriver.startSpeedCalibration()` (`src/driver/vehicle-driver.ts`) currently centers steering via `moveSteerAndWait(..., STEER_MAX_POWER)`, enables on-demand `0x003B` IMU orientation notifications (`enableImuNotifications()`), immediately locks `HeadingHoldController`, and delegates the `1.0 m` drive to `SpeedCalibrationSession.start()` (`src/driver/calibration.ts`).
- Rolling steering auto-homing (`runSteeringCalibrationFlow()`) computes `centerPos = Math.round((leftLimit + rightLimit) / 2)` from stop-to-stop mechanical homing. Mechanical linkage slack and suspension/caster asymmetry can leave `centerPos` pulling off-line at launch even though the steering encoder sits at `centerPos`.
- On-demand IMU orientation telemetry (`TelemetryStore`, `src/driver/telemetry.ts`) discovers `0x003B` passively during connect and streams/polls (`120 ms` quiet-interval keepalive) only when `enableImuNotifications()` is active.
- `HubProfile.calibration.kCal` (`src/core/storage.ts`) is enforced by strict schema validation on every read: any renamed or missing persisted field triggers automatic deletion of existing stored hub profiles.
- See `proposal.md` for motivation and capability scope.

## Goals / Non-Goals

**Goals:**
- Verify and refine the session home steering `centerPos` using closed-loop Hub IMU yaw over short back-and-forth passes before launching the `1.0 m` calibration drive, returning to the starting mark after every pass (including the confirming pass).
- Keep live heading hold (`HeadingHoldController`) off during pre-drive trim passes so each pass measures true unassisted straightness at the candidate `centerPos`, and engage it only for the actual `1.0 m` drive once trim confirms straight tracking.
- Rename all user-facing labels, OpenSpec capabilities/glossary, and internal/session/component APIs from `speed calibration` / `speed correction` to `distance calibration` / `distance correction` without invalidating persisted `HubProfile.calibration.kCal` data.
- Preserve existing safety interlocks (`WatchdogTimer`, `StallTracker`, `HEADING_HOLD_IMU_STALE_MS`, calibration epoch listeners, low-battery cutoff, `E-STOP`, and voluntary disconnect).

**Non-Goals:**
- Re-introducing straight-roll trim inside `runSteeringCalibrationFlow()` (steering calibration remains fast rolling stop-to-stop homing).
- Persisting trimmed `centerPos` across reconnects or power cycles (`sessionSteering` remains session-scoped).
- Changing the `HubProfile.calibration.kCal` storage JSON key or breaking existing `localStorage` profiles.
- Modifying the unapplied sibling changes (`battery-curves-and-estop-guard`, `mobile-cockpit-ui`, `autonomous-u-turn`) inside this spec proposal (tracked as follow-up reconciliation items).

## Architecture & Flow

```text
  [READY]  (sessionSteering !== null)
     |
     v  startDistanceCalibration()
  [CALIBRATING]
     |-- Phase 1: Startup & Initial IMU Wait
     |     moveSteerAndWait(sessionSteering.centerPos, STEER_SPEED, STEER_MAX_POWER)
     |     enableImuNotifications()
     |     waitForFreshImu(DISTANCE_CAL_IMU_WAIT_MS = 500 ms)
     |       |-- No IMU within 500 ms --> keep homed centerPos --> jump to Phase 3
     |       '-- Fresh IMU present ----> enter Phase 2 (HeadingHold remains OFF)
     |
     |-- Phase 2: Pre-Drive Straight-Tracking Trim (up to 5 attempts)
     |     rollCap = 0.4 m (shrink 0.75x on obstacle stall down to min 0.2 m, <= 2 retries)
     |     for attempt = 1..5:
     |       moveSteerAndWait(candidateCenter, STEER_SPEED, STEER_MAX_POWER)
     |       startImu = fresh IMU heading; startDriveDeg = drive encoder
     |       drive forward at DISTANCE_CAL_TRIM_SPEED * drivePolarity (35%)
     |         stop on: actualDeg >= rollTargetDeg
     |               | |liveHeading - startImu| >= 15° (early veer)
     |               | driveStall -> shrink rollTargetDeg = floor(actualDeg * 0.75)
     |               | timeout 6 s / IMU stale (> 300 ms) -> abort cleanly
     |       brake (127) -> waitDriveStopped() -> measure post-coast actualDeg & settled deltaYaw
     |       if forward stalled: reverse actualDeg -> retry (if >= 0.2 m & retries <= 2), else abort
     |       reverse exact post-coast actualDeg (-35% * drivePolarity) -> brake (127) -> waitDriveStopped()
     |       if |deltaYaw| <= 2°:
     |         commit sessionSteering = { ...sessionSteering, centerPos: candidateCenter }
     |         update lastSteeringCalResult.centerPos = candidateCenter; notify()
     |         break -> proceed to Phase 3
     |       step = clamp(round(-deltaYaw * 0.35), -8, +8) (nudge ±1° if 0 while |deltaYaw| > 2°)
     |       candidateCenter = clamp(candidateCenter + step * steerPolarity, minCenter, maxCenter)
     |       if candidateCenter === prevCenter -> abort (trim bounds saturated)
     |     if loop ends without |deltaYaw| <= 2°:
     |       release drive (0) -> leave sessionSteering unchanged -> abort to [READY]
     |
     '-- Phase 3: Actual 1.0 m Distance Calibration Drive
           moveSteerAndWait(confirmedCenterPos, STEER_SPEED, STEER_MAX_POWER)
           if headingHoldEnabled && fresh IMU -> engageDistanceCalHeadingHold(immediate)
           DistanceCalibrationSession.start() -> drive 1.0 m -> brake (127) -> waitDriveStopped() -> release (0)
           disengageHeadingHold('stopped', true) -> disableImuNotifications()
           |
           v  User adjusts DistanceCalRuler (0.80..1.20 m) & clicks Save Distance Cal
           saveDistanceCalibration(measuredMeters) -> commitHubCalibration({ kCal }) -> [READY]
```

## Decisions

1. **Pre-drive straight-tracking trim inside `startDistanceCalibration()` (`src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`).**
   - *Decision*: Implement a pure calibration helper `runStraightTrackingTrimFlow()` in `src/driver/calibration.ts` executed by `VehicleDriver.startDistanceCalibration()` after initial centering and IMU startup wait, before creating the pending `1.0 m` `DistanceCalibrationSession` run.
   - *Flow details*:
     - Up to `DISTANCE_CAL_TRIM_MAX_ATTEMPTS = 5` verification passes at `DISTANCE_CAL_TRIM_SPEED = 35` (`DISTANCE_CAL_TRIM_METERS = 0.4` nominal cap, `DISTANCE_CAL_TRIM_TIMEOUT_MS = 6000`).
     - Every non-stalled forward pass reverses its exact post-coast `actualDeg` at `-DISTANCE_CAL_TRIM_SPEED * drivePolarity` back to the start mark **before** checking `|deltaYaw| <= DISTANCE_CAL_TRIM_DEADBAND_DEG` (`2.0°`) or launching the `1.0 m` drive, so even a pass that confirms straightness on attempt 1 returns cleanly to the tape/start mark before measuring `1.0 m`.
     - If a forward pass stalls against an obstacle, discard that pass's skewed yaw reading, shrink `rollTargetDeg = Math.floor(actualDeg * DISTANCE_CAL_TRIM_SHRINK_RATIO)` (`0.75`), reverse `actualDeg` back to start, and retry outside the `5`-attempt budget (up to `DISTANCE_CAL_TRIM_MAX_STALL_RETRIES = 2` retries, failing with an insufficient-space error if `rollTargetDeg < minTrimDeg` for `DISTANCE_CAL_TRIM_MIN_METERS = 0.2`).
     - Stop a forward pass early (`DISTANCE_CAL_TRIM_EARLY_YAW_DEG = 15.0°`) if live yaw exceeds `15°` so severe pull stops before hitting side obstacles, computes `deltaYaw` after coasting settles, adjusts candidate center, and reverses `actualDeg` back to start.
     - Abort cleanly (brake `127`, release `0`, keep original `sessionSteering.centerPos` and `lastSteeringCalResult` untouched, skip Phase 3, and return to `READY`) when:
       - `5` verification passes finish without `|deltaYaw| <= 2.0°`;
       - `candidateCenter` hits the half-span clamp while `|deltaYaw| > 2.0°` (trim bounds saturated);
       - reverse-to-start stalls (`StallTracker`) or times out (`6 s`);
       - IMU heading telemetry goes missing or stale (`> HEADING_HOLD_IMU_STALE_MS = 300 ms`) mid-trim after starting trim;
       - calibration epoch changes, low-battery cutoff triggers, `E-STOP` fires, or disconnect occurs.
   - *Rationale*: Reversing after the confirming pass too guarantees the `1.0 m` run always begins at the operator's physical start line, unlike the earlier steering-trim flow that skipped reversing on pass 1. Failing strictly on non-convergence prevents silently driving a crooked `1.0 m` run.
   - *Alternatives*: (a) Pick the "best" non-converged pass like the old steering trim did. Rejected: the user asked to confirm the car can go straight before starting the `1.0 m` drive; non-convergence means mechanical limits or floor issues prevented straight tracking.

2. **Trim step calculation, bounds, and session home commit.**
   - *Decision*:
     - Compute bounds from the current `sessionSteering`:
       - `halfLeft = rawCenter - leftLimit`
       - `halfRight = rightLimit - rawCenter`
       - `minCenter = Math.max(leftLimit + 1, rawCenter - Math.floor(halfLeft * DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO))`
       - `maxCenter = Math.min(rightLimit - 1, rawCenter + Math.floor(halfRight * DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO))`
     - Adjust step from settled clockwise-positive `deltaYaw = headingEnd - headingStart`:
       - `let step = Math.round(-deltaYaw * DISTANCE_CAL_TRIM_GAIN)` (`0.35`)
       - If `step === 0 && Math.abs(deltaYaw) > DISTANCE_CAL_TRIM_DEADBAND_DEG`, nudge `step = deltaYaw > 0 ? -1 : 1` so `2.1°..2.8°` drifts still adjust by `1°` instead of stalling at `step = 0`.
       - Clamp `step` to `[-DISTANCE_CAL_TRIM_MAX_STEP_DEG, DISTANCE_CAL_TRIM_MAX_STEP_DEG]` (`±8°`).
       - `nextCenter = Math.max(minCenter, Math.min(maxCenter, currentCenter + step * steerPolarity))`
       - If `nextCenter === currentCenter`, abort immediately as trim bounds saturated.
     - Upon `|deltaYaw| <= 2.0°` and completion of the return reverse:
       - Update `this.sessionSteering = { ...cal, centerPos: candidateCenter }`, `this.lastSteeringCalResult = { ...cal, centerPos: candidateCenter }`, `this.userSteerNorm = 0`, and call `this.notify()`.
       - Guard the update with `activeCalibrationRunId`, `expectedEpoch`, `!disconnecting`, and `!lowBatteryCutoff` so a stale trim cannot update session state.
   - *Rationale*: Updating `sessionSteering.centerPos` directly ensures manual `setSteering(0)`, `HeadingHoldController` re-centering, and `BenchApp`'s `Steering Cal` summary all share the empirically verified straight center for the rest of the session.

3. **Constants (`src/core/constants.ts`).**

   | Constant | Action | Value | Purpose |
   | --- | --- | --- | --- |
   | `DISTANCE_CAL_TARGET_METERS` | Rename from `SPEED_CAL_TARGET_METERS` | `1.0` | Target floor distance (m) for 1-meter distance calibration |
   | `DISTANCE_CAL_DRIVE_SPEED` | Rename from `SPEED_CAL_DRIVE_SPEED` | `40` | Nominal drive speed (%) during 1-meter drive |
   | `DISTANCE_CAL_TIMEOUT_MS` | Rename from `SPEED_CAL_TIMEOUT_MS` | `10000` | Timeout (ms) for 1-meter drive |
   | `DISTANCE_CAL_RULER_HALF_SPAN_METERS` | Rename from `SPEED_CAL_RULER_HALF_SPAN_METERS` | `0.2` | Ruler half-span (`0.80..1.20 m`) |
   | `DISTANCE_CAL_RULER_STEP_METERS` | Rename from `SPEED_CAL_RULER_STEP_METERS` | `0.01` | Ruler step (`1 cm`) |
   | `DISTANCE_CAL_IMU_WAIT_MS` | Add | `500` | Startup wait (ms) for initial IMU heading before deciding trim vs fallback |
   | `DISTANCE_CAL_TRIM_METERS` | Add | `0.4` | Nominal forward roll distance (m) per straight-tracking trim pass |
   | `DISTANCE_CAL_TRIM_MIN_METERS` | Add | `0.2` | Minimum clear forward space (m) after obstacle stall shrink |
   | `DISTANCE_CAL_TRIM_SPEED` | Add | `35` | Drive motor speed (%) during forward and reverse trim passes |
   | `DISTANCE_CAL_TRIM_TIMEOUT_MS` | Add | `6000` | Per-pass timeout (ms) for forward or reverse trim motion |
   | `DISTANCE_CAL_TRIM_MAX_ATTEMPTS` | Add | `5` | Maximum back-and-forth verification attempts to confirm `<= 2°` drift |
   | `DISTANCE_CAL_TRIM_DEADBAND_DEG` | Add | `2.0` | Settled yaw drift threshold (`±2°`) confirming straight tracking |
   | `DISTANCE_CAL_TRIM_EARLY_YAW_DEG` | Add | `15.0` | Early forward stop yaw threshold (`15°`) preventing wide veers |
   | `DISTANCE_CAL_TRIM_GAIN` | Add | `0.35` | Proportional trim gain (`steer deg / yaw deg`) |
   | `DISTANCE_CAL_TRIM_MAX_STEP_DEG` | Add | `8` | Maximum steering center adjustment (`±8°`) per trim pass |
   | `DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO` | Add | `0.5` | Maximum center shift as fraction of each calibrated half-span |
   | `DISTANCE_CAL_TRIM_SHRINK_RATIO` | Add | `0.75` | Forward distance multiplier after an obstacle stall |
   | `DISTANCE_CAL_TRIM_MAX_STALL_RETRIES` | Add | `2` | Maximum obstacle shrink retries during pre-drive trim |

4. **IMU subscription, startup wait, no-IMU fallback warning, and heading-hold phase separation.**
   - *Decision*: `VehicleDriver.startDistanceCalibration()` calls `enableImuNotifications()` immediately when entering `CALIBRATING` (before or right alongside initial `moveSteerAndWait`), then checks `this.isImuFresh()`. If no fresh IMU reading exists yet, it awaits up to `DISTANCE_CAL_IMU_WAIT_MS` (`500 ms`) for the first `0x45` IMU frame. If no frame arrives in `500 ms`, it sets `distanceCalTrimFallbackWarning` (`'Orientation sensor unavailable — skipped straight-tracking trim and drove using homed center.'`), records a `DistanceCal` state log entry, calls `this.notify()`, and falls back directly to Phase 3 (`DistanceCalibrationSession.start()` with the homed `centerPos`).
   - `VehicleDriver` exposes `getDistanceCalibrationWarning()` and `clearDistanceCalibrationWarning()` (cleared automatically on `connect()`, `disconnect()`, `runSteeringCalibration()`, `startDistanceCalibration()`, `saveDistanceCalibration()`, and calibration epoch changes). `VehicleSession.calibration` exposes `getWarning()` and `clearWarning()`, and `BenchApp` renders a dismissible warning toast (`testId: 'distance-cal-warning-toast'`, `tone: 'warning'`, `role: 'alert'`) in `ToastStack` without shifting page layout.
   - During Phase 2 (pre-drive trim), `this.distanceCalDrivePhase` stays `false` and `HeadingHoldController` remains disengaged (even if `setHeadingHoldEnabled(true)` is toggled while trimming). Mid-trim staleness (`now - imu.updatedAt > HEADING_HOLD_IMU_STALE_MS`) aborts trim cleanly because quiet-interval polling (`120 ms`) keeps IMU updates fresh on working hubs.
   - Only when Phase 3 starts does `VehicleDriver` re-center via `moveSteerAndWait(confirmedCenterPos, ...)`, set `distanceCalDrivePhase = true`, and engage `HeadingHoldController` (if `headingHoldEnabled && isImuFresh()`).

5. **Clean rename to `One-meter distance calibration` while preserving persisted `kCal` storage schema.**
   - *Decision*: Rename public/internal calibration APIs and labels cleanly without breaking stored `localStorage` data:
     - **Kept unchanged**: `HubProfile.calibration.kCal` in `src/core/contracts.ts` and `src/core/storage.ts` (`'kCal'` JSON key) so strict schema validation retains existing user profiles.
     - **Renamed symbols**:
       - `src/core/storage.ts`: `CalibrationEpochScope = 'full' | 'distance'` (`'distance:'` epoch prefix).
       - `src/driver/state-machine.ts`: `DriverAction` `'startDistanceCalibration'`, `'saveDistanceCalibration'`.
       - `src/driver/telemetry.ts`: `computeDistanceCalTargetDeg`.
       - `src/driver/calibration.ts`: `DistanceCalibrationContext`, `DistanceCalibrationSession`.
       - `src/driver/vehicle-driver.ts`: `startDistanceCalibration()`, `saveDistanceCalibration()`, `isDistanceCalibrationCompleted()`, `getDistanceCalibrationTheoreticalMeters()`, `getDistanceCalibrationWarning()`, `clearDistanceCalibrationWarning()`, `distanceCalDrivePhase`.
       - `src/session/vehicle-session.ts`: `SessionCapabilities` (`canStartDistanceCalibration`, `canSaveDistanceCalibration`), `session.calibration` (`startDistance()`, `saveDistance()`, `isDistanceRunCompleted()`, `getDistanceTheoreticalMeters()`, `getWarning()`, `clearWarning()`), logged tags `'calibration.startDistance'` / `'calibration.saveDistance'`.
       - `src/components/DistanceCalRuler.tsx` (replacing `SpeedCalRuler.tsx`) + `DistanceCalRulerProps` + `distance-cal-*` `data-testid` attributes.
       - `src/bench/BenchApp.tsx`: `Start 1m Distance Cal`, `Save Distance Cal`, `'Start Distance Cal'` / `'Save Distance Cal'` toast labels, plus `distance-cal-warning-toast`.
       - `openspec/glossary.md` & `scripts/opds/book-order.json`: `Distance correction` / `One-meter distance calibration` / `"Steering & Distance Calibration"`.

## Risks / Trade-offs

- **[Limited floor space in front of the start mark]** → Trim uses `0.4 m` nominal roll cap, `0.75×` obstacle shrink down to `0.2 m`, `15°` early-veer cutoff, and reverses exact `actualDeg` after every pass so total clear runway needed is at most `1.0 m` from the start mark.
- **[Mock tests that start 1m calibration without mocking IMU packets]** → Waiting `500 ms` before falling back adds `500 ms` only when no IMU is attached; fake-timer tests and unsubscribed mocks still deterministically fall back or supply IMU frames immediately, and `reset` / `E-STOP` / `disconnect` abort the `500 ms` wait synchronously via `AbortRegistry`.
- **[Oscillation if trim gain over-shoots on a twitchy steering linkage]** → Conservative `0.35` gain, `±8°` step clamp, `±2°` deadband, and `5`-attempt cap prevent endless back-and-forth oscillation and abort cleanly on non-convergence.
- **[Sibling unapplied changes]** → `battery-curves-and-estop-guard` (`specs/bench-test-ui/spec.md`) and `mobile-cockpit-ui` (`specs/hub-setup-views/spec.md`, `design.md`, `tasks.md`) still reference `Start 1m Speed Cal` / `SpeedCalRuler`; listed in `tasks.md` follow-up so they are reconciled cleanly before/during apply.

## Open Questions

- **Physical `42124` tuning**: Confirm `DISTANCE_CAL_TRIM_MAX_ATTEMPTS = 5`, `DISTANCE_CAL_TRIM_GAIN = 0.35`, and `DISTANCE_CAL_TRIM_SPEED = 35` on floor bench tests (`tasks.md` 5.3). (Earlier questions on no-IMU fallback warning and `1.0 m` heading hold were confirmed by the user during review.)
