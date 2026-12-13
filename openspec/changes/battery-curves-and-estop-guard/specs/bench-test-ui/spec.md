# Spec Delta

## MODIFIED Requirements

### Requirement: Hardware bench test workspace
The hardware bench workspace SHALL expose Hub Connect/Disconnect, a dedicated Hub LED section, an Alkaline/NiMH battery type selector with an inline discharge-curve preview, live state and triple battery readouts (curved %, pack voltage, raw hub %), steering and cancel-free 1-meter speed calibration with distance ruler, calibration reset, drive/brake/E-STOP/Resume controls (E-STOP disabled while disconnected), and diagnostic log controls.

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

#### Scenario: Bench header displays curved percentage, voltage, and raw hub battery reading together
- **WHEN** a connected hub under Alkaline chemistry reports `100%` raw hub battery and an idle pack voltage of `7.63 V`
- **THEN** the bench workspace displays the curved estimate (`50%`), pack voltage (`7.63V`), and raw hub percentage (`hub 100%`) side-by-side in the battery readout

#### Scenario: Battery type selector renders inline discharge curve and persists selection
- **WHEN** the operator views or switches between `Alkaline` and `NiMH` in the bench workspace
- **THEN** an inline voltage-versus-percentage discharge curve chart renders for the selected 6-cell AA chemistry (with a faint comparison curve and a live marker dot when voltage is available), and when connected, selecting a chemistry saves it to the hub profile and immediately updates the curved battery percentage

#### Scenario: E-STOP button is disabled before a hub connects
- **WHEN** the bench workspace renders while disconnected before any hub connects
- **THEN** the E-STOP button is disabled and becomes enabled once a hub connects
