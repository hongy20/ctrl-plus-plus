# Design

## Context

Previously, `VehicleDriver.startDistanceCalibration()` left the driver stuck in `CALIBRATING` after the 1-meter drive completed until `saveDistanceCalibration()` ran. `DistanceCalibrationSession` stored a `PendingDistanceCal` object binding `hubId`, wheel dimensions, and calibration epoch, and `ALLOWED_ACTIONS.CALIBRATING` was the only state allowing `saveDistanceCalibration`.

Per Issue #60, the 1-meter drive should be an optional, non-blocking verification/reset run that resets `kCal` to `1.0` and returns straight to `READY`, while saving/adjusting `kCal` via the UI is a pure browser-storage write allowed anytime outside `CALIBRATING`.

## Decisions

### 1. State Machine (`src/driver/state-machine.ts`)
- Remove `'saveDistanceCalibration'` from `ALLOWED_ACTIONS.CALIBRATING`.
- Add `'saveDistanceCalibration'` to `ALLOWED_ACTIONS.READY`, `ALLOWED_ACTIONS.DRIVING`, and `ALLOWED_ACTIONS.EMERGENCY_STOP`.
- `DISCONNECTED` and `CONNECTING` keep it disallowed.

### 2. Stateless 1-Meter Drive (`src/driver/calibration.ts`)
- Replace `DistanceCalibrationSession` with `runDistanceCalibrationDrive(ctx: DistanceCalibrationContext): Promise<void>`.
- Add optional `isAborted?: () => Error | null` to `DistanceCalibrationContext`.
- Mirror the abort/epoch subscription pattern of `runSteeringCalibrationFlow` and `runStraightTrackingTrimFlow`:
  - Subscribe to `onHubCalibrationEpochChange` for `ctx.hubId` and `ctx.registerAbort`.
  - Compute `targetDeg = computeDistanceCalTargetDeg(ctx.tireDiameterMm, ctx.driveGearRatio, DISTANCE_CAL_TARGET_METERS)` (always uncalibrated `kCal = 1.0`).
  - Drive at `DISTANCE_CAL_DRIVE_SPEED * ctx.drivePolarity`, monitor encoder delta + `StallTracker` + `DISTANCE_CAL_TIMEOUT_MS`.
  - On stall/timeout: brake (`127`), release (`0`), and throw.
  - On reaching target: brake (`127`), wait via `waitDriveStopped`, release (`0`), verify not aborted and epoch still matches, and resolve.

### 3. Driver Completion & Anytime Save (`src/driver/vehicle-driver.ts`)
- Remove `private readonly distanceCal = new DistanceCalibrationSession();` and `isDistanceCalibrationCompleted()`.
- Simplify `setHeadingHoldEnabled(true)` check for distance cal to `this.state === 'CALIBRATING' && this.distanceCalDrivePhase`.
- Simplify `getDistanceCalibrationTheoreticalMeters()` to compute directly from `this.hubProfile?.tireDiameterMm ?? this.vehicleProfile.stockTireDiameterMm` and `this.vehicleProfile.driveGearRatio`.
- In `startDistanceCalibration()` after `runDistanceCalibrationDrive(...)` resolves:
  1. Set `this.distanceCalDrivePhase = false;` and stop watchdog if `this.activeCalibrationRunId === runId`.
  2. Atomically reset `kCal` to `1.0` *while still in `CALIBRATING`* via `commitHubCalibration(activeHub.hubId, expectedEpoch, { kCal: 1.0 }, (profile) => { this.hubProfile = profile; }, () => checkActiveRun())`.
  3. Capture `const wasHeadingHoldEngaged = this.headingHold.isEngaged();` and transition to `'READY'` (if still active run, connected, not disconnecting, and in `'CALIBRATING'`).
  4. Bump `this.steerCommandEpoch += 1;` and call `this.disengageHeadingHold('stopped', true);` — because state is already `'READY'`, the recenter promise arms `armSteerSettleRelease(releaseEpoch)`.
  5. If `!wasHeadingHoldEngaged`, explicitly call `this.armSteerSettleRelease(this.steerReleaseEpoch);` so parked steering still releases after settle.
  6. Call `this.disableImuNotifications();` and `this.notify();`.
- On any failure/abort in `startDistanceCalibration()`, existing catch logic returns to `'READY'` without touching `kCal`.
- In `saveDistanceCalibration(measuredMeters)`:
  - Reject while `this.disconnecting`.
  - Call `assertActionAllowed(this.state, 'saveDistanceCalibration')`.
  - Require connected adapter and non-null `this.hubProfile`.
  - Validate `measuredMeters` is a finite positive number.
  - Capture `activeHub` and `expectedEpoch = getHubCalibrationEpoch(activeHub.hubId)`.
  - Compute `kCal = measuredMeters / this.getDistanceCalibrationTheoreticalMeters()`.
  - Commit via `commitHubCalibration(...)` with a `beforeCommit` check ensuring `!this.disconnecting`, `this.adapter.isConnected()`, `this.hubProfile?.hubId === activeHub.hubId`, and `canPerformAction(this.state, 'saveDistanceCalibration')`.
  - Clear `this.distanceCalTrimFallbackWarning = null;`, call `this.notify()`, and return the updated `HubProfile`.
  - Never send BLE commands or change `this.state`.
- Remove obsolete `this.distanceCal.abort(...)` calls; `abortRegistry.abortAll()` and `onHubCalibrationEpochChange` handle cancellation of active runs.

### 4. Session Facade (`src/session/vehicle-session.ts`)
- Remove `isDistanceRunCompleted` from `VehicleSession.calibration`.
- Update `getCapabilities().canSaveDistanceCalibration`:
  ```ts
  canSaveDistanceCalibration:
    canPerformAction(state, 'saveDistanceCalibration') &&
    connected &&
    this.driver.getHubProfile() !== null,
  ```

### 5. Bench UI (`src/bench/BenchApp.tsx`)
- Sync `measuredMeters` via `useEffect` on `[profile?.hubId, profile?.calibration.kCal, theoreticalMeters]`:
  `profile ? Number((profile.calibration.kCal * theoreticalMeters).toFixed(2)) : DISTANCE_CAL_TARGET_METERS`.
- Do not depend on `measuredMeters` or render ticks so dragging the ruler stays smooth.
- Remove manual `setMeasuredMeters(DISTANCE_CAL_TARGET_METERS)` on `Start 1m Distance Cal` click; when the 1m drive completes and commits `kCal = 1.0`, the effect resets the ruler to `1.00 m`, and if the run fails, the ruler keeps the existing `kCal` position.
