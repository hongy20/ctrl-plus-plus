# Spec Delta

## Purpose

Provides the root three-step vehicle control wizard with hub setup, calibration, a fullscreen landscape driving cockpit, a read-only three-pod automotive instrument cluster, center-console recovery switches, and isolated workspace navigation.

## ADDED Requirements

### Requirement: Root workspace routing, navigation menu, and route-change disconnection
The app root SHALL open Vehicle Control at Step 1. A top-right navigation menu SHALL show on Steps 1–2, Step 3 standby, Hardware Bench, and Motion Lab, and hide once driving starts. Switching workspaces SHALL disconnect Bluetooth and reset Vehicle Control to Step 1 on return. Diagnostic trace export SHALL produce minified single-line JSON. While temporary bench debugging is active, logging SHALL start enabled on Vehicle Control and Hardware Bench and off on Motion Lab.

#### Scenario: App root opens Vehicle Control at Step 1 with temporary diagnostic logging enabled
- **WHEN** the user opens the app root during temporary bench debugging.
- **THEN** Vehicle Control displays Step 1, the top-right navigation menu is visible, and diagnostic logging starts enabled so minified trace logs can be copied from Step 3 standby or overlays.

#### Scenario: Switching among workspaces disconnects Bluetooth and resets Vehicle Control to Step 1
- **WHEN** a hub is connected in Vehicle Control, Hardware Bench, or Motion Lab and the user switches to a different workspace via the top-right navigation menu.
- **THEN** the app disconnects the active hub link immediately. Selecting Hardware Bench enables diagnostic logging automatically, selecting Motion Lab turns diagnostic logging off, and returning to Vehicle Control opens Step 1 disconnected.

#### Scenario: Navigation menu stays hidden during active Step 3 driving
- **WHEN** the user starts the Step 3 driving session.
- **THEN** the top-right navigation menu is hidden both while driving and while the recoverable Emergency Stop overlay is shown.

### Requirement: Wizard Step 1 hub connection and setup
Disconnected Step 1 SHALL guide hub connection. Connected Step 1 SHALL show hub name, curved battery percentage, voltage, temperature, saved battery type (`Alkaline` or `NiMH`), saved ten-color Hub LED, Disconnect, and `Next`. Below `10%` effective battery on Step 1, it SHALL warn inline, disable `Next`, and keep battery type and Disconnect usable.

#### Scenario: Disconnected Step 1 guides hub connection
- **WHEN** Step 1 opens with no connected hub.
- **THEN** Step 1 shows connection guidance and a Connect button without displaying calibration or driving controls.

#### Scenario: Connected Step 1 displays hub details and saves battery type and LED color
- **WHEN** the user connects a hub on Step 1, selects a battery chemistry, chooses a Hub LED color, and clicks `Next`.
- **THEN** Step 1 displays hub name, curved battery percentage, pack voltage, and temperature. Battery chemistry and Hub LED color save to the active hub profile (with LED color sent as a session-only command), and `Next` opens Step 2.

#### Scenario: Low battery below cutoff on Step 1 disables Next while keeping chemistry switching active
- **WHEN** a connected hub on Step 1 has effective battery below `10%`.
- **THEN** Step 1 displays an inline low-battery warning, disables `Next`, keeps Disconnect and battery chemistry selection active so the user can correct chemistry, and does not show the full-screen restart error overlay.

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
Active Step 3 SHALL show a read-only three-pod automotive instrument cluster inside a curved binnacle with no virtual vehicle stage and no buttons inside the glass. Fixed warning telltale lamps SHALL light in place without shift. Left pod SHALL show battery and temperature gauges; center pod SHALL show a `240°` speedometer (`m/s` and `%`) and gear window; right pod SHALL show steering angle and a rotating wheel.

#### Scenario: Cluster renders read-only three-pod gauges with no virtual vehicle stage
- **WHEN** the active Step 3 driving cockpit displays.
- **THEN** the center instrument area shows the curved three-pod cluster (left `E`–`F` battery and `C`–`H` temperature arcs with numeric readouts, center `240°` radial speedometer needle with meters per second, percentage, and `R`/`N`/`1`–`5` gear window, and right steering angle arc with rotating steering wheel) with zero virtual vehicle stage and zero interactive buttons inside the cluster.

