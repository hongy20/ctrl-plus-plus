# Design

## Context

`VehicleProfile` (`src/core/catalog.ts`) and `HubProfile` (`src/core/contracts.ts`, `src/core/storage.ts`) previously carried two non-LEGO tuning parameters introduced during early development: `defaultSteeringClampRatio` (`0.75`) and `defaultBrakeIntensity` (`0.6`). Keeping those fields in the catalog implied they were official LEGO vehicle facts, while clamping steering restricted turning ability to `75%` of calibrated mechanical travel.

## Goals / Non-Goals

**Goals:**
- Keep `VehicleProfile` and `vehicle-catalog` strictly limited to official LEGO hardware specifications (`legoSetId`, `displayName`, `hubType`, ports/polarities, IMU yaw axis/polarity, `stockTireDiameterMm`, `driveGearRatio`, `motorMaxRpm`).
- Use `100%` of the calibrated `[leftLimit, rightLimit]` steering span in `VehicleDriver.setSteering()`.
- Move the `60%` default braking intensity (`DEFAULT_BRAKE_INTENSITY = 0.6`) into driver constants (`src/core/constants.ts`) and `BrakeController`, removing per-hub `steeringClampRatio` and `defaultBrakeIntensity` overrides.
- Strip obsolete `steeringClampRatio` and `defaultBrakeIntensity` fields safely when reading legacy stored `HubProfile` entries from `localStorage`.

**Non-Goals:**
- Changing physical steering homing (`runSteeringCalibrationFlow`) or adding an artificial end-stop backoff.
- Changing braking physics (`BRAKE_MAX_DECEL_MPS2 = 0.8`, `BRAKE_TICK_HZ = 20`, `HOLD_BRAKE_SPEED_MPS = 0.05`).

## Decisions

1. **Hardware-only `VehicleProfile` (`src/core/contracts.ts`, `src/core/catalog.ts`):**
   - Remove `defaultSteeringClampRatio` and `defaultBrakeIntensity` from `VehicleProfile` and `BUGGY_42124`.
2. **Clean `HubProfile` + graceful legacy field stripping (`src/core/contracts.ts`, `src/core/storage.ts`):**
   - Remove `steeringClampRatio` and `defaultBrakeIntensity` from `HubProfile`, `HubParametersPatch`, `isValidHubProfile()`, `getOrCreateHubProfile()`, `validateParametersPatch()`, `updateHubParameters()`, and `resetHubCalibration()`.
   - Update `cloneProfile(profile)` to construct the canonical 7-field `HubProfile` object explicitly (`hubId`, `name`, `legoSetId`, `ledColor`, `tireDiameterMm`, `calibration: { ...profile.calibration }`, `lastConnectedAt`) rather than spreading unknown properties. Any legacy stored JSON carrying `steeringClampRatio` or `defaultBrakeIntensity` validates cleanly, drops those obsolete fields on read, and preserves hub identity, tire diameter, and calibration.
3. **Full `100%` steering span (`src/driver/vehicle-driver.ts`):**
   - `VehicleDriver.setSteering(angleNorm)` maps `signedNorm` directly across `[leftLimit, rightLimit]` around `centerPos` with no clamp multiplier.
4. **Driver-owned `60%` default braking intensity (`src/core/constants.ts`, `src/driver/braking.ts`, `src/driver/vehicle-driver.ts`):**
   - Export `DEFAULT_BRAKE_INTENSITY = 0.6` from `src/core/constants.ts`.
   - Remove `defaultBrakeIntensity` from `BrakeContext`; `BrakeController.brake()` resolves omitted `intensity` to `DEFAULT_BRAKE_INTENSITY`, clamped to `[0.01, 1.0]`.
5. **Spec alignment:**
   - Update `openspec/specs/vehicle-catalog/spec.md` and `openspec/specs/hub-profiles/spec.md` `## Purpose` lines on sync.
   - Reconcile active planning specs (`battery-curves-and-estop-guard`, `mobile-cockpit-ui`) so no active change re-introduces per-hub steering clamp or braking intensity controls.
