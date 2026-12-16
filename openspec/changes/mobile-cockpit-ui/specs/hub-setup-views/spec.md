# Spec Delta

## Purpose

Provides Connect, Calibrate, and Debug views for pairing LEGO hubs, editing names and LED colors, calibrating steering and speed, tuning parameters, and viewing telemetry.

## ADDED Requirements

### Requirement: Connect view pairing and hub personalization
On the Connect view, the app SHALL provide Bluetooth connect and disconnect buttons, inline nickname editing, and a 10-color LED preset picker. It SHALL also show an active profile card with a Tweak / Calibrate shortcut and a Remembered Hubs list with Reset Calibration and Forget actions.

#### Scenario: Selecting LED color updates storage and hub hardware
- **WHEN** the user selects the `cyan` preset color on the Connect view while connected.
- **THEN** the hub profile saves `cyan` and a temporary Hub LED command immediately sets the hub light to cyan.

#### Scenario: Tweak / Calibrate CTA switches to Calibrate tab
- **WHEN** the user clicks Tweak / Calibrate on the active hub profile card.
- **THEN** the active tab switches to Calibrate.

### Requirement: Calibrate view vehicle presets, routines, and parameter tweaks
On Calibrate, the app SHALL provide an official LEGO preset selector, Auto-Calibrate Steering with status, and a validated tire diameter input. It SHALL also provide a two-step 1-meter speed flow with Start Run, Cancel Run while calibrating, and Save Measured after completion.

#### Scenario: Calibration actions disabled when disconnected, busy, or low battery
- **WHEN** the hub is disconnected, calibration runs already, or battery is below the `10%` cutoff.
- **THEN** the app disables Auto-Calibrate Steering and Start 1m Run buttons. Cancel Run stays enabled during an active speed calibration run.

#### Scenario: Parameter tweaks validate and persist immediately
- **WHEN** the user enters a valid tire diameter on Calibrate.
- **THEN** the active hub profile saves immediately and updates across all views.

### Requirement: Debug view manual actuators and diagnostic inspector
On Debug, the app SHALL provide Forward and Reverse speed presets, a steering slider gated on readiness, Brake, telemetry, status tables, and log export. Leaving Debug SHALL cancel pending actuator updates and brake plus center steering while keeping Bluetooth connected.

#### Scenario: Debug inspector renders live properties, ports, and telemetry
- **WHEN** hub identity, attached device details, and live motor telemetry arrive.
- **THEN** Debug shows current motor angles and speeds, hub properties, and attached device types.

#### Scenario: Navigating away from Debug stops active manual motion
- **WHEN** a Forward or Reverse speed preset or manual steering runs on Debug and the user switches to Connect.
- **THEN** pending Debug actuator commands cancel. Progressive braking and calibrated steering centering run safely while Bluetooth stays open.
