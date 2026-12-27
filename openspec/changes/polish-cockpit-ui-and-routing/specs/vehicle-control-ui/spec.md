# Spec Delta

## MODIFIED Requirements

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
Disconnected Step 1 SHALL guide connection in cyan theme. Connected Step 1 SHALL show hub name, battery, voltage, temperature, battery type, ten-color LED, Disconnect, and `Next`. Choosing or loading an LED color SHALL update the app theme across background, surfaces, header, borders, tracks, muted text, accents, and browser theme color. Below `10%` battery, it SHALL warn inline, disable `Next`, and keep battery type and Disconnect usable.

#### Scenario: Disconnected Step 1 guides hub connection
- **WHEN** Step 1 opens with no connected hub.
- **THEN** Step 1 shows connection guidance and a Connect button without displaying calibration or driving controls, using the default cyan theme across background, surfaces, accents, and browser theme color until a hub or color is selected.

#### Scenario: Connected Step 1 displays hub details and saves battery type and LED color
- **WHEN** the user connects a hub on Step 1, selects a battery chemistry, chooses a Hub LED color, and clicks `Next`.
- **THEN** Step 1 displays hub name, curved battery percentage, pack voltage, and temperature. Battery chemistry and Hub LED color save to the active hub profile (with LED color sent as a session-only command), the entire app immediately updates its background, surfaces, borders, header, tracks, muted text, accents, and browser theme color across Steps 1–3 and other workspaces, and `Next` opens Step 2.

#### Scenario: Low battery below cutoff on Step 1 disables Next while keeping chemistry switching active
- **WHEN** a connected hub on Step 1 has effective battery below `10%`.
- **THEN** Step 1 displays an inline low-battery warning, disables `Next`, keeps Disconnect and battery chemistry selection active so the user can correct chemistry, and does not show the full-screen restart error overlay.

### Requirement: Read-only 3-pod automotive instrument cluster without layout shift
Active Step 3 SHALL show a read-only three-section cluster with five fixed telltales (no flip) and no virtual stage or buttons. Left pod SHALL show battery and temperature without voltage. Center SHALL be semi-transparent with a racing yoke synced to live vehicle steering and a tilt needle over colored zones. Right pod SHALL show a `240°` speedometer (blue target highlight, red measured hand) and gear window without speed or percent overlays.

#### Scenario: Cluster renders read-only three-pod gauges with no virtual vehicle stage
- **WHEN** the active Step 3 driving cockpit displays.
- **THEN** the left pod shows `E`–`F` battery and `C`–`H` temperature arcs and numeric readouts with no pack voltage readout; the center widget renders a semi-transparent enclosure containing a non-round racing steering yoke, colored tilt zones, and a live tilt needle; and the right pod shows the `240°` radial speedometer with blue-ish target highlight, red current-speed hand aligned with the target highlight once measured speed reaches target speed, and `R`/`N`/`1`–`5` gear window with no numeric speed or percentage overlay, zero virtual vehicle stage, and zero interactive buttons inside the cluster.

#### Scenario: Center racing yoke tracks live vehicle steering while tilt needle shows raw phone tilt zones
- **WHEN** the user tilts the phone inside the center straight deadzone, into the left or right turn ramp, or to and past maximum lock, or when an autonomous maneuver turns the front wheels independently of phone tilt.
- **THEN** the center tilt needle moves continuously with raw phone tilt over the colored straight, turn-ramp, and maximum-lock zones so turn-start, straight-return, and maximum-lock thresholds are visible, while the racing steering yoke rotates in sync with actual calibrated vehicle steering position without flip labels.

#### Scenario: Warning telltale lamps illuminate without shifting layout
- **WHEN** hub link, heading hold, braking, forward or reverse stall, or autonomous maneuver activates.
- **THEN** the matching permanently etched telltale lamp illuminates brightly in its reserved top position while all gauges and surrounding controls stay stationary, and no screen-down flip telltale or flip steering readout appears.

### Requirement: Landscape ease-in tilt steering, progressive brake pedal, responsive T-bar gearbox, and manual E-STOP
Active Step 3 SHALL give full left height to the brake pedal (`< 250 ms` tap `-20%`; `>= 250 ms` hold stops) and place a flat responsive T-bar gearbox (`5`–`1`, `N`, `R`) on the right with a centered grip icon, no percentages, and live target-speed tracking. Kill-switch `E-STOP` SHALL sit in the bottom tray and stay active while connected. Autonomous maneuvers SHALL pause tilt and disable gearbox and brake. Tilt SHALL use a flat deadzone, ease-in curve, heading hold, and no flip lock.

#### Scenario: Gearbox and progressive brake pedal control the real vehicle responsively
- **WHEN** the user selects a forward or reverse gear on the flat vertical T-bar shifter, taps the full-height brake pedal briefly, holds the brake pedal, or taps the kill-switch `E-STOP` in the bottom console tray.
- **THEN** the gearbox shows flat styling with gear labels only and no percentage values, selecting a gear drives at that gear's speed ratio, a short brake tap steps speed down by `20%` with forward auto-downshift, a brake hold clears gear to Neutral and stops smoothly (superseding any in-flight drive command), and `E-STOP` triggers Emergency Stop immediately with `Resume` and `Exit`.

#### Scenario: Gearbox scales vertically with aligned drag and tap targets
- **WHEN** the flat gearbox renders in a short or tall vertical container.
- **THEN** the flat slot, detents, labels, drag track, and handle span the full available vertical height with a vertically centered handlebar grip icon and aligned drag and tap positions.

#### Scenario: Landscape tilt steering uses gentle ease-in without flip lock
- **WHEN** the user tilts the phone left or right like a steering wheel in either landscape screen orientation, holds inside the center deadzone, or tilts past vertical.
- **THEN** sideways tilt steers the matching left or right direction with a gentle ease-in curve (minimal steering near the flat deadzone, clamping at `100%` at maximum tilt) and quantized single-in-flight latest-value coalescing so rapid reversals and brake holds never wait behind stale queued turns, the deadzone holds `0%` with automatic heading hold while driving, and no screen-down flip clamp forces steering to `0%`.

#### Scenario: Autonomous maneuvers lock out tilt, gearbox, and brake while keeping gearbox updated and E-STOP active
- **WHEN** an autonomous U-turn or recovery maneuver runs and transitions through reverse, stopped, and forward target speeds while the user tilts the phone slightly.
- **THEN** the gearbox updates live to match each leg's target speed, both the gearbox and brake pedal disable interaction, continuous tilt steering sends no commands that would preempt the maneuver, and the bottom-tray kill-switch `E-STOP` stays enabled to abort immediately.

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
