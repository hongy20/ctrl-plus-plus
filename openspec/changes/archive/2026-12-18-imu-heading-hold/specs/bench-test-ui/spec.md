# Spec Delta

## MODIFIED Requirements

### Requirement: Hardware bench test workspace
The bench workspace SHALL provide Hub Connect and Disconnect controls, a Hub LED section with named color buttons, and live telemetry with heading. It SHALL provide steering calibration with a homing summary, cancel-free 1-meter speed calibration with a ruler and correction preview, and calibration reset. It SHALL also provide drive and log controls, keeping speed calibration disabled until steering finishes.

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** the bench workspace opens.
- **THEN** a separate Hub LED section shows one button with a swatch for each named preset color, such as Pink, Red, and White. The section highlights the active hub color. When the operator clicks a button, the system sets that LED color on the hub.

#### Scenario: Speed calibration stays disabled until session steering calibration completes
- **WHEN** a hub connects with uncalibrated steering for the current session and the operator completes Steering Cal.
- **THEN** Start 1m Speed Cal stays disabled until Steering Cal finishes. Speed calibration then becomes enabled, and the homing summary shows the calibrated limits and center.

#### Scenario: Speed calibration adjusts distance via ruler and saves speed correction
- **WHEN** the operator starts 1-meter speed calibration, adjusts the ruler from 1.00 m to the measured distance, and clicks Save Speed Cal.
- **THEN** the workspace shows a live preview of the speed correction and provides no Cancel button. Once the run finishes, the system saves the selected distance.

#### Scenario: Diagnostic log toggle and trace export work in the bench workspace
- **WHEN** the operator enables diagnostic logging and clicks Copy Trace.
- **THEN** the log view shows live session events. The workspace copies the trace to the clipboard, or shows the trace on screen if clipboard access fails.
