# Spec Delta

## Purpose

Provides a standalone motion sandbox on mobile phones to verify portrait orientation lock, eased tilt-to-turn steering, reusable gear box and brake pedal controls, and a bird's-eye virtual vehicle stage without controlling a physical vehicle.

## ADDED Requirements

### Requirement: Motion session lifecycle and portrait orientation lock
Starting a motion session from a user tap SHALL request motion-sensor permission when needed, enter fullscreen when supported, attempt to lock upright portrait, and read device orientation for tilt steering. Stopping or leaving the workspace SHALL stop motion sensors and simulated travel, release portrait lock, and exit fullscreen.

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

### Requirement: Reusable speed-holding gear box
The workspace SHALL provide a reusable gear box with `1st`, `2nd`, `3rd`, and `Reverse` gears. Selecting a gear SHALL set and hold that gear's speed (`35%`, `65%`, `100%` forward, or `50%` reverse) and cancel any active brake ramp. Re-selecting an active gear whose speed was reduced by braking SHALL restore that gear's full speed.

#### Scenario: Selecting 1st, 2nd, 3rd, or Reverse sets and holds the matching speed
- **WHEN** the user selects `1st`, `2nd`, `3rd`, or `Reverse`.
- **THEN** simulated target speed updates to `+35%`, `+65%`, `+100%`, or `-50%` respectively and holds steady until changed or braked.

#### Scenario: Re-selecting an attenuated active gear restores full gear speed
- **WHEN** a short brake tap lowers speed while `3rd` gear stays active and the user taps `3rd` gear again.
- **THEN** the active brake ramp cancels and speed returns to full `+100%`.

### Requirement: Reusable tap-and-hold progressive brake pedal
The workspace SHALL provide a reusable brake pedal. A short tap (under `250 ms`) SHALL smoothly lower speed toward `0%` by `20%` of full speed in the current travel direction, snapping to stopped and clearing the active gear if remaining speed falls below the stop threshold. A long press (`250 ms` or longer) SHALL smoothly brake to `0%` and clear the active gear.

#### Scenario: Short tap steps forward or reverse speed down smoothly by 20% while keeping active gear
- **WHEN** the vehicle holds `+65%` in `2nd` gear or `-50%` in `R` gear and the user taps the brake pedal for under `250 ms`.
- **THEN** speed ramps smoothly toward `+45%` or `-30%` respectively while keeping the active gear highlighted.

#### Scenario: Short tap near zero snaps to full stop and clears active gear
- **WHEN** remaining speed after a `20%` brake step falls below the minimum stop threshold.
- **THEN** speed ramps smoothly to `0%` and the active gear clears.

#### Scenario: Long press brakes smoothly to 0% and clears active gear at the hold threshold
- **WHEN** the user presses and holds the brake pedal for `250 ms` or longer while moving.
- **THEN** active gear clears immediately once the hold threshold passes and speed ramps smoothly to `0%`.

### Requirement: Bird's-eye virtual vehicle stage with scrolling floor and dashboard
The workspace SHALL display a top-down virtual vehicle over a textured floor that scrolls downward when moving forward, scrolls upward when reversing, and freezes with a hand stop indicator at `0%`. Front wheels SHALL pivot with steering inside dashed maximum-angle guides and highlight clearly when centered at `0%`. A dashboard SHALL show active gear, speed, and steering status.

#### Scenario: Forward and reverse gears scroll the textured floor in opposite directions without the stop indicator
- **WHEN** the vehicle moves forward and then switches to reverse.
- **THEN** the textured floor scrolls downward for forward travel, scrolls upward for reverse travel, and hides the hand stop indicator while moving.

#### Scenario: Stopping at 0% freezes the floor and shows the hand stop indicator
- **WHEN** simulated speed is `0%`.
- **THEN** the textured floor stops scrolling and displays the hand stop indicator.

#### Scenario: Front wheels pivot inside dashed max-angle guides and highlight clearly when centered at 0%
- **WHEN** steering is centered at `0%` and then turns left or right toward maximum steering.
- **THEN** the centered state shows an explicit `0%` centered indicator and straight guide, and non-zero steering pivots the front wheels between the dashed maximum-angle guides.
