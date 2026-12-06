# bench-test-ui Specification

## Purpose

Provides a minimal functional hardware bench UI (`src/bench/BenchApp.tsx`) mounted at `src/main.tsx` so all core driver, calibration, safety, and debug-logging capabilities can be verified directly on physical `42124` hardware before building the full mobile cockpit HUD.

## Requirements

### Requirement: Hardware bench test interface
`BenchApp` SHALL import only from `src/session/*` and `src/core/*` and expose minimal controls for Hub Connect/Disconnect, a dedicated Hub LED block with one button per named LEGO preset color, live state/battery/voltage/temp/speed/encoder readouts, Steering Calibration, 1m Speed Calibration (`Start`, `Save`, `Cancel`, `Reset`), Speed/Steer/Brake/`E-STOP`/`Resume`, and Debug Log toggle + Copy JSON Trace.

#### Scenario: Bench UI operates solely through VehicleSession
- **WHEN** `BenchApp` connects, runs calibration, adjusts LED, drives, triggers E-STOP, or exports a debug trace
- **THEN** every action invokes `VehicleSession` (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) without importing `src/lwp/*` or `src/driver/*`

#### Scenario: Debug log toggle and JSON trace copy work in Bench UI
- **WHEN** the user enables debug logging on `BenchApp` and clicks Copy JSON Trace
- **THEN** `session.debugLog.setEnabled(true)` activates capture, live entries render, and the JSON trace from `session.debugLog.exportTraceJson()` is copied (or displayed if clipboard is unavailable)

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** `BenchApp` renders
- **THEN** a dedicated Hub LED section, separate from the Hub Connect/Disconnect block, shows one button per named preset color (e.g. `Pink`, `Red`, `White`) with a matching swatch, highlights the active profile's `ledColor`, and clicking a button calls `session.hub.setLed(<name>)`

### Requirement: Bench debug logging enabled by default
The Bench composition root (`src/main.tsx`) SHALL construct its `DebugLogger` with capture enabled, so `BenchApp` starts with debug logging ON and records traces from the first Connect. The user can still turn it off with the Debug Log toggle.

#### Scenario: Bench starts with debug logging on
- **WHEN** the Bench page loads and the user clicks Connect without touching the Debug Log toggle
- **THEN** the Debug Log toggle renders checked, and `session.debugLog.getEntries()` contains the connect `cmd`, `tx`, and `rx` entries

#### Scenario: User can still disable bench debug logging
- **WHEN** the user unchecks the Debug Log toggle on the Bench page
- **THEN** `session.debugLog.isEnabled()` returns `false` and no further entries are captured
