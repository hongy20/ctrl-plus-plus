# Proposal

## Why

Issue #60 requests making 1-meter distance calibration optional and non-blocking: after completing the 1-meter drive, the vehicle should reset distance correction (`kCal`) to `1.0` and return immediately to Ready instead of locking in Calibrating waiting for a save. Adjusting and saving distance correction is a purely browser-side profile update (no hub commands), so users should be able to adjust and save it at any time outside an active calibration run.

Alongside this change, Issue #59 updates `openspec/config.yaml` and `openspec/glossary.md` so the glossary stays continuously synced with merged specifications.

## What Changes

- **1-meter distance calibration drive returns immediately to Ready:** After stopping and releasing the drive motor, the system commits `kCal = 1.0`, recenters steering (with parked settle-release), disables orientation tracking, stops the watchdog, and transitions `CALIBRATING -> READY` without waiting for a save. On stall, timeout, or abort, prior `kCal` stays unchanged and state returns to `READY`.
- **Anytime browser-only distance correction:** Saving a measured floor distance (`kCal = measured / expected` using the active profile's current wheel and gear settings) is allowed whenever a hub profile is active outside `CALIBRATING` (`READY`, `DRIVING`, `EMERGENCY_STOP`). It requires no prior 1-meter run, sends no hub commands, leaves the current operating state unchanged, and clears any active fallback warning on success.
- **Remove pending-run lock and obsolete APIs:** Replace `DistanceCalibrationSession` with a stateless `runDistanceCalibrationDrive` flow and remove `isDistanceCalibrationCompleted()` / `isDistanceRunCompleted()`.
- **Bench UI always-available distance ruler:** Keep the distance calibration ruler and `Save Distance Cal` button enabled whenever connected outside `CALIBRATING`, synced to the active profile's current `kCal * expectedMeters`.
- **Reconciliation note:** Active change `mobile-cockpit-ui` (`specs/hub-setup-views`) is left untouched here and will be reconciled to the non-blocking flow when resumed.

## Capabilities

### New Capabilities
<!-- None. -->

### Modified Capabilities
- `vehicle-calibration`: 1-meter distance calibration resets distance correction to `1.0` and returns immediately to Ready; saving measured distance works anytime outside Calibrating with no pending-run binding; expected distance readout always uses the active profile's wheel settings.
- `vehicle-driver`: Operating state permissions allow saving distance correction in Ready, Driving, and Emergency Stop (not Calibrating, Connecting, or Disconnected).
- `vehicle-session`: `canSaveDistanceCalibration` reflects connected active-profile availability outside Calibrating; removes `isDistanceRunCompleted`; coordinates non-blocking distance calibration and anytime saving.
- `hub-profiles`: Removes "pending distance run" wording while keeping epoch invalidation of active calibration runs and stale commits.
- `bench-test-ui`: Keeps the distance ruler and Save Distance Cal button enabled whenever connected outside Calibrating, synced to the active profile's distance correction, while 1-meter calibration resets distance correction to `1.0` and returns straight to Ready.

## Impact

- **Docs & Config (Issue #59):** `openspec/config.yaml`, `openspec/glossary.md`.
- **Source Files:** `src/driver/state-machine.ts`, `src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`, `src/bench/BenchApp.tsx`.
- **Tests:** `src/driver/state-machine.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/bench/BenchApp.test.tsx`, `src/__integration__/driver-lifecycle.test.ts`.
