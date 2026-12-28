# vehicle-control-ui Specification

## Purpose

Provides the root three-step vehicle control wizard with hub setup, calibration, a fullscreen landscape driving cockpit, a read-only three-pod automotive instrument cluster, center-console recovery switches, and isolated workspace navigation.

## Requirements

### Requirement: Root workspace routing, navigation menu, and route-change disconnection
The app root SHALL open Vehicle Control at Step 1 with logging off. Workspaces SHALL use clean path URLs without hash anchors and support browser history navigation. Outside driving, a top header SHALL show `Ctrl++`, inline progress dots with step name on Steps 1–2 and Step 3 standby, and a menu button with a vertically centered three-bar icon. Menu entries SHALL omit route strings. Switching workspaces SHALL disconnect Bluetooth and reset to Step 1. Hardware Bench SHALL auto-enable logging.

#### Scenario: App root opens Vehicle Control at Step 1 with diagnostic logging off
- **WHEN** the user opens the app root.
- **THEN** Vehicle Control displays Step 1, the top header shows `Ctrl++` on the top left, the inline progress-dot stepper highlights Step 1 (`Connect`) with no three-column step boxes, the top-right navigation menu button renders a vertically centered three-bar icon, and diagnostic logging starts off by default.

#### Scenario: Switching among workspaces disconnects Bluetooth and resets Vehicle Control to Step 1
- **WHEN** a hub is connected in Vehicle Control, Hardware Bench, or Motion Lab and the user switches to another workspace via the navigation menu or browser back and forward navigation.
- **THEN** the navigation menu displays workspace titles and descriptions with no hash or path strings, the URL updates to the matching clean workspace path without a hash anchor, and the app disconnects the active hub link immediately. Hardware Bench and Motion Lab keep the top-left `Ctrl++` header and top-right navigation menu without the wizard stepper. Selecting Hardware Bench enables diagnostic logging automatically with minified single-line JSON trace export, selecting Motion Lab or Vehicle Control turns diagnostic logging off, and returning to Vehicle Control opens Step 1 disconnected.

#### Scenario: Navigation menu stays hidden during active Step 3 driving
- **WHEN** the user starts the Step 3 driving session.
- **THEN** both the top-left `Ctrl++` header (with stepper) and the top-right navigation menu stay hidden both while driving and while the recoverable Emergency Stop overlay is shown.

### Requirement: Wizard Step 1 hub connection and setup
Disconnected Step 1 SHALL guide connection in cyan theme. Connected Step 1 SHALL show hub name, battery with a red-to-green bar, voltage, temperature, battery type, ten-color LED, Disconnect, and `Next`. Choosing or loading an LED color SHALL update the full app theme and browser theme color. Below `10%` battery, it SHALL warn inline, disable `Next`, and keep battery type and Disconnect usable.

#### Scenario: Disconnected Step 1 guides hub connection
- **WHEN** Step 1 opens with no connected hub.
- **THEN** Step 1 shows connection guidance and a Connect button without displaying calibration or driving controls, using the default cyan theme across background, surfaces, accents, and browser theme color until a hub or color is selected.

#### Scenario: Connected Step 1 displays hub details and saves battery type and LED color
- **WHEN** the user connects a hub on Step 1, selects a battery chemistry, chooses a Hub LED color, and clicks `Next`.
- **THEN** Step 1 displays hub name, curved battery percentage with a color-coded bar (red when low, orange/amber/lime in between, and green when full), pack voltage, and temperature. Battery chemistry and Hub LED color save to the active hub profile (with LED color sent as a session-only command), the entire app immediately updates its background, surfaces, borders, header, tracks, muted text, accents, and browser theme color across Steps 1–3 and other workspaces, and `Next` opens Step 2.

#### Scenario: Low battery below cutoff on Step 1 disables Next while keeping chemistry switching active
- **WHEN** a connected hub on Step 1 has effective battery below `10%`.
- **THEN** Step 1 displays an inline low-battery warning, renders the battery bar in red, disables `Next`, keeps Disconnect and battery chemistry selection active so the user can correct chemistry, and does not show the full-screen restart error overlay.

