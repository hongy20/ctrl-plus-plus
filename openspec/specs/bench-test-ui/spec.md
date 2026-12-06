# bench-test-ui Specification

## Purpose

Provides a minimal functional hardware bench UI (`src/bench/BenchApp.tsx`) mounted at `src/main.tsx` so all core driver, calibration, safety, and debug-logging capabilities can be verified directly on physical `42124` hardware before building the full mobile cockpit HUD.

## Requirements

### Requirement: Hardware bench test interface
`BenchApp` SHALL import only from `src/session/*` and `src/core/*` and expose minimal controls for Hub Connect/Disconnect, LED colors `1..10`, live state/battery/voltage/temp/speed/encoder readouts, Steering Calibration, 1m Speed Calibration (`Start`, `Save`, `Cancel`, `Reset`), Speed/Steer/Brake/`E-STOP`/`Resume`, and Debug Log toggle + Copy JSON Trace.

#### Scenario: Bench UI operates solely through VehicleSession
- **WHEN** `BenchApp` connects, runs calibration, adjusts LED, drives, triggers E-STOP, or exports a debug trace
- **THEN** every action invokes `VehicleSession` (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) without importing `src/lwp/*` or `src/driver/*`

#### Scenario: Debug log toggle and JSON trace copy work in Bench UI
- **WHEN** the user enables debug logging on `BenchApp` and clicks Copy JSON Trace
- **THEN** `session.debugLog.setEnabled(true)` activates capture, live entries render, and the JSON trace from `session.debugLog.exportTraceJson()` is copied (or displayed if clipboard is unavailable)
