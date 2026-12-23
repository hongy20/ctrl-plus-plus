# Tasks

## 1. Catalog & On-Demand Accelerometer Telemetry

- [x] 1.1 Add `0x61` (`0x0039`) accelerometer and kinematic stall constants to `src/core/constants.ts`, extend `VehicleProfile` and add `ImuAccelTelemetry` in `src/core/contracts.ts`, and populate `42124` longitudinal accelerometer and pitch alignment (`imuForwardAxis: 0`, `imuForwardPolarity: 1`, `imuPitchAxis: 1`, `imuPitchPolarity: 1`) in `src/core/catalog.ts`; verify with updated unit tests in `src/core/catalog.test.ts`.
- [x] 1.2 Extend `TelemetryStore` (`src/driver/telemetry.ts`) with passive `0x0039` accelerometer port discovery, raw-to-`m/s²` decoding (`4096 LSB = 1 g = 9.80665 m/s²`), `ignoreAccel` gating, and `clearAccel()` / `reset()` cleanup; verify with unit tests in `src/driver/telemetry.test.ts`.
- [x] 1.3 Wire Driving-only (outside autonomous U-turns) on-demand `0x61` accelerometer subscription (`delta = 40`), `120 ms` quiet-interval keepalive polling, and `READY` / `CALIBRATING` / `EMERGENCY_STOP` / `DISCONNECTED` unsubscription and state clearing in `src/driver/vehicle-driver.ts`, excluding the accelerometer port from motor watchdogs; verify with unit tests in `src/driver/vehicle-driver.test.ts`.

## 2. Kinematic Drive Stall Monitor

- [x] 2.1 Extend `DriveStallMonitor` (`src/driver/drive-stall.ts`) to return `DriveStallReason | null` and end startup/reversal grace early once measured wheel speed reaches active travel speed (`0.08 m/s`) in the target direction, while preserving standstill acceleration grace and `300 ms` gap resets; verify with unit tests in `src/driver/drive-stall.test.ts`.
- [x] 2.2 Implement turning and angled-wall yaw-rate mismatch stall detection (`turn_slip`) in `DriveStallMonitor` using measured steering normalization and unwrapped continuous heading across forward and reverse, rejecting brief momentary slips and falling back cleanly when heading is unavailable or stale; verify with unit tests in `src/driver/drive-stall.test.ts`.
- [x] 2.3 Implement tilt-compensated longitudinal accelerometer slip detection (`launch_slip` and `impact_slip`) in `DriveStallMonitor` using `0x63` pitch gravity compensation, steady-cruise bias tracking, and biphasic door-frame deceleration/re-acceleration rejection; verify with unit tests in `src/driver/drive-stall.test.ts`.

## 3. Driver Integration, Regressions & Bench Verification

- [x] 3.1 Feed live measured steering norm, fresh orientation/tilt, and fresh accelerometer samples into `DriveStallMonitor` inside `VehicleDriver` (`src/driver/vehicle-driver.ts`) while preserving `activeUTurn === null` exclusion and logging the stall reason in `drive:stall` diagnostic trace entries; verify with unit tests in `src/driver/vehicle-driver.test.ts`.
- [x] 3.2 Add end-to-end regression scenarios under `src/__integration__/` covering forward/reverse turning stalls, angled-wall blockage under `HeadingHold` counter-steer, straight-on pinned launch and collision burnout, door-frame crossing non-trigger, and IMU-absent fallback; verify `npm test` passes.
- [x] 3.3 Sync `openspec/glossary.md` (`Drive stall (Blocked condition)` and `Hub` built-in sensor description) with the updated behavior and verify `openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0`.
- [ ] 3.4 Run physical `42124` bench verification across turning into an obstacle (forward and reverse), angled wall blockage (forward and reverse), straight-on wall burnout (forward and reverse), and driving over a door frame without false `Blocked` alerts; tune thresholds in `src/core/constants.ts` if needed before archiving.

## Workflow follow-up

- Archive `kinematic-drive-stall-detection` after review and physical `42124` bench verification pass.
