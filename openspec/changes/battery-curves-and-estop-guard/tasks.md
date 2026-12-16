# Tasks

## 1. Core Contracts, Constants & Battery Curves

- [ ] 1.1 Update `src/core/contracts.ts` to export `BATTERY_TYPES = ['alkaline', 'nimh'] as const`, `BatteryType`, and add `batteryType: BatteryType` to `HubProfile` and `HubParametersPatch`; update `src/core/constants.ts` to set `HUB_VOLTAGE_DELTA_RAW = 10` and export `HUB_BATTERY_CELL_COUNT = 6`. Verify with `npm run lint` and updated constant assertions.
- [ ] 1.2 Create `src/core/battery-curves.ts` exporting `BATTERY_CURVES` (Energizer E91 Alkaline and Energizer NH15-2300 NiMH per-cell piecewise-linear LUTs) and `estimateBatteryPctFromVoltage(voltageMv, batteryType, cellCount?)`, plus co-located `src/core/battery-curves.test.ts` covering breakpoints, interpolation, clamping, and both chemistries. Verify with `npx vitest run src/core/battery-curves.test.ts`.
- [ ] 1.3 Update `src/core/storage.ts` to seed `batteryType: 'alkaline'` on new profiles, validate & persist `batteryType` in `updateHubParameters()`, preserve `batteryType` across `resetHubCalibration()` and vehicle preset switches, and add `batteryType` to the strict `HubProfile` validator (`HUB_PROFILE_KEYS` and `isValidHubProfile()`) so profiles omitting or holding an invalid `batteryType` are deleted on load. Add unit tests in `src/core/storage.test.ts` and verify with `npx vitest run src/core/storage.test.ts`.

## 2. Driver & Session Battery Estimation + E-STOP Capability

- [ ] 2.1 Update `src/driver/vehicle-driver.ts` to track an EMA-smoothed rest pack voltage updated only from `0x3c` notifications arriving in non-motoring states (`CONNECTING`, `READY`, `EMERGENCY_STOP`), compute `getBatteryPct()` via `estimateBatteryPctFromVoltage()` (falling back to Hub Property `0x06` before the first `0x3c` reading), keep `getVoltageMv()` returning the latest decoded `0x3c` voltage, expose raw Hub `0x06` via `getHubBatteryPct()`, and re-evaluate `LOW_BATTERY_CUTOFF_PCT` on `0x06`, idle `0x3c`, and `refreshHubProfile()`. Add unit tests in `src/driver/vehicle-driver.test.ts` covering curved estimation, load-sag immunity, `0x06` fallback, and chemistry-switch cutoff re-evaluation; verify with `npx vitest run src/driver/vehicle-driver.test.ts`.
- [ ] 2.2 Update `src/session/vehicle-session.ts` to expose `session.hub.getHubBatteryPct()` and gate `session.getCapabilities().canEmergencyStop` on `canPerformAction(state, 'emergencyStop') && connected`. Add unit tests in `src/session/vehicle-session.test.ts` verifying `canEmergencyStop === false` while `DISCONNECTED`, safe programmatic `session.drive.emergencyStop()` no-op, and all three battery getters; verify with `npx vitest run src/session/vehicle-session.test.ts`.

## 3. Bench UI Battery Comparison, Curve Preview & Disconnected E-STOP

- [ ] 3.1 Create `src/bench/BatteryCurvePreview.tsx` rendering an inline SVG discharge curve (6× AA Pack Voltage vs. Battery %) showing the selected chemistry curve, faint comparison curve, 10% cutoff reference line, and live `(V, %)` marker dot when pack voltage is available, importing only from `src/core/*`. Wire `BatteryCurvePreview` and the `Alkaline` / `NiMH` selector into `src/bench/BenchApp.tsx` (persisting via `session.hub.updateParameters()` when connected, previewing locally before connect) and update the header battery readout to display curved `%`, voltage (`V`), and raw Hub `0x06` (`hub X%`) side-by-side. Add UI tests in `src/bench/BenchApp.test.tsx` covering the triple battery readout, chemistry switching + SVG curve rendering, and `E-STOP` disabled while `DISCONNECTED` and enabled once connected; verify with `npx vitest run src/bench/BenchApp.test.tsx`.

## 4. Integration Regression & Full Verification

- [ ] 4.1 Add integration regression scenarios in `src/__integration__/driver-lifecycle.test.ts` verifying end-to-end chemistry-curve battery readout & cutoff, motor-load sag immunity during driving, switching `batteryType` live, and disconnected `canEmergencyStop === false` with safe programmatic `emergencyStop()`. Verify with `openspec validate --all --strict && npm run lint && npm test && npm run build`.
- [ ] 4.2 Perform physical `42124` bench verification comparing curved `%`, live voltage, and raw `0x06` across `Alkaline` and `NiMH` selections and confirming `E-STOP` stays disabled before Connect.

## Workflow follow-up

- Review and merge this proposal PR before starting `openspec-apply-change`.
- Archive `battery-curves-and-estop-guard` with `openspec-archive-change` once implementation and physical `42124` bench verification are complete.
