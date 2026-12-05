# Tasks

## 1. Investigation

- [ ] 1.1 Capture Bench debug JSON traces on physical `42124` of (a) normal acceleration from standstill on floor/carpet and (b) driving into an obstacle; record commanded speed and the effective `tireDiameterMm`, `calibration.kCal`, `driveGearRatio`, and `drivePolarity` for each run. Log measured drive speed in m/s or reconstruct it from timestamped drive `POS` frames using the telemetry estimator and these inputs. Use the measured speed profiles to choose the initial `DRIVE_STALL_*` constants and assess whether the specified absolute threshold distinguishes normal driving from a stall. Record the findings and threshold decision in `design.md`; if a ratio threshold fits the traces better, update the drive-stall spec before starting task 2.1.

## 2. Stall Detection in the Driver

- [ ] 2.1 Add `DRIVE_STALL_SPEED_MPS`, `DRIVE_STALL_WINDOW_MS`, `DRIVE_STALL_GRACE_MS` to `src/core/constants.ts` and implement the drive stall monitor in `src/driver/` so only consecutive fresh drive frames advance the stall window and a telemetry gap resets it. Add co-located unit tests for blocked detection, grace-period suppression, zero-command/`READY` suppression, and a telemetry gap that prevents detection until a full fresh window has elapsed.
- [ ] 2.2 Wire the monitor into `VehicleDriver` to apply the protective brake-hold stop and transition to `READY` (no `EMERGENCY_STOP`); verify with `src/driver/vehicle-driver.test.ts` cases using `MockHubAdapter`.

## 3. Session & Bench Surface

- [ ] 3.1 Expose `session.drive.isBlocked()` with subscriber notification, debug log entry on detection, and clearing on `setSpeed`/`brake`/E-STOP/disconnect; verify in `src/session/vehicle-session.test.ts` and add a `src/__integration__/` regression scenario that replays a blocked-drive trace.
- [ ] 3.2 Add the "Blocked: drive stalled" banner to `src/bench/BenchApp.tsx`; verify in `src/bench/BenchApp.test.tsx`.

## 4. Verification

- [ ] 4.1 Run `npm run lint && npm test && npm run build`; verify zero errors and coverage ≥ 80%.
- [ ] 4.2 Bench-test on physical `42124`: driving into an obstacle stops the drive within ~`DRIVE_STALL_GRACE_MS + DRIVE_STALL_WINDOW_MS` and shows the banner; normal starts on floor and carpet do not trigger it.

## Workflow follow-up

- Implement after `reset-and-core-driver` is merged/archived (and preferably after `bench-polish-and-named-led-colors`).
- Consider cockpit feedback (haptics/LED) in `mobile-cockpit-ui` once this lands.
