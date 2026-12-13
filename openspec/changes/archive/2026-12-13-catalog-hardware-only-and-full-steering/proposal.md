# Proposal

## Why

`defaultSteeringClampRatio` (`75%`) and `defaultBrakeIntensity` (`60%`) in `vehicle-catalog` and `hub-profiles` were development-invented tuning parameters, not official LEGO vehicle specifications. The catalog should hold only official LEGO hardware facts, calibrated steering should use `100%` turning ability, and the `60%` default braking intensity belongs solely in `vehicle-driver` (not per-hub).

## What Changes

- Remove `defaultSteeringClampRatio` and `defaultBrakeIntensity` from `VehicleProfile` (`src/core/contracts.ts`, `src/core/catalog.ts`) and the `vehicle-catalog` spec.
- Remove `steeringClampRatio` and `defaultBrakeIntensity` from `HubProfile` and `HubParametersPatch` (`src/core/contracts.ts`, `src/core/storage.ts`) and the `hub-profiles` spec; gracefully ignore and strip obsolete stored fields when reading legacy browser profiles so remembered hubs keep their identity, tire diameter, and calibration.
- Remove steering clamping in `VehicleDriver.setSteering()` so calibrated steering maps `[-1, +1]` across `100%` of `[leftLimit, rightLimit]`.
- Move `DEFAULT_BRAKE_INTENSITY = 0.6` into `src/core/constants.ts`, use it directly in `BrakeController.brake()` when intensity is omitted (dropping `defaultBrakeIntensity` from `BrakeContext` and `VehicleDriver.brake()`), and document the `60%` default in `vehicle-driver`.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `vehicle-catalog`: Keep official LEGO presets strictly to hardware layout, IMU alignment, tire diameter, gear ratio, and motor max RPM.
- `hub-profiles`: Remove per-hub `steeringClampRatio` and `defaultBrakeIntensity` overrides/defaults and strip obsolete stored fields when reading legacy profiles.
- `vehicle-driver`: Use `100%` of calibrated steering stops and own the `60%` default braking intensity directly in the driver.

## Impact

- **Code & Tests:** Updates `src/core/{constants,contracts,catalog,storage}.ts`, `src/driver/{braking,vehicle-driver}.ts`, unit tests (`catalog.test.ts`, `storage.test.ts`, `calibration-braking.test.ts`, `vehicle-driver.test.ts`), and integration tests (`src/__integration__/driver-lifecycle.test.ts`).
- **Specs:** Updates `openspec/specs/{vehicle-catalog,hub-profiles,vehicle-driver}/spec.md` and reconciles active changes (`battery-curves-and-estop-guard`, `mobile-cockpit-ui`).
