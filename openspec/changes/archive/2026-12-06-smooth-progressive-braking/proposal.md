# Proposal

## Why

Physical `42124` bench traces revealed two coupled progressive-braking bugs:
1. The catalog `motorMaxRpm: 380` (`~2280 deg/s`, `0.6106 m/s`) overstates the actual `88013` Technic Large Motor LWP `StartSpeed` scaling (`~250 RPM` / `~1500 deg/s` / `~0.402 m/s`, linear at `~15 deg/s per %` from `5%` to `100%`). Because `BrakeController` ramps from `liveSpeedMps` while `VehicleDriver` converts m/s to `%` using `380 RPM`, every brake press immediately drops the LWP speed command by ~35–55% on tick 1 (`-100% → -64%`, `+50% → +28%`, `-34% → -17%`, `+16% → +7%`) and overshoots 50% partial-brake targets.
2. Partial brakes targeting speeds below `HOLD_BRAKE_SPEED_MPS` (`0.05 m/s`, e.g. `-0.032 m/s` → `StartSpeed(+5%)`) are left crawling instead of stopping cleanly. Combined with the abrupt first-tick drop (`+16% → +7% → +5%` with `useProfile = 0`), the Hub's internal PID overshoots into static friction — momentarily stopping the wheel (`+1°` in 180 ms) before integral wind-up surges it back into a slow crawl.

## What Changes

- Update `42124` `motorMaxRpm` from `380` to `250` in `src/core/catalog.ts`.
- Update `BrakeController.brake()` in `src/driver/braking.ts` to treat any `|targetSpeedMps| < HOLD_BRAKE_SPEED_MPS` as a full stop (ramping down and engaging `StartPower(drivePort, 127)` + `READY`, and engaging immediately without waiting a tick when `|liveSpeedMps| < HOLD_BRAKE_SPEED_MPS`).
- Deduplicate unchanged consecutive integer LWP `speedPct` packets within a brake ramp in `src/driver/vehicle-driver.ts` (while still updating `commandedSpeedMps` and driver state).
- Update unit tests (`src/core/catalog.test.ts`, `src/driver/telemetry.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`) and add a `42124` progressive-braking regression test in `src/__integration__/driver-lifecycle.test.ts`.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `vehicle-catalog`: Update baseline `42124` `motorMaxRpm` from `380` to `250` to match measured `88013` LWP `StartSpeed` velocity scaling.
- `vehicle-driver`: Snap sub-`HOLD_BRAKE_SPEED_MPS` partial-brake targets cleanly to a full stop (`StartPower(drivePort, 127)`, `READY`) and deduplicate unchanged consecutive LWP speed steps during a brake ramp.

## Impact

- Code: `src/core/catalog.ts`, `src/driver/braking.ts`, `src/driver/vehicle-driver.ts`, co-located unit tests, and `src/__integration__/driver-lifecycle.test.ts`.
- No `localStorage` schema changes (`HubProfile.calibration.kCal` and `tireDiameterMm` remain intact, and `computeSpeedCalTargetDeg` / `computeTheoreticalMeters` do not depend on `motorMaxRpm`).
