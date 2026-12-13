# bench-test-ui Specification

## Purpose

Provides a minimal functional hardware bench UI (`src/bench/BenchApp.tsx`) mounted at `src/main.tsx` so all core driver, calibration, safety, and debug-logging capabilities can be verified directly on physical `42124` hardware before building the full mobile cockpit HUD.

## Requirements

### Requirement: Hardware bench test interface
`BenchApp` SHALL import only UI, `src/session/*`, and `src/core/*` modules (never `src/lwp/*` or `src/driver/*`), exposing Hub Connect/Disconnect, Hub LED block, live telemetry including Heading, `Run Steering Cal` (`->` IMU trim summary), steering-gated Cancel-free 1m Speed Cal (`Start`, `SpeedCalRuler`, `Save`), `Reset Cal`, Speed/Steer/Brake/`E-STOP`/`Resume`, and Debug Log controls.

#### Scenario: Bench UI operates solely through VehicleSession
- **WHEN** `BenchApp` connects, runs calibration, adjusts LED, drives, triggers E-STOP, or exports a debug trace
- **THEN** every action invokes `VehicleSession` (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`) without importing `src/lwp/*` or `src/driver/*`

#### Scenario: Debug log toggle and JSON trace copy work in Bench UI
- **WHEN** the user enables debug logging on `BenchApp` and clicks Copy JSON Trace
- **THEN** `session.debugLog.setEnabled(true)` activates capture, live entries render, and the JSON trace from `session.debugLog.exportTraceJson()` is copied (or displayed if clipboard is unavailable)

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** `BenchApp` renders
- **THEN** a dedicated Hub LED section, separate from the Hub Connect/Disconnect block, shows one button per named preset color (e.g. `Pink`, `Red`, `White`) with a matching swatch, highlights the active profile's `ledColor`, and clicking a button calls `session.hub.setLed(<name>)`

#### Scenario: Bench UI gates 1m Speed Cal until Steering Cal completes and shows IMU summary
- **WHEN** the hub connects in `READY` with `isSteeringReady() === false`, the user clicks `Run Steering Cal`, and IMU-trimmed calibration completes
- **THEN** `Start 1m Speed Cal` is disabled until `Run Steering Cal` completes (`caps.canStartSpeedCalibration === true`), and `BenchApp` displays the IMU trim summary (`rawCenterPos`, `finalCenterPos`, `Δyaw`, `attempts`)

#### Scenario: Bench UI adjusts measured speed distance via SpeedCalRuler and saves kCal
- **WHEN** the user runs `Start 1m Speed Cal` (resetting `SpeedCalRuler` to `1.00 m`), adjusts distance via `SpeedCalRuler`, and clicks `Save Speed Cal`
- **THEN** `BenchApp` displays the live `kCal` preview, renders no Cancel button, and calls `session.calibration.saveSpeed(measuredMeters)` with the ruler's selected value

### Requirement: Bench debug logging enabled by default
The Bench composition root (`src/main.tsx`) SHALL construct its `DebugLogger` with capture enabled, so `BenchApp` starts with debug logging ON and records traces from the first Connect. The user can still turn it off with the Debug Log toggle.

#### Scenario: Bench starts with debug logging on
- **WHEN** the Bench page loads and the user clicks Connect without touching the Debug Log toggle
- **THEN** the Debug Log toggle renders checked, and `session.debugLog.getEntries()` contains the connect `cmd`, `tx`, and `rx` entries

#### Scenario: User can still disable bench debug logging
- **WHEN** the user unchecks the Debug Log toggle on the Bench page
- **THEN** `session.debugLog.isEnabled()` returns `false` and no further entries are captured

### Requirement: Bench feedback never shifts page layout
`BenchApp` SHALL render transient status, error, and safety messages (action errors, unexpected disconnect, low-battery cutoff, `Blocked: drive stalled`) as toasts in a fixed overlay outside document flow, preserving `role="status"`/`role="alert"`; status toasts SHALL auto-dismiss or dismiss on tap. In-flow result slots (e.g. steering summary) SHALL be always reserved with a placeholder.

#### Scenario: Action error appears as a toast without moving controls
- **WHEN** `Connect` fails with `User cancelled the requestDevice() chooser.`
- **THEN** a `role="status"` toast inside the fixed toast stack shows `Connect: User cancelled the requestDevice() chooser.`, the in-flow sections are unchanged, and the toast auto-dismisses after `STATUS_TOAST_MS`

#### Scenario: Drive stall alert appears as a toast
- **WHEN** drive stall detection blocks the drive
- **THEN** `Blocked: drive stalled` renders as a `role="alert"` toast in the fixed toast stack and clears on the next drive command

#### Scenario: Steering summary slot is always reserved
- **WHEN** no steering calibration result exists yet
- **THEN** the steering summary slot renders `Steering Cal: --`
