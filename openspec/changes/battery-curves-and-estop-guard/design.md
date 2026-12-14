# Design

## Context

See `proposal.md` for motivation. Key constraints from the current codebase and Technic Hub `88012` hardware:

- **Layer boundaries (`eslint.config.js`):** UI (`src/bench/*`, `src/components/*`) may only import from `src/session/*` and `src/core/*`. `src/core/*` cannot import from `lwp/`, `driver/`, `session/`, or UI. Enums and typed `as const` declarations are disallowed (`no-restricted-syntax`).
- **Technic Hub `88012` ADC behavior:** Port `0x3c` decodes pack millivolts via `round(raw * 9600 / 3893)`. Benchmarks on physical `88012` hardware (Philo endurance test & Pybricks `PBDRV_CONFIG_BATTERY_ADC_CURRENT_CORRECTION`) show significant current-to-voltage ADC crosstalk and battery internal-resistance sag whenever motors draw current, whereas idle draw is stable (~80 mA).
- **Existing voltage subscription delta:** `HUB_VOLTAGE_DELTA_RAW = 40` corresponds to ~99 mV per pack notification, which is wider than NiMH's entire 40–80% plateau (~84 mV across 6 cells).
- **Driver state machine safety:** `ALLOWED_ACTIONS.DISCONNECTED` intentionally allows `emergencyStop` so programmatic/lifecycle callers can reset local state without throwing, whereas UI controls read `session.getCapabilities()`.

## Goals / Non-Goals

**Goals:**
- Provide datasheet-backed, non-linear 6× AA voltage-to-percentage estimation for `alkaline` and `nimh` batteries.
- Persist `batteryType` per Hub in `HubProfile` and validate it strictly (`HUB_PROFILE_KEYS` + `isValidHubProfile()`) so profiles missing or holding an invalid `batteryType` are deleted on load and re-seeded cleanly on connect.
- Prevent motor-load sag and ADC crosstalk from destabilizing battery percentage or falsely tripping `LOW_BATTERY_CUTOFF_PCT`.
- Let bench operators compare curved `%`, live pack voltage, and raw Hub `0x06` `%` simultaneously and visually inspect each chemistry's discharge curve directly in `BenchApp`.
- Disable the `E-STOP` button before a Hub is connected without weakening programmatic `driver.emergencyStop()` safety.

**Non-Goals:**
- Supporting non-6×AA packs (e.g., 2S LiPo or regulated 9 V USB packs) or coulomb counting.
- Modifying Hub firmware or persisting volatile BLE Hub properties.
- Implementing the full mobile cockpit settings UI (covered by `mobile-cockpit-ui`, which will automatically benefit from `HubProfile.batteryType` and `session.hub.getBatteryPct()`).

## Decisions

### 1. Piecewise-linear datasheet LUTs in `src/core/battery-curves.ts`
- **Choice:** Store sorted per-cell `(millivolts, percent)` tables digitized from manufacturer discharge curves and linearly interpolate (rounded to integer `0..100`, clamped at endpoints) after dividing pack millivolts by `HUB_BATTERY_CELL_COUNT` (`6`):
  - **`alkaline` (Energizer E91 AA, 50 mA intermittent load — close to Hub ~80 mA idle, 0% at 0.90 V/cell = 5.40 V pack matching Pybricks `BATTERY_LOW_MV`):**
    `{900:0, 989:5, 1051:10, 1100:15, 1147:20, 1184:25, 1208:30, 1226:35, 1241:40, 1256:45, 1271:50, 1286:55, 1303:60, 1321:65, 1340:70, 1360:75, 1382:80, 1406:85, 1435:90, 1467:95, 1500:100}`
  - **`nimh` (Energizer NH15-2300 AA, 0.1C / 230 mA load, 0% at 1.00 V/cell = 6.00 V pack to avoid series cell reversal):**
    `{1000:0, 1154:5, 1191:10, 1215:15, 1232:20, 1244:25, 1253:30, 1260:35, 1265:40, 1268:45, 1271:50, 1273:60, 1275:75, 1279:80, 1290:85, 1309:90, 1336:95, 1440:100}`