#### Scenario: Warning telltale lamps illuminate without shifting layout
- **WHEN** hub link, heading hold, braking, forward or reverse stall, autonomous maneuver, or screen-down flip activates.
- **THEN** the matching permanently etched telltale lamp illuminates brightly in its reserved top position while all gauges and surrounding controls stay stationary.

### Requirement: Landscape tilt steering, progressive brake pedal, T-bar gearbox, and manual E-STOP
Active Step 3 SHALL place manual `E-STOP` above a resized ribbed rubber brake pedal on the left (`< 250 ms` tap `-20%` with downshift; `>= 250 ms` hold stops in Neutral) and a resized sequential vertical T-bar gearbox (`5`–`1`, `N`, `R`) on the right. Landscape phone tilt SHALL steer with deadzone, ease-out, screen-down `0%` lock, and auto heading hold, pausing tilt commands during autonomous maneuvers.

#### Scenario: Gearbox and progressive brake pedal control the real vehicle responsively
- **WHEN** the user selects a forward or reverse gear on the resized vertical T-bar shifter, taps the resized brake pedal briefly, holds the brake pedal, or taps `E-STOP`.
- **THEN** selecting a gear drives at that gear's speed ratio, a short brake tap steps speed down by `20%` with forward auto-downshift, a brake hold clears gear to Neutral and stops smoothly (superseding any in-flight drive command), and `E-STOP` triggers Emergency Stop immediately with `Resume` and `Exit`.

#### Scenario: Landscape tilt steering maps sideways roll accurately and zeroes when flipped screen-down
- **WHEN** the user tilts the phone left or right like a steering wheel in either landscape screen orientation, holds inside the center deadzone, or flips the phone screen-down.
- **THEN** sideways tilt steers the matching left or right direction with ease-out scaling and quantized single-in-flight latest-value coalescing so rapid reversals and brake holds never wait behind stale queued turns, the deadzone holds `0%` with automatic heading hold while driving, and flipping screen-down locks steering at `0%` with the flip telltale lit.

#### Scenario: Continuous tilt steering pauses during active autonomous maneuvers
- **WHEN** an autonomous U-turn or recovery maneuver runs while the user tilts the phone slightly.
- **THEN** the cockpit sends no continuous tilt steering commands that would preempt the maneuver, resuming tilt steering only after the maneuver ends.

### Requirement: Center-console predicted next-move switches with 1st-gear auto-cruise
A fixed-height console strip below the binnacle SHALL never shift layout. It SHALL show compact icon switches for forward stall (`90°` left, `180°`, `90°` right escapes), reverse stall (`90°` left, `90°` right pull-outs), and stopped Ready (left/right `180°` U-turns), with progress while active and quiet while cruising. Completed maneuvers SHALL auto-engage `1st` gear (`+20%`) with centered steering; failures or manual inputs SHALL not.

#### Scenario: Forward stall presents three compact reverse-and-turn escape icons without layout shift
- **WHEN** a forward drive stall stops the vehicle in Step 3.
- **THEN** the fixed-height center-console strip shows compact icon buttons for reverse plus left `90°`, `180°`, and right `90°` escapes without moving the binnacle, brake pedal, or gearbox.

#### Scenario: Reverse stall presents two compact forward 90° pull-out icons without layout shift
- **WHEN** a reverse drive stall stops the vehicle in Step 3.
- **THEN** the fixed-height center-console strip shows compact icon buttons for forward left `90°` and forward right `90°` pull-outs without moving surrounding controls.

#### Scenario: Normal stopped Ready shows left and right U-turn icons
- **WHEN** the vehicle is stopped in Ready with no active stall block.
- **THEN** the fixed-height center-console strip shows compact icon buttons for left and right `180°` U-turns.

#### Scenario: Completed console maneuver auto-resumes forward in 1st gear
- **WHEN** a recovery maneuver or U-turn started from the Step 3 console completes by reaching its target turn angle while still in Ready.
- **THEN** Step 3 automatically engages `1st` gear (`+20%` forward speed) with centered steering so the vehicle cruises forward.

#### Scenario: Trapped, leg-limit, or manually canceled maneuver stays stopped in Neutral
- **WHEN** a console maneuver ends because it is trapped, hits the leg limit, or is canceled by manual gear, brake, or `E-STOP` input.
- **THEN** Step 3 does not engage `1st` gear; trapped and leg-limit stops remain in Ready (Neutral), and manual inputs take over immediately.