### Requirement: Wizard Step 2 required steering calibration and collapsible distance calibration
Step 2 SHALL fit portrait or landscape without fullscreen. It SHALL offer `Back`, required session steering calibration with a fixed summary slot, and a collapsed optional 1-meter distance calibration section (drive, ruler, save). `Next` SHALL stay disabled until steering calibration completes, then open Step 3 standby without fullscreen.

#### Scenario: Steering calibration summary stays fixed and gates Next
- **WHEN** Step 2 opens before session steering calibration runs and the user later completes steering calibration.
- **THEN** the reserved steering summary slot starts with a placeholder without shifting layout, `Next` stays disabled until steering calibration succeeds, and completing calibration updates the summary and enables `Next`.

#### Scenario: Optional 1-meter distance calibration starts collapsed and expands on demand
- **WHEN** Step 2 opens and the user expands the optional 1-meter distance calibration section.
- **THEN** the section starts collapsed by default. Expanding it reveals the 1-meter drive action (gated on steering calibration), the interactive distance ruler, and the save button.

#### Scenario: Back returns to Step 1 and Next opens Step 3 pre-session standby without fullscreen
- **WHEN** the user clicks `Back` on Step 2, or clicks `Next` after steering calibration finishes.
- **THEN** `Back` returns to Step 1 while keeping the hub connected, and `Next` opens Step 3 pre-session standby without requesting fullscreen.

### Requirement: Wizard Step 3 pre-session standby, fullscreen landscape lock, and safety overlays
Step 3 SHALL open on responsive standby with readiness info, the top-right menu, inactive tilt steering, and `Start`. `Start` SHALL lock fullscreen landscape where supported, hide the menu, and fit `100%` without scrolling. Exiting fullscreen or portrait rotation without fullscreen SHALL trigger Emergency Stop with `Resume` and `Exit`. Disconnect or low battery on Steps 2–3 SHALL override that overlay with `Restart` back to Step 1.

#### Scenario: Pre-session standby shows Start and navigation menu without tilt steering
- **WHEN** the user enters Step 3 from Step 2.
- **THEN** the responsive pre-session standby screen displays hub readiness, the top-right navigation menu, and the `Start` button. Phone tilt does not steer the vehicle yet.

#### Scenario: Start enters fullscreen landscape driving without scrolling or navigation menu
- **WHEN** the user taps `Start` on Step 3 pre-session standby.
- **THEN** the app activates the driving session, requests fullscreen and landscape lock where supported, hides the navigation menu, and fits the driving cockpit to `100%` of the viewport with no scrolling in any direction.

#### Scenario: Exiting fullscreen triggers Emergency Stop and Resume re-enters fullscreen landscape
- **WHEN** fullscreen exits during an active Step 3 driving session, and the user then taps `Resume` on the overlay.
- **THEN** Emergency Stop triggers immediately and the overlay displays `Resume` and `Exit` without the navigation menu. Tapping `Resume` requests fullscreen and landscape again, resets Emergency Stop, and dismisses the overlay.

#### Scenario: Exiting from the Emergency Stop overlay disconnects and returns to Step 1
- **WHEN** the Step 3 Emergency Stop overlay is visible and the user taps `Exit`.
- **THEN** fullscreen exits without triggering another fault overlay, the active Bluetooth hub connection disconnects, and Vehicle Control returns to Step 1.

#### Scenario: Portrait rotation triggers Emergency Stop when fullscreen is unavailable
- **WHEN** the device does not support fullscreen mode (such as standalone mobile web app mode) and rotates from landscape to portrait during an active Step 3 driving session.
- **THEN** Emergency Stop triggers immediately and the `Resume` overlay prompts the user to return to landscape before resuming while keeping `Exit` available.

#### Scenario: Disconnect or low-battery cutoff overrides Emergency Stop with Restart overlay
- **WHEN** Bluetooth disconnects unexpectedly or effective battery drops below `10%` during Step 2 or Step 3 (even while the Emergency Stop `Resume` overlay is visible).
- **THEN** an error overlay replaces any `Resume` overlay with the fault message and a `Restart` button. Clicking `Restart` exits fullscreen if active and returns to Step 1.

