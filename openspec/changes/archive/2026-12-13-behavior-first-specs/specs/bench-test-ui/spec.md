# Spec Delta

## REMOVED Requirements

### Requirement: Hardware bench test interface
**Reason**: Refactored requirement title and wording to describe observable bench workspace behavior without component or internal module names.
**Migration**: Replaced by `Hardware bench test workspace` below.

## ADDED Requirements

### Requirement: Hardware bench test workspace
The hardware bench workspace SHALL expose Hub Connect/Disconnect, a dedicated Hub LED section with named preset color buttons, live telemetry including heading, steering calibration with trim summary, steering-gated cancel-free 1-meter speed calibration with an interactive distance ruler and live correction preview, calibration reset, Speed/Steer/Brake/E-STOP/Resume controls, and diagnostic log controls.

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** the bench workspace renders
- **THEN** a dedicated Hub LED section separate from the connection block shows one button per named preset color (such as Pink, Red, and White) with a matching swatch, highlights the hub's active LED color, and clicking a button applies that color to the hub

#### Scenario: Speed calibration stays disabled until session steering calibration completes
- **WHEN** a hub connects with uncalibrated steering for the current session and the operator runs Steering Cal to completion
- **THEN** Start 1m Speed Cal stays disabled until Steering Cal finishes, after which speed calibration becomes available and the steering trim summary displays the calibration result

#### Scenario: Speed calibration adjusts distance via ruler and saves speed correction
- **WHEN** the operator starts 1-meter speed calibration (initializing the ruler to 1.00 m), drags or nudges the ruler to the measured floor distance, and clicks Save Speed Cal
- **THEN** the workspace displays a live speed-correction preview, offers no Cancel button, and saves the selected distance once the run completes

#### Scenario: Diagnostic log toggle and trace export work in the bench workspace
- **WHEN** the operator enables diagnostic logging and clicks Copy Trace
- **THEN** live session events render in the log view and the exported trace is copied to the clipboard (or shown on screen if clipboard access is unavailable)

## MODIFIED Requirements

### Requirement: Bench debug logging enabled by default
The hardware bench workspace SHALL start with diagnostic session logging enabled by default so events and hub traffic are recorded from the very first connection, while still allowing the operator to turn logging off with the diagnostic log toggle.

#### Scenario: Bench starts with debug logging on
- **WHEN** the bench page loads and the operator clicks Connect without changing the diagnostic log toggle
- **THEN** the diagnostic log toggle appears checked and the captured log already contains the connection's commands and hub traffic

#### Scenario: User can still disable bench debug logging
- **WHEN** the operator unchecks the diagnostic log toggle on the bench page
- **THEN** diagnostic logging turns off and no further entries are recorded

### Requirement: Bench feedback never shifts page layout
The hardware bench workspace SHALL display transient status, error, and safety notifications in a fixed overlay outside document flow so interactive controls never jump, auto-dismissing status notifications or letting the user tap to close them, while reserving fixed in-page slots for calibration summaries.

#### Scenario: Action error appears as a toast without moving controls
- **WHEN** Connect fails because the user cancelled Bluetooth pairing
- **THEN** a status toast in the fixed overlay displays the cancellation message, all in-page control sections remain stationary, and the toast dismisses automatically after a brief timeout

#### Scenario: Drive stall alert appears as a toast
- **WHEN** drive stall detection halts the vehicle
- **THEN** a `Blocked: drive stalled` alert toast appears in the fixed overlay without shifting page layout and clears on the next drive command

#### Scenario: Steering summary slot is always reserved
- **WHEN** no steering calibration result exists yet
- **THEN** the reserved steering summary slot displays `Steering Cal: --`
