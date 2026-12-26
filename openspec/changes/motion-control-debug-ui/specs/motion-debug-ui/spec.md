# Spec Delta

## Purpose

Provides a standalone motion sandbox on mobile phones to verify portrait orientation lock, eased tilt-to-turn steering, dual-style brake pedal and gear shifter controls, and a bird's-eye virtual vehicle stage without controlling a physical vehicle.

## ADDED Requirements

### Requirement: Motion session lifecycle and portrait orientation lock
Starting a motion session from a user tap SHALL request motion-sensor permission when needed, enter fullscreen when supported, attempt to lock upright portrait, and read device orientation for tilt steering. Stopping, leaving the workspace, or manually exiting fullscreen after the workspace entered it SHALL stop motion sensors and simulated travel, release portrait lock, and exit fullscreen.

#### Scenario: Starting a motion session locks upright portrait and activates tilt sensors
- **WHEN** the user taps Start Motion in a browser that supports fullscreen, portrait orientation lock, and motion sensors.
- **THEN** the workspace enters fullscreen, locks upright portrait, shows locked status, activates orientation sensing, and starts stopped with centered steering.

#### Scenario: Unsupported fullscreen or portrait lock falls back cleanly with unlocked status
- **WHEN** the user taps Start Motion in a browser that does not support or rejects fullscreen or portrait orientation lock.
- **THEN** the motion session still starts using live orientation readings and shows unlocked status instead of failing.

#### Scenario: Denied motion permission or missing motion sensors shows error status without running sensors
- **WHEN** the user denies motion-sensor permission or the device has no motion orientation support.
- **THEN** the workspace shows a clear sensor error status and does not start tilt steering.

#### Scenario: Stopping or leaving the motion workspace releases sensors, portrait lock, and fullscreen
- **WHEN** a motion session is active and the user taps Stop Motion or switches away from the motion workspace.
- **THEN** simulated travel resets to stopped, sensor listeners detach, portrait orientation lock releases, and fullscreen exits if the workspace entered it.

#### Scenario: Exiting fullscreen manually automatically stops the active motion session
- **WHEN** a motion session entered fullscreen and the user exits fullscreen manually.
- **THEN** the workspace automatically stops motion, resets simulated speed, gear, and steering to stopped and centered, detaches sensor listeners, and releases the portrait orientation lock.

### Requirement: Unexpected screen rotation safety reset
If the screen orientation angle changes unexpectedly while a motion session runs without a portrait lock, the workspace SHALL reset simulated speed, active gear, and steering to stopped and centered, and SHALL show a rotation warning until cleared by a new gear selection or restart.

#### Scenario: Unexpected screen rotation while unlocked resets speed, gear, and steering with a warning
- **WHEN** the screen orientation angle changes unexpectedly while a motion session runs without a portrait lock.
- **THEN** simulated speed resets to `0%`, active gear clears, steering returns to centered `0%`, and a rotation warning appears until the user selects a gear or restarts motion.

### Requirement: Eased horizon-referenced tilt-to-turn steering
Tilting the phone left or right relative to level SHALL control simulated steering from `100%` left to `100%` right. Tilt inside the center deadzone SHALL hold straight `0%` steering. Tilt beyond the deadzone SHALL follow an ease-out curve that reaches high steering faster and clamps at `100%` at maximum tilt. Flipping the phone screen-down SHALL hold steering at `0%` until upright.

#### Scenario: Small sideways tilt within the deadzone holds centered 0% steering
- **WHEN** the phone tilts left or right within the steering deadzone relative to level.
- **THEN** simulated steering stays at `0%` and displays centered status.

#### Scenario: Moderate tilt reaches higher steering faster via ease-out and clamps at maximum tilt
- **WHEN** the phone tilts halfway between the deadzone and maximum steering angle, and then tilts past the maximum angle.
- **THEN** halfway tilt produces higher steering than a straight linear slope, and tilt at or beyond the maximum angle clamps at `100%`.

#### Scenario: Flipping the phone screen-down zeroes steering safely until returned upright
- **WHEN** the phone flips screen-down past vertical during an active motion session.
- **THEN** simulated steering holds at `0%` with a screen-down badge and resumes normal steering when returned upright.

### Requirement: Swapped dual-style speed-holding gear shifter
The workspace SHALL place the gear shifter on the right and switch live between a stepped vertical T-bar slot slider and a three-column manual H-pattern gate with gear labels placed outside the H tracks. Both styles SHALL support tap and drag across five forward gears (`1st`–`5th`), `Reverse`, and `Neutral` (smooth stop), holding speed or restoring attenuated speed when re-selected. Switching gears on the H-pattern gate SHALL animate the shift knob along the H tracks.

