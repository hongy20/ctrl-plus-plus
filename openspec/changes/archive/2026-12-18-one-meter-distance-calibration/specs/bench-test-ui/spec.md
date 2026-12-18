# Spec Delta

## REMOVED Requirements

### Requirement: Hardware bench test workspace
**Reason**: Updated Bench UI labels and scenarios from speed calibration (`Start 1m Speed Cal`, `Save Speed Cal`, speed correction) to distance calibration (`Start 1m Distance Cal`, `Save Distance Cal`, distance correction), and reflected session steering center updates after pre-drive straight-tracking trim.
**Migration**: Replaced by `Hardware bench test and distance-calibration workspace` below.

## ADDED Requirements

### Requirement: Hardware bench test and distance-calibration workspace
The bench workspace SHALL provide Hub Connect and Disconnect controls, a Hub LED section with named color buttons, and live telemetry with heading. It SHALL provide steering calibration with a homing summary, cancel-free 1-meter distance calibration with a ruler, distance correction preview, and fallback warning notices, plus calibration reset. It SHALL also provide drive and log controls, keeping distance calibration disabled until steering finishes.

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** the bench workspace opens.
- **THEN** a separate Hub LED section shows one button with a swatch for each named preset color, such as Pink, Red, and White. The section highlights the active hub color. When the operator clicks a button, the system sets that LED color on the hub.

#### Scenario: Distance calibration stays disabled until session steering calibration completes
- **WHEN** a hub connects with uncalibrated steering for the current session and the operator completes Steering Cal.
- **THEN** Start 1m Distance Cal stays disabled until Steering Cal finishes. Distance calibration then becomes enabled, and the homing summary shows the calibrated limits and center.

#### Scenario: Distance calibration adjusts distance via ruler and saves distance correction
- **WHEN** the operator starts 1-meter distance calibration, pre-drive straight-tracking trim confirms or refines the session center, the operator adjusts the ruler from 1.00 m to the measured distance, and clicks Save Distance Cal.
- **THEN** the workspace updates the displayed center if trimmed, shows a live preview of the distance correction, and provides no Cancel button. Once the run finishes, the system saves the selected distance.

#### Scenario: Missing orientation data shows a warning toast while falling back to homed center
- **WHEN** the operator starts 1-meter distance calibration and no hub orientation data arrives.
- **THEN** the workspace shows a dismissible warning toast in the fixed overlay explaining straight-tracking trim was skipped without moving controls, and proceeds with the homed center.

#### Scenario: Diagnostic log toggle and trace export work in the bench workspace
- **WHEN** the operator enables diagnostic logging and clicks Copy Trace.
- **THEN** the log view shows live session events. The workspace copies the trace to the clipboard, or shows the trace on screen if clipboard access fails.
