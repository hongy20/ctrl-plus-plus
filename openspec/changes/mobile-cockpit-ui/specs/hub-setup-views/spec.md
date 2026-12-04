# Spec Delta

## Purpose

Provides the setup, personalization, calibration, and live protocol diagnostic views (`Connect`, `Calibrate`, and `Debug`) for pairing LEGO Hubs, configuring vehicle parameters, and inspecting telemetry.

## ADDED Requirements

### Requirement: Connect view pairing and hub personalization
While on `Connect`, the UI SHALL provide WebBLE connect/disconnect controls, inline Hub nickname editing, a 10-color LED picker (`1..10`) that persists `ledColor` and sends the volatile Hub LED command immediately, an active `HubProfile` summary card with a "Tweak / Calibrate" CTA navigating to `Calibrate`, and a Remembered Hubs list with Reset Calibration and Forget actions.

#### Scenario: Selecting LED color updates storage and hub hardware
- **WHEN** the user selects LED color `5` on `Connect` while connected
- **THEN** `ledColor` is persisted to the active `HubProfile` and `SetHubLed(5)` is sent to the Hub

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
While on `Debug`, the UI SHALL provide Forward/Reverse speed preset buttons, a manual steering slider (disabled unless `READY`/`DRIVING` and steering is calibrated), a progressive Brake button, live drive/steer encoder telemetry readouts, and live tables for decoded Hub Properties and Attached I/O ports. Manual actuator controls SHALL be blocked below `LOW_BATTERY_CUTOFF_PCT` and SHALL be eligible at or above that level when their other readiness conditions are met.

#### Scenario: Debug inspector renders live properties, ports, and telemetry
- **WHEN** Hub Properties (`0x01..0x0D`), Attached I/O (`0x04`), and encoder telemetry (`0x45`) arrive
- **THEN** `Debug` renders the current port angles/speeds, property values, and attached I/O type IDs
