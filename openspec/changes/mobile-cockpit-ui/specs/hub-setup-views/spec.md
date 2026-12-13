# Spec Delta

## Purpose

Provides the Connect, Calibrate, and Debug views for pairing LEGO hubs, personalizing hub names and LED colors, calibrating steering and speed, tuning vehicle parameters, and inspecting live telemetry.

## ADDED Requirements

### Requirement: Connect view pairing and hub personalization
While on the Connect view, the app SHALL provide Bluetooth connect and disconnect controls, inline hub nickname editing, a 10-color LEGO LED preset picker that saves the choice and updates the hub light immediately, an active profile summary card with a Tweak / Calibrate shortcut to Calibrate, and a Remembered Hubs list with Reset Calibration and Forget actions.

#### Scenario: Selecting LED color updates storage and hub hardware
- **WHEN** the user selects the `cyan` preset color on the Connect view while connected
- **THEN** the hub profile saves `cyan` and a temporary Hub LED command immediately sets the hub light to cyan

#### Scenario: Tweak / Calibrate CTA switches to Calibrate tab
- **WHEN** the user clicks Tweak / Calibrate on the active hub profile card
- **THEN** the active tab switches to Calibrate

### Requirement: Calibrate view vehicle presets, routines, and parameter tweaks
While on the Calibrate view, the app SHALL provide an official LEGO vehicle preset selector, an Auto-Calibrate Steering button with status feedback, a two-step 1-meter speed calibration flow (Start Run, Cancel Run while calibrating, and Save Measured distance once the run completes), and validated numeric inputs for tire diameter, steering limit ratio, and default braking intensity.

#### Scenario: Calibration actions disabled when disconnected, busy, or low battery
- **WHEN** the hub is disconnected, calibration is already running, or battery is below the `10%` cutoff
- **THEN** Auto-Calibrate Steering and Start 1m Run buttons are disabled (while Cancel Run remains enabled during an active speed calibration run)

#### Scenario: Parameter tweaks validate and persist immediately
- **WHEN** the user enters a valid tire diameter, steering limit ratio, or default braking intensity on Calibrate
- **THEN** the active hub profile saves immediately and reflects across all views

### Requirement: Debug view manual actuators and diagnostic inspector
While on the Debug view, the app SHALL provide Forward and Reverse speed presets, a manual steering slider disabled unless steering is ready, a Brake button, live wheel telemetry, hub status and attached device tables, and diagnostic recording toggle and trace export; leaving Debug SHALL cancel pending actuator updates and brake plus center steering while keeping Bluetooth connected.

#### Scenario: Debug inspector renders live properties, ports, and telemetry
- **WHEN** hub identity, attached device details, and live motor telemetry arrive
- **THEN** Debug displays current motor angles and speeds, hub properties, and attached device types

#### Scenario: Navigating away from Debug stops active manual motion
- **WHEN** a Forward or Reverse speed preset or manual steering is active on Debug and the user switches to Connect
- **THEN** pending Debug actuator commands cancel, progressive braking and steering centering (when calibrated) run safely, and the Bluetooth connection stays open
