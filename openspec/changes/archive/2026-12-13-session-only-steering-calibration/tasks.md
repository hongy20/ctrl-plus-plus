# Tasks

## 1. Contracts & Profile Storage Cleanup

- [x] 1.1 Narrow `HubCalibration` to `{ kCal }` and add `SteeringCalibrationLimits` while updating `SteeringCalibrationResult` in `src/core/contracts.ts`, then update `src/core/storage.ts` to persist only `kCal`, strip legacy steering limit/center and obsolete tuning fields on read (including malformed legacy steering fields), implement scoped `CalibrationEpochScope` (`'full'` vs. `'speed'`) across local and cross-tab events, and expose atomic profile/epoch verification under `withHubLock`; verify `src/core/storage.test.ts` passes with regression coverage for stripping legacy valid/malformed steering fields and scoped epoch propagation.

## 2. Session-Only Steering Calibration in Driver & Calibration Flow

- [x] 2.1 Update `runSteeringCalibrationFlow()` in `src/driver/calibration.ts` to validate and commit `SteeringCalibrationLimits` atomically under `withHubLock` without persisting to `localStorage`, aborting on any in-flight `'full'` or `'speed'` epoch rotation, and update `src/driver/calibration-braking.test.ts` so all homing, roll-trim, and stale-epoch assertions pass.
- [x] 2.2 Update `VehicleDriver` in `src/driver/vehicle-driver.ts` to store `sessionSteering` purely in session memory (`isSteeringReady()`, `setSteering()`, `startSpeedCalibration()`, `getLastSteeringCalibrationResult()`), clearing `sessionSteering` on connect/disconnect and `'full'` epoch changes while keeping completed `sessionSteering` ready across `'speed'` (`tireDiameterMm`) epoch changes; verify `src/driver/vehicle-driver.test.ts` and `src/session/vehicle-session.test.ts` pass.
- [x] 2.3 Update `src/__integration__/driver-lifecycle.test.ts` and add regression scenarios verifying (a) reconnect requires fresh steering calibration without persisted steering limits, (b) changing `tireDiameterMm` resets `kCal` and preserves completed session steering while aborting an in-flight steering trim run, and (c) legacy stored profiles with steering limits load cleanly; verify `npm test` passes.

## 3. Spec Purpose & Active Change Reconciliation

- [x] 3.1 Reconcile `openspec/changes/battery-curves-and-estop-guard/specs/hub-profiles/spec.md` and `openspec/changes/battery-curves-and-estop-guard/design.md` with `kCal`-only `HubCalibration` and session-only steering calibration, update `openspec/specs/hub-profiles/spec.md` `## Purpose` during sync/archive, and verify `openspec validate --all --strict && npm run lint && npm test && npm run build` passes with zero errors.

## Workflow follow-up

- Archive `session-only-steering-calibration` (`openspec-archive-change`) after implementation and verification so the updated specs merge into `openspec/specs/`.
