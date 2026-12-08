# Spec Delta

## MODIFIED Requirements

### Requirement: Hardware bench test interface
`BenchApp` SHALL import only from `src/session/*` and `src/core/*` and expose Hub Connect/Disconnect, a dedicated Hub LED block with named LEGO preset colors, a Battery Type selector (`Alkaline` / `NiMH`) with an inline SVG discharge-curve preview, live state/battery (curved `%`, voltage, raw Hub `0x06` `%`)/temp/speed/encoder readouts, Steering and 1m Speed Calibration, Speed/Steer/Brake/`E-STOP`/`Resume`, and Debug Log toggle + Copy JSON Trace. `E-STOP` SHALL be disabled while disconnected.

#### Scenario: Bench UI operates solely through VehicleSession
- **WHEN** `BenchApp` connects, runs calibration, adjusts LED, changes battery type, drives, triggers E-STOP, or exports a debug trace
- **THEN** every action invokes `VehicleSession` (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) without importing `src/lwp/*` or `src/driver/*`

#### Scenario: Debug log toggle and JSON trace copy work in Bench UI
- **WHEN** the user enables debug logging on `BenchApp` and clicks Copy JSON Trace
- **THEN** `session.debugLog.setEnabled(true)` activates capture, live entries render, and the JSON trace from `session.debugLog.exportTraceJson()` is copied (or displayed if clipboard is unavailable)

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** `BenchApp` renders
- **THEN** a dedicated Hub LED section, separate from the Hub Connect/Disconnect block, shows one button per named preset color (e.g. `Pink`, `Red`, `White`) with a matching swatch, highlights the active profile's `ledColor`, and clicking a button calls `session.hub.setLed(<name>)`

#### Scenario: Bench header displays curved percentage, voltage, and raw Hub 0x06 reading together
- **WHEN** a connected Hub reports `0x06` = `100` and idle voltage `7626` mV under `alkaline`
- **THEN** `BenchApp` displays the curved percentage (`50%`), pack voltage (`7.63V`), and raw Hub `0x06` percentage (`hub 100%`) side-by-side in the battery readout

#### Scenario: Battery Type selector renders inline SVG discharge curve and persists selection
- **WHEN** the user views or switches between `Alkaline` and `NiMH` in `BenchApp`
- **THEN** an inline SVG chart displays the 6× AA Pack Voltage (V) vs. Battery (%) curve for the selected chemistry (plus a faint comparison curve and a live `(V, %)` marker dot when pack voltage is available), and when connected, selecting a battery type persists it via `session.hub.updateParameters(profile.hubId, { batteryType })` and immediately updates the curved percentage readout

#### Scenario: E-STOP button is disabled before a Hub connects
- **WHEN** `BenchApp` renders in `DISCONNECTED` state before any Hub is connected
- **THEN** the `E-STOP` button is disabled (`disabled === true`) and becomes enabled once a Hub connects
