# bench-test-ui Specification

## Purpose

Provides a minimal hardware bench workspace to test hub connection, calibration, driving, safety controls, telemetry, and diagnostic logs on LEGO vehicles.

## Requirements

### Requirement: Bench debug logging enabled by default
The bench workspace SHALL start with diagnostic logging enabled by default to record events and hub traffic from the first connection. The operator SHALL remain able to turn logging off with the diagnostic log toggle.

#### Scenario: Bench starts with debug logging on
- **WHEN** the bench page opens and the operator clicks Connect without changing the diagnostic log toggle.
- **THEN** the diagnostic log toggle shows as checked. The log already contains the connection commands and hub traffic.

#### Scenario: User can still disable bench debug logging
- **WHEN** the operator unchecks the diagnostic log toggle on the bench page.
- **THEN** diagnostic logging turns off and records no more entries.

### Requirement: Bench feedback never shifts page layout
The bench workspace SHALL show temporary status, error, and safety notices in a fixed overlay outside the page flow so controls do not move. The workspace SHALL close status notices automatically or on tap, and SHALL reserve fixed slots for calibration summaries.

#### Scenario: Action error appears as a toast without moving controls
- **WHEN** Connect fails because the user cancels Bluetooth pairing.
- **THEN** a status notice in the fixed overlay shows the cancel message. All page control sections stay stationary, and the notice closes after a brief delay.

#### Scenario: Drive stall alert appears as a toast
- **WHEN** drive stall detection stops the vehicle.
- **THEN** a `Blocked: drive stalled` notice appears in the fixed overlay without moving page controls. The notice clears on the next drive command.

#### Scenario: Steering summary slot is always reserved
- **WHEN** no steering calibration result exists yet.
- **THEN** the reserved steering summary slot shows `Steering Cal: --`.

### Requirement: Hardware bench test and distance-calibration workspace
The bench workspace SHALL provide Hub Connect/Disconnect, a named-color Hub LED section, battery type selector, live battery/heading telemetry, and steering calibration with a homing summary. It SHALL provide cancel-free 1-meter distance calibration, an anytime ruler synced to the active profile, fallback warnings, calibration reset, drive/log controls, and disabled E-STOP while disconnected.

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** the bench workspace opens.
- **THEN** a separate Hub LED section shows one button with a swatch for each named preset color, such as Pink, Red, and White. The section highlights the active hub color. When the operator clicks a button, the system sets that LED color on the hub.

#### Scenario: Distance calibration stays disabled until session steering calibration completes
- **WHEN** a hub connects with uncalibrated steering for the current session and the operator completes Steering Cal.
- **THEN** Start 1m Distance Cal stays disabled until Steering Cal finishes. Distance calibration then becomes enabled, and the homing summary shows the calibrated limits and center.

#### Scenario: Distance calibration adjusts distance via ruler and saves distance correction
- **WHEN** the operator connects to a hub, adjusts the ruler and clicks Save Distance Cal before or after running 1-meter distance calibration, or runs Start 1m Distance Cal to reset distance correction.
- **THEN** the ruler and Save Distance Cal are enabled whenever connected outside Calibrating and synced to the active profile's current distance correction. Start 1m Distance Cal updates the displayed center if trimmed, resets distance correction to `1.0`, provides no Cancel button, and returns straight to Ready.

#### Scenario: Missing orientation data shows a warning toast while falling back to homed center
- **WHEN** the operator starts 1-meter distance calibration and no hub orientation data arrives.
- **THEN** the workspace shows a dismissible warning toast in the fixed overlay explaining straight-tracking trim was skipped without moving controls, and proceeds with the homed center.

#### Scenario: Diagnostic log toggle and trace export work in the bench workspace
- **WHEN** the operator enables diagnostic logging and clicks Copy Trace.
- **THEN** the log view shows live session events. The workspace copies the trace to the clipboard, or shows the trace on screen if clipboard access fails.

#### Scenario: Bench header displays curved percentage, voltage, and raw hub battery reading together
- **WHEN** a connected hub using Alkaline chemistry reports `100%` raw hub battery and an idle pack voltage of `7.63 V`.
- **THEN** the bench workspace shows the curved estimate (`50%`), pack voltage (`7.63V`), and raw hub percentage (`hub 100%`) together in the battery readout.

#### Scenario: Battery type selector renders inline discharge curve and persists selection
- **WHEN** the operator views or switches between `Alkaline` and `NiMH` in the bench workspace.
- **THEN** an inline voltage-versus-percentage curve chart shows the selected 6-cell AA chemistry with a faint comparison curve and a live marker when voltage exists. While connected, selecting a chemistry saves it to the hub profile and updates the curved battery percentage.

#### Scenario: E-STOP button is disabled before a hub connects
- **WHEN** the bench workspace opens while disconnected before any hub connects.
- **THEN** the E-STOP button is disabled. Once a hub connects, the E-STOP button becomes enabled.

### Requirement: Workspace switcher between hardware bench and motion sandbox
The bench page SHALL provide a top-level view switcher between the hardware bench workspace and the motion sandbox workspace, opening on the hardware bench workspace by default. Switching views SHALL not reload the page or disconnect an active hub, and the motion sandbox workspace SHALL operate purely on simulated state without sending motor commands to a connected hub.

#### Scenario: Page opens on the hardware bench workspace by default
- **WHEN** the operator opens the app.
- **THEN** the top-level view switcher shows both the hardware bench and motion sandbox options, with the hardware bench workspace active by default.

#### Scenario: Switching between the hardware bench and motion sandbox preserves an active hub connection without sending hub motor commands from the motion sandbox
- **WHEN** a hub is connected and the operator switches from the hardware bench workspace to the motion sandbox workspace, uses tilt steering, gears, and braking, and switches back.
- **THEN** the page does not reload, the hub connection stays active, and the motion sandbox sends no drive, brake, or steering commands to the hub.
