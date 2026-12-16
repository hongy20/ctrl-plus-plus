# Proposal

## Why

Stock LEGO Technic Hub `88012` firmware clamps Hub Property `0x06` (`Battery Voltage` %) at `100%` across most of a battery set's life and assumes 1.5 V alkaline cells, making reported battery levels misleading on aged alkaline cells and inaccurate on 1.2 V NiMH rechargeables. Meanwhile, `BenchApp` renders the `E-STOP` button enabled even before any Hub is connected because `VehicleSession.getCapabilities().canEmergencyStop` does not check connection state.

## What Changes

- Add chemistry-aware 6× AA battery voltage-to-percentage estimation (`src/core/battery-curves.ts`) using piecewise-linear lookup tables digitized from manufacturer discharge datasheets (Energizer E91 Alkaline and Energizer NH15-2300 NiMH), rather than a straight-line approximation.
- Add a persisted `batteryType` (`'alkaline' | 'nimh'`, default `'alkaline'`) setting to `HubProfile` and `HubParametersPatch`; under strict stored-profile validation, existing stored profiles omitting or holding an invalid `batteryType` are automatically deleted on load and re-seeded cleanly on connect.
- Tighten `HUB_VOLTAGE_DELTA_RAW` from `40` (~99 mV/step) to `10` (~25 mV/step) so NiMH's flat mid-charge plateau and low-voltage knee have usable ADC resolution.
- Compute `VehicleDriver.getBatteryPct()` from idle/smoothed pack voltage (`0x3c`) using the active Hub's `batteryType` curve—ignoring voltage samples taken while motors are actively driving/calibrating to avoid Technic Hub `88012` current-to-voltage ADC crosstalk and load sag—falling back to Hub-reported `0x06` until the first `0x3c` voltage reading arrives, and driving `LOW_BATTERY_CUTOFF_PCT` from this effective percentage.
- Expose raw Hub-reported `0x06` battery percentage via `VehicleDriver.getHubBatteryPct()` and `VehicleSession.hub.getHubBatteryPct()` so bench operators can monitor curved `%`, pack voltage, and raw `0x06` `%` side-by-side.
- Update `BenchApp` to show all three battery readouts (curved `%`, voltage, and `0x06` hub `%`) and add a `Battery Type` selector (`Alkaline` / `NiMH`) with an inline SVG discharge-curve preview (highlighting the selected chemistry curve and plotting the live voltage/percentage point when connected).
- Gate `VehicleSession.getCapabilities().canEmergencyStop` on `canPerformAction(state, 'emergencyStop') && connected` so UI `E-STOP` buttons are disabled before a Hub connects while keeping programmatic `VehicleDriver.emergencyStop()` a safe no-op in `DISCONNECTED`.

## Capabilities

### New Capabilities

<!-- No new top-level capability; all changes extend existing capabilities below. -->

### Modified Capabilities

- `hub-profiles`: Persist, validate, and preserve `batteryType` (`'alkaline' | 'nimh'`, default `'alkaline'`) on `HubProfile`, deleting stored profiles omitting or holding an invalid `batteryType` on load.
- `vehicle-driver`: Tighten `HUB_VOLTAGE_DELTA_RAW` to `10`, compute chemistry-aware idle/smoothed voltage-curve battery percentage with `0x06` fallback, drive low-battery cutoff from the effective percentage, and expose raw `0x06` via `getHubBatteryPct()`.
- `vehicle-session`: Expose `session.hub.getHubBatteryPct()` and require an active connection (`connected`) for `session.getCapabilities().canEmergencyStop`.
- `bench-test-ui`: Display curved `%`, voltage, and raw Hub `0x06` `%` side-by-side, provide a Battery Type selector with an inline SVG discharge curve preview, and keep `E-STOP` disabled when disconnected.

## Impact

- **Core contracts, constants, curves & storage:** `src/core/contracts.ts`, `src/core/constants.ts`, `src/core/battery-curves.ts` (new), `src/core/storage.ts`
- **Driver & telemetry:** `src/driver/telemetry.ts`, `src/driver/vehicle-driver.ts`
- **Session facade:** `src/session/vehicle-session.ts`
- **Bench UI:** `src/bench/BenchApp.tsx` (plus focused SVG curve component under `src/bench/` if helpful)
- **Tests:** Co-located unit tests (`src/core/battery-curves.test.ts`, `src/core/storage.test.ts`, `src/driver/telemetry.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/bench/BenchApp.test.tsx`) and integration regression scenarios in `src/__integration__/driver-lifecycle.test.ts`