- **Placement:** `src/core/battery-curves.ts` so both `src/driver/*` and `src/bench/*` (for the SVG curve preview) share the single source of truth without violating ESLint layer rules.
- **Alternatives considered:**
  - *Linear min/max interpolation:* Rejected; severely over-reports remaining alkaline charge below 1.2 V/cell and misrepresents NiMH's flat 1.27 V plateau and sharp end-of-charge knee.
  - *Closed-form logistic/polynomial fit:* Rejected; harder to inspect, tune, or verify against datasheet curves, and does not capture NiMH's asymmetric top drop + flat plateau + bottom cliff as faithfully as a compact LUT.

### 2. Idle-gated EMA rest voltage for SoC vs. live raw `getVoltageMv()`
- **Choice:** Keep `TelemetryStore.getVoltageMv()` returning the latest decoded `0x3c` voltage in all states for live bench diagnostics, while `VehicleDriver` maintains a separate rest-voltage EMA (`alpha = 0.25`, initialized directly on the first idle sample) updated only when `0x3c` notifications arrive in non-motoring states (`CONNECTING`, `READY`, `EMERGENCY_STOP`).
- `VehicleDriver.getBatteryPct()` returns:
  - `estimateBatteryPctFromVoltage(restVoltageMv, activeBatteryType)` once at least one rest `0x3c` voltage sample has been observed in the current session, or
  - `telemetry.getBatteryPct()` (Hub Property `0x06`) before the first `0x3c` sample arrives.
- `VehicleDriver.getHubBatteryPct()` always returns `telemetry.getBatteryPct()` (raw Hub `0x06`).
- **Low-battery cutoff evaluation:** A unified helper (`evaluateBatteryCutoff()`) checks `getBatteryPct() < LOW_BATTERY_CUTOFF_PCT` whenever:
  1. Hub Property `0x06` arrives (active when no rest `0x3c` reading exists yet),
  2. an idle `0x3c` voltage packet updates `restVoltageMv`, or
  3. `refreshHubProfile()` runs (e.g., user switches `batteryType` between `alkaline` and `nimh`).
- **Tighter ADC notification step:** Lower `HUB_VOLTAGE_DELTA_RAW` from `40` (~99 mV) to `10` (~25 mV) so idle voltage changes across NiMH's plateau and knee trigger updates reliably without flooding BLE.
- **Alternatives considered:**
  - *Updating SoC during `DRIVING` with heavy filtering:* Rejected because `88012` ADC crosstalk actually shifts readings *upward* or *downward* depending on current and cell impedance; gating SoC updates to non-motoring states guarantees clean readings when the buggy pauses or brakes to `READY`.

### 3. `HubProfile.batteryType` schema & strict profile validation
- **Choice:** Define `export const BATTERY_TYPES = ['alkaline', 'nimh'] as const;` and `export type BatteryType = (typeof BATTERY_TYPES)[number];` in `src/core/contracts.ts`, add `batteryType: BatteryType` to `HubProfile` and `HubParametersPatch`, seed `'alkaline'` in `getOrCreateHubProfile()`, preserve `batteryType` across `resetHubCalibration()` and preset switches (unless explicitly patched), and add `batteryType` to `HUB_PROFILE_KEYS` and `isValidHubProfile()` in `src/core/storage.ts` so stored profiles missing or holding an invalid `batteryType` are automatically deleted on load (and re-seeded cleanly on connect) rather than migrated.
- **Alternatives considered:**
  - *Separate `localStorage` key outside `HubProfile`:* Rejected; different Hubs can hold different battery sets, and `HubProfile` already handles locking, validation, and cross-tab refresh cleanly.
  - *Default-migrating missing `batteryType` on read:* Rejected to match strict profile validation (`strict-hub-profile-validation`), eliminating per-version field migration logic.

### 4. Disconnected `E-STOP` capability gating
- **Choice:** Update `VehicleSession.getCapabilities()` to set `canEmergencyStop: canPerformAction(state, 'emergencyStop') && connected`. Leave `ALLOWED_ACTIONS.DISCONNECTED` and `VehicleDriver.emergencyStop()` untouched so programmatic/lifecycle callers can still invoke `emergencyStop()` safely in `DISCONNECTED` as a local state reset without GATT writes.