### Requirement: Read-only 3-pod automotive instrument cluster without layout shift
Active Step 3 SHALL show a read-only three-section cluster with five fixed telltales (no flip) and no virtual stage or buttons. Left pod SHALL show a red-to-green battery gauge and temperature without voltage. Center SHALL be semi-transparent with an enlarged racing yoke synced to live vehicle steering and a tilt needle over colored zones. Right pod SHALL show a `240°` speedometer (blue target highlight, red hand) and gear window without speed or percent overlays.

#### Scenario: Cluster renders read-only three-pod gauges with no virtual vehicle stage
- **WHEN** the active Step 3 driving cockpit displays.
- **THEN** the left pod shows `E`–`F` color-coded battery (red when low, orange/amber/lime in between, green when full) and `C`–`H` temperature arcs and numeric readouts with no pack voltage readout; the center widget renders a semi-transparent enclosure containing an enlarged non-round racing steering yoke, colored tilt zones, and a live tilt needle; and the right pod shows the `240°` radial speedometer with blue-ish target highlight, red current-speed hand aligned with the target highlight once measured speed reaches target speed, and `R`/`N`/`1`–`5` gear window with no numeric speed or percentage overlay, zero virtual vehicle stage, and zero interactive buttons inside the cluster.

#### Scenario: Center racing yoke tracks live vehicle steering while tilt needle shows raw phone tilt zones
- **WHEN** the user tilts the phone inside the `-12°` to `+12°` center straight deadzone, into the left or right turn ramp, or to and past maximum lock during manual driving, or when an autonomous maneuver commands left, center, or right steering.
- **THEN** during manual driving the center tilt needle moves continuously with raw phone tilt over the colored straight (`-12°` to `+12°`), turn-ramp, and maximum-lock zones so turn-start, straight-return, and maximum-lock thresholds are visible, while the enlarged racing steering yoke rotates in sync with actual calibrated vehicle steering position during manual driving and with each leg's commanded steering during autonomous maneuvers, without flip labels.

#### Scenario: Warning telltale lamps illuminate without shifting layout
- **WHEN** hub link, heading hold, braking, forward or reverse stall, or autonomous maneuver activates.
- **THEN** the matching permanently etched telltale lamp illuminates brightly in its reserved top position while all gauges and surrounding controls stay stationary, and no screen-down flip telltale or flip steering readout appears.

### Requirement: Center-console predicted next-move switches with 1st-gear auto-cruise
A fixed-height bottom tray SHALL never shift layout. It SHALL house the kill-switch `E-STOP` button alongside all seven centered road-sign maneuver icons (`U-Turn Left`, `Fwd Left 90°`, `Rev + Left 90°`, `Rev + 180°`, `Rev + Right 90°`, `Fwd Right 90°`, `U-Turn Right`), keeping `E-STOP` active while connected, enabling only valid maneuvers, and overlaying red prohibition slashes on disabled ones. Completed maneuvers SHALL auto-engage `1st` gear (`+20%`) centered; failures or `E-STOP` SHALL not.

#### Scenario: Forward stall presents three compact reverse-and-turn escape icons without layout shift
- **WHEN** a forward drive stall stops the vehicle in Step 3.
- **THEN** the fixed-height bottom console tray keeps kill-switch `E-STOP` enabled alongside all seven center-aligned road-sign icons without moving the binnacle, brake pedal, or gearbox, enables only reverse plus left `90°`, `180°`, and right `90°`, and disables the remaining four (including both U-turns) with red prohibition overlays.

#### Scenario: Reverse stall presents two compact forward 90° pull-out icons without layout shift
- **WHEN** a reverse drive stall stops the vehicle in Step 3.
- **THEN** the fixed-height bottom console tray keeps kill-switch `E-STOP` enabled alongside all seven center-aligned road-sign icons without moving surrounding controls, enables only forward left `90°` and forward right `90°`, and disables the remaining five with red prohibition overlays.

#### Scenario: Normal stopped Ready shows left and right U-turn icons
- **WHEN** the vehicle is stopped in Ready with no active stall block.
- **THEN** the fixed-height bottom console tray keeps kill-switch `E-STOP` enabled alongside all seven center-aligned road-sign icons, enables only left and right `180°` U-turns, and disables the remaining five with red prohibition overlays.

