# Spec Delta

## MODIFIED Requirements

### Requirement: Hardware bench test interface
`BenchApp` SHALL import only UI, `src/session/*`, and `src/core/*` modules (never `src/lwp/*` or `src/driver/*`), exposing Hub Connect/Disconnect, a dedicated Hub LED block, live state/battery/voltage/temp/speed/encoder readouts, Cancel-free 2-step Steering Cal (`Start`, `SteeringCalDial`, `Save`), Cancel-free 1m Speed Cal (`Start`, `SpeedCalRuler`, `Save`), `Reset Cal`, Speed/Steer/Brake/`E-STOP`/`Resume`, and Debug Log toggle + Copy JSON Trace.

#### Scenario: Bench UI operates solely through VehicleSession
- **WHEN** `BenchApp` connects, runs calibration, adjusts LED, drives, triggers E-STOP, or exports a debug trace
- **THEN** every action invokes `VehicleSession` (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) without importing `src/lwp/*` or `src/driver/*`

#### Scenario: Debug log toggle and JSON trace copy work in Bench UI
- **WHEN** the user enables debug logging on `BenchApp` and clicks Copy JSON Trace
- **THEN** `session.debugLog.setEnabled(true)` activates capture, live entries render, and the JSON trace from `session.debugLog.exportTraceJson()` is copied (or displayed if clipboard is unavailable)

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** `BenchApp` renders
- **THEN** a dedicated Hub LED section, separate from the Hub Connect/Disconnect block, shows one button per named preset color (e.g. `Pink`, `Red`, `White`) with a matching swatch, highlights the active profile's `ledColor`, and clicking a button calls `session.hub.setLed(<name>)`

#### Scenario: Bench UI runs 2-step steering calibration with live dial preview and save
- **WHEN** the user runs `Start Steering Cal`, adjusts `SteeringCalDial` while `caps.canPreviewSteeringCenter` is true, and clicks `Save Steering Cal`
- **THEN** `BenchApp` dispatches coalesced `session.calibration.previewSteeringCenter(trimDeg)` calls during adjustment, cancels pending coalesced previews before calling `session.calibration.saveSteering()` (and whenever leaving `CALIBRATING`), renders no Cancel button, and enables driving/steering once saved

#### Scenario: Bench UI adjusts measured speed distance via SpeedCalRuler and saves kCal
- **WHEN** the user runs `Start 1m Speed Cal` (resetting `SpeedCalRuler` to `1.00 m`), adjusts distance via `SpeedCalRuler`, and clicks `Save Speed Cal`
- **THEN** `BenchApp` displays the live `kCal` preview, renders no Cancel button, and calls `session.calibration.saveSpeed(measuredMeters)` with the ruler's selected value
