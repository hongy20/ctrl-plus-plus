# Spec Delta

## MODIFIED Requirements

### Requirement: Hardware bench test workspace
The bench workspace SHALL provide Hub Connect and Disconnect controls, a Hub LED section, an Alkaline/NiMH battery selector, and a discharge curve chart. It SHALL show live battery readouts (curved %, voltage, raw hub %), steering and cancel-free speed calibration, and reset. It SHALL also provide drive controls (E-STOP disabled while disconnected) and log controls.

#### Scenario: LED controls live in their own block and are labeled by color name
- **WHEN** the bench workspace opens.
- **THEN** a separate Hub LED section shows one button with a swatch for each named preset color, such as Pink, Red, and White. The section highlights the active hub color. When the operator clicks a button, the system sets that LED color on the hub.

#### Scenario: Speed calibration stays disabled until session steering calibration completes
- **WHEN** a hub connects with uncalibrated steering for the current session and the operator completes Steering Cal.
- **THEN** Start 1m Speed Cal stays disabled until Steering Cal finishes. Speed calibration then becomes enabled, and the trim summary shows the calibration result.

#### Scenario: Speed calibration adjusts distance via ruler and saves speed correction
- **WHEN** the operator starts 1-meter speed calibration, adjusts the ruler from 1.00 m to the measured distance, and clicks Save Speed Cal.
- **THEN** the workspace shows a live preview of the speed correction and provides no Cancel button. Once the run finishes, the system saves the selected distance.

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