#### Scenario: Driving, braking, or active maneuver disables all seven console icons
- **WHEN** the vehicle is driving, braking, or running an autonomous maneuver.
- **THEN** all seven center-aligned maneuver icons stay visible in place, disable interaction, and show red prohibition overlays, while kill-switch `E-STOP` stays enabled and an active maneuver highlights progress without shifting layout.

#### Scenario: Completed console maneuver auto-resumes forward in 1st gear
- **WHEN** a recovery maneuver or U-turn started from the Step 3 console completes by reaching its target turn angle while still in Ready.
- **THEN** Step 3 automatically engages `1st` gear (`+20%` forward speed) with centered steering so the vehicle cruises forward.

#### Scenario: Trapped, leg-limit, or manually canceled maneuver stays stopped in Neutral
- **WHEN** a console maneuver ends because it is trapped, hits the leg limit, or is canceled by `E-STOP` or safety override.
- **THEN** Step 3 does not engage `1st` gear; trapped and leg-limit stops remain in Ready (Neutral), and `E-STOP` enters Emergency Stop immediately.

### Requirement: Landscape ease-out tilt steering, progressive brake pedal, flat T-bar gearbox, and bottom-tray E-STOP
Active Step 3 SHALL place a full-height brake pedal left (`< 250 ms` tap `-20%`; `>= 250 ms` hold stops), a flat responsive gearbox (`5`–`1`, `N`, `R`) right with centered grip icon and no percentages tracking target speed, and kill-switch `E-STOP` in the bottom tray (active while connected). Maneuvers SHALL turn off tilt until they end and disable gearbox and brake. Tilt SHALL use a `-12°` to `+12°` straight zone, ease-out, heading hold, and no flip lock.

#### Scenario: Gearbox and progressive brake pedal control the real vehicle responsively
- **WHEN** the user selects a forward or reverse gear on the flat vertical T-bar shifter, taps the full-height brake pedal briefly, holds the brake pedal, or taps the kill-switch `E-STOP` in the bottom console tray.
- **THEN** the gearbox shows flat styling with gear labels only and no percentage values, selecting a gear drives at that gear's speed ratio, a short brake tap steps speed down by `20%` with forward auto-downshift, a brake hold clears gear to Neutral and stops smoothly (superseding any in-flight drive command), and `E-STOP` triggers Emergency Stop immediately with `Resume` and `Exit`.

#### Scenario: Gearbox scales vertically with aligned drag and tap targets
- **WHEN** the flat gearbox renders in a short or tall vertical container.
- **THEN** the flat slot, detents, labels, drag track, and handle span the full available vertical height with a vertically centered handlebar grip icon and aligned drag and tap positions.

#### Scenario: Landscape tilt steering uses a wide straight zone and responsive ease-out without flip lock
- **WHEN** the user holds the phone inside `-12°` to `+12°`, tilts past `±12°` left or right like a steering wheel in either landscape orientation, or tilts past vertical.
- **THEN** tilt inside `-12°` to `+12°` holds `0%` with automatic heading hold while driving, sideways tilt past `±12°` steers briskly with a responsive ease-out curve (higher steering than a linear slope at mid-tilt, clamping at `100%` at maximum tilt) and quantized single-in-flight latest-value coalescing so rapid reversals and brake holds never wait behind stale queued turns, and no screen-down flip clamp forces steering to `0%`.

#### Scenario: Autonomous maneuvers lock out tilt, gearbox, and brake while keeping gearbox updated and E-STOP active
- **WHEN** an autonomous U-turn or recovery maneuver runs and transitions through reverse, stopped, and forward target speeds while commanding left, center, or right steering and the user tilts the phone slightly.
- **THEN** the gearbox updates live to match each leg's target speed, the racing yoke rotates to match each leg's commanded steering, the tilt indicator dims and reads tilt off, phone tilt is ignored and sends no commands that would preempt the maneuver, both the gearbox and brake pedal disable interaction, and the bottom-tray kill-switch `E-STOP` stays enabled to abort immediately.

#### Scenario: Tilt steering resumes after the autonomous maneuver ends
- **WHEN** an autonomous U-turn or recovery maneuver completes, ends trapped, or is canceled.
- **THEN** the tilt indicator un-dims, live phone tilt needle tracking and tilt steering resume automatically, and the racing yoke returns to tracking actual calibrated vehicle steering.