### 5. Bench UI triple readout & inline SVG curve preview
- **Choice:**
  - Header readout renders curved `%`, voltage (`V`), and raw Hub `0x06` (`hub X%`) together (e.g., `Battery: 52% (7.65V · hub 100%)`, gracefully showing `--` for missing parts).
  - Add a compact `Battery Type` section in `BenchApp` (e.g., `BatteryCurvePreview` helper in `src/bench/BatteryCurvePreview.tsx`) with `Alkaline (6×AA)` and `NiMH (6×AA)` toggle buttons and an inline SVG plotting Pack Voltage (`5.0–9.6 V`) on the Y-axis vs. Battery Percentage (`0–100%`) on the X-axis (or `%` on Y, `V` on X — plotting `Voltage (V)` on X and `Battery (%)` on Y directly shows the lookup function `V → %`!).
  - Render the selected chemistry curve boldly, the alternate chemistry curve faintly for comparison, a dashed `10%` cutoff line, and—when `voltageMv !== null`—a highlighted dot at `(voltageV, curvedPct)` so the user immediately sees where the pack sits on the curve.
  - Before connecting, the selector toggles a local preview state so the user can still inspect both curves; once connected, clicking a chemistry calls `session.hub.updateParameters(profile.hubId, { batteryType })` so the profile persists and `BenchApp` updates live.

### 6. Exported constants & session API summary
- **`src/core/constants.ts`:** `HUB_BATTERY_CELL_COUNT = 6`, `HUB_VOLTAGE_DELTA_RAW = 10`, `HUB_VOLTAGE_RAW_MAX = 3893`, `HUB_VOLTAGE_SCALE_MV = 9600`, `LOW_BATTERY_CUTOFF_PCT = 10`, `LOW_BATTERY_WARNING_PCT = 20` (preserving existing driver/brake/watchdog/steer constants).
- **`src/core/battery-curves.ts`:** Exports `BATTERY_CURVES` (per-cell `(mv, pct)` LUTs for `'alkaline'` and `'nimh'`) and `estimateBatteryPctFromVoltage(voltageMv, batteryType, cellCount = HUB_BATTERY_CELL_COUNT)` returning clamped integer `0..100`.
- **`VehicleSession` (`src/session/*`):** `session.hub` exposes `getBatteryPct()`, `getHubBatteryPct()`, and `getVoltageMv()`. `session.getCapabilities().canEmergencyStop` requires `canPerformAction(state, 'emergencyStop') && connected`, while `session.drive.emergencyStop()` stays safe as a local no-op when disconnected.
- **`BenchApp`:** Renders `E-STOP` disabled (`disabled === true`) while `DISCONNECTED`, and exposes the `Alkaline` / `NiMH` selector with inline SVG discharge-curve preview and triple battery readout (`curved%`, `V`, `hub X%`).

## Risks / Trade-offs

- **[NiMH flat mid-charge plateau]** Between ~45% and ~80%, a 6× AA NiMH pack spans only ~70 mV (~12 mV/cell), which is comparable to ADC quantization (~25 mV at `HUB_VOLTAGE_DELTA_RAW = 10`), temperature drift, and brand variance. → *Mitigation:* Display pack voltage alongside curved `%` and raw `0x06` in Bench, and render the curve visually so the flat plateau is obvious to the operator; full (>85%) and low (<20%) zones remain well-resolved.
- **[Stale SoC during long continuous driving]** Because motor-load voltage samples are ignored for SoC updates, a very long uninterrupted full-throttle run won't drop `getBatteryPct()` until the vehicle returns to `READY` (or `EMERGENCY_STOP`). → *Mitigation:* `BenchApp` still displays live `getVoltageMv()` during driving, and normal RC driving frequently returns to idle/zero speed; the Hub's own hardware low-voltage shutdown remains as a final backstop.
- **[Legacy stored profiles in users' browsers]** Existing `localStorage` entries lack `batteryType`. → *Mitigation:* Under strict profile validation, entries missing `batteryType` are automatically deleted on load and re-seeded cleanly with `'alkaline'` on next connect.
- **[Existing tests asserting `HUB_VOLTAGE_DELTA_RAW = 40` or disconnected `canEmergencyStop`]** → *Mitigation:* Update affected unit/integration tests and add dedicated regression tests covering both curves, load-sag immunity, chemistry switching, and disconnected `canEmergencyStop === false`.