#### Scenario: Dragging the stepped vertical T-bar slider or tapping its gear labels selects any gear
- **WHEN** the user drags the stepped vertical T-bar slider or taps a gear label for `1st`, `2nd`, `3rd`, `4th`, `5th`, `Neutral`, or `Reverse`.
- **THEN** simulated target speed updates to `+20%`, `+40%`, `+60%`, `+80%`, `+100%`, `0%` smooth stop, or `-50%` respectively without label overlays blocking the slider.

#### Scenario: Switching gears on the H-pattern gate animates along the H tracks with outside labels
- **WHEN** the user switches between gears on the three-column H-pattern gate.
- **THEN** gear labels stay visible outside the H tracks and the shift knob animates along the vertical channels and neutral crossbar to reach the selected pocket.

#### Scenario: Re-selecting an attenuated active gear restores full gear speed
- **WHEN** a short brake tap lowers reverse speed from `-50%` to `-30%` while `Reverse` stays active and the user selects `Reverse` again.
- **THEN** the active brake ramp cancels and speed returns to full `-50%`.

#### Scenario: Selecting Neutral smoothly stops the vehicle and clears active gear
- **WHEN** the vehicle is moving and the user selects `Neutral` in either shifter style.
- **THEN** active gear clears and simulated speed ramps smoothly to `0%`.

#### Scenario: Switching between T-bar and H-pattern shifter styles preserves active gear and speed
- **WHEN** the user switches between the vertical T-bar and manual H-pattern shifter styles while a gear is active.
- **THEN** the newly selected shifter style renders immediately showing the same active gear and target speed.

### Requirement: Dual-style tap-and-hold progressive brake pedal
The workspace SHALL place the reusable brake pedal on the left and allow live switching between a drilled metal pedal with a vertical hydraulic pressure bar and a ribbed rubber pedal with a five-segment force arc. A short tap (under `250 ms`) SHALL smoothly lower speed toward `0%` by `20%`, downshifting forward gears to match the new speed and stopping below the stop threshold. A long press (`250 ms` or longer) SHALL smoothly brake to `0%` and clear active gear.

#### Scenario: Short tap downshifts forward gears by 20% steps and attenuates reverse speed
- **WHEN** the vehicle holds `+100%` in `5th` gear and the user taps either brake pedal twice for under `250 ms`, or holds `-50%` in `Reverse` and taps once.
- **THEN** forward speed steps to `+80%` in `4th` gear and `+60%` in `3rd` gear, while reverse speed ramps toward `-30%` keeping `Reverse` active.

#### Scenario: Short tap near zero snaps to full stop and clears active gear
- **WHEN** remaining speed after a `20%` brake step falls below the minimum stop threshold.
- **THEN** speed ramps smoothly to `0%` and the active gear clears.

#### Scenario: Long press brakes smoothly to 0% and clears active gear at the hold threshold
- **WHEN** the user presses and holds either brake pedal style for `250 ms` or longer while moving.
- **THEN** active gear clears immediately once the hold threshold passes and speed ramps smoothly to `0%`.

#### Scenario: Switching between metal and rubber brake pedal styles preserves braking behavior and state
- **WHEN** the user toggles between the drilled metal pedal and ribbed rubber pedal while moving or braking.
- **THEN** the newly selected pedal style displays immediately with the matching brake attenuation state and keeps tap-vs-hold behavior intact.

### Requirement: Bird's-eye virtual vehicle stage with four-wheel treads, rotating floor, and dashboard
The workspace SHALL show a top-down vehicle over a textured floor that translates with speed and direction, rotates when turning while moving, and freezes with a hand stop indicator at `0%`. All four wheels SHALL display tread marks moving with speed and direction and freezing at `0%`. Front wheels SHALL pivot between dashed max-angle guides with a curved steering path and centered `0%` cue. A three-column dashboard SHALL show gear, speed, and steering.

#### Scenario: Forward and reverse gears move all four wheel treads and the textured floor in opposite directions
- **WHEN** the vehicle drives forward and then switches to reverse.
- **THEN** the textured floor and all four wheel tread patterns move in opposite directions matching travel, and the hand stop indicator stays hidden.

#### Scenario: Turning while moving rotates the textured floor and draws a curved steering path
- **WHEN** the vehicle moves forward or in reverse with non-zero steering.
- **THEN** the textured floor rotates continuously matching the turn direction and speed, and a curved trajectory path bends ahead of the front wheels.

#### Scenario: Stopping at 0% freezes the floor, rotation, and all four wheel treads with a hand stop indicator
- **WHEN** simulated speed is `0%`, even if the phone tilts sideways.
- **THEN** floor translation, floor rotation, and all four wheel tread patterns freeze in place and the hand stop indicator appears.

#### Scenario: Front wheels pivot inside dashed max-angle guides and highlight clearly when centered at 0%
- **WHEN** steering is centered at `0%` and then turns left or right toward maximum steering.
- **THEN** centered steering shows an explicit `0%` centered indicator and straight guide, and non-zero steering pivots the front wheels between the dashed maximum-angle guides.
