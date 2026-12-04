# Spec Delta

## Purpose

Provides the setup, personalization, calibration, and live protocol diagnostic views (`Connect`, `Calibrate`, and `Debug`) for pairing LEGO Hubs, configuring vehicle parameters, and inspecting telemetry.

## ADDED Requirements

### Requirement: Connect view pairing and hub personalization
While on `Connect`, the UI SHALL provide WebBLE connect/disconnect controls, inline Hub nickname editing, a 10-color LED picker (`1..10`) that persists `ledColor` and sends the volatile Hub LED command immediately, an active `HubProfile` summary card with a "Tweak / Calibrate" CTA navigating to `Calibrate`, and a Remembered Hubs list with Reset Calibration and Forget actions.

#### Scenario: Selecting LED color updates storage and hub hardware
- **WHEN** the user selects LED color `5` on `Connect` while connected
- **THEN** `ledColor` is persisted to the active `HubProfile` and `driver.setHubLed(5)` sends the volatile Hub LED command to the Hub

#### Scenario: Tweak / Calibrate CTA switches to Calibrate tab
- **WHEN** the user clicks "Tweak / Calibrate" on the active `HubProfile` card
- **THEN** the active tab switches to `Calibrate`

### Requirement: Calibrate view vehicle presets, routines, and parameter tweaks
While on `Calibrate`, the UI SHALL provide an official vehicle preset selector, an Auto-Calibrate Steering trigger with status feedback, a 2-step 1m Speed Calibration flow (`Start Run`, `Cancel Run` while calibrating, and `Save Measured (m)` enabled once the run completes), and validated numeric inputs for `tireDiameterMm`, `steeringClampRatio`, and `defaultBrakeIntensity`.

#### Scenario: Calibration actions disabled when disconnected, busy, or low battery
- **WHEN** the Hub is disconnected, `driverState === 'CALIBRATING'`, or battery is below `LOW_BATTERY_CUTOFF_PCT`
- **THEN** Auto-Calibrate Steering and Start 1m Run buttons are disabled (while `Cancel Run` remains enabled during speed calibration)

#### Scenario: Parameter tweaks validate and persist immediately
- **WHEN** the user enters a valid wheel diameter, steering clamp ratio, or brake intensity on `Calibrate`
- **THEN** the active `HubProfile` updates in storage immediately and reflects across tabs

### Requirement: Debug view manual actuators and LWP inspector
While on `Debug`, the UI SHALL provide Forward/Reverse presets, a manual steering slider (disabled unless `READY`/`DRIVING` and `isSteeringReady()` is `true`), Brake button, live encoder telemetry, and Hub Properties/Attached I/O tables. Manual controls block below `LOW_BATTERY_CUTOFF_PCT`. Leaving `Debug` cancels pending commands and calls `brake()` plus `setSteering(0)` (when steering is ready) while keeping BLE connected.

#### Scenario: Debug inspector renders live properties, ports, and telemetry
- **WHEN** Hub Properties (`0x01..0x0D`), Attached I/O (`0x04`), and encoder telemetry (`0x45`) arrive
- **THEN** `Debug` renders the current port angles/speeds, property values, and attached I/O type IDs

#### Scenario: Navigating away from Debug stops active manual motion
- **WHEN** a Forward/Reverse speed preset or manual steering is active on `Debug` and the user switches to `Connect`
- **THEN** pending Debug actuator writes cancel and `driver.brake()` plus `driver.setSteering(0)` (when steering is ready) run while preserving the BLE session
