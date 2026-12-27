# motion-debug-ui Specification

## Purpose

Provides a standalone motion sandbox on mobile phones with automatic eased tilt-to-turn steering, a ribbed rubber brake pedal, a sequential vertical T-bar gear shifter, and a bird's-eye virtual vehicle stage without controlling a physical vehicle.

## Requirements

### Requirement: Automatic tilt-to-turn steering with gentle ease-in response
While open, the motion workspace SHALL automatically listen for device orientation to steer from `100%` left to `100%` right, detaching listeners when closed. Tilt inside the flat center deadzone SHALL hold straight `0%` steering. Tilt beyond the deadzone SHALL follow a gentle ease-in curve that stays small near the deadzone and clamps at `100%` at maximum tilt, with no screen-down flip lock.

#### Scenario: Opening and closing the motion workspace attaches and detaches tilt orientation sensing automatically
- **WHEN** the user opens the motion workspace without tapping a start control and later switches away.
- **THEN** orientation listening attaches automatically on open, drives live steering immediately, and detaches cleanly on close.

#### Scenario: Small sideways tilt within the flat deadzone holds centered 0% steering
- **WHEN** the phone tilts left or right within the flat steering deadzone relative to level.
- **THEN** simulated steering stays at `0%` and displays centered status.

#### Scenario: Moderate tilt rises gently via ease-in and clamps at maximum tilt
- **WHEN** the phone tilts halfway between the deadzone and maximum steering angle, and then tilts at or past the maximum angle.
- **THEN** halfway tilt produces lower steering than a straight linear slope, and tilt at or beyond the maximum angle clamps at `100%`.

#### Scenario: Tilting past vertical does not trigger a screen-down flip clamp or badge
- **WHEN** the phone tilts past vertical while the motion workspace is open.
- **THEN** no screen-down badge appears and no flip override forces steering to `0%`.

### Requirement: Sequential vertical T-bar speed-holding gear shifter
The workspace SHALL place a vertically responsive T-bar shifter on the right supporting handlebar dragging and label tapping across `1st`–`5th`, `Neutral`, and `Reverse`, keeping drag and tap targets aligned at any height. Selecting a gear SHALL hold its speed (`+20%`, `+40%`, `+60%`, `+80%`, `+100%`, or `-50%`) and cancel braking. `Neutral` SHALL stop smoothly and clear gear, and re-selecting an attenuated `Reverse` SHALL restore `-50%`.

#### Scenario: Dragging the vertical T-bar handlebar or tapping its gear labels selects any gear
- **WHEN** the user drags the vertical T-bar handlebar or taps a gear label for `1st`, `2nd`, `3rd`, `4th`, `5th`, `Neutral`, or `Reverse`.
- **THEN** simulated target speed updates to `+20%`, `+40%`, `+60%`, `+80%`, `+100%`, `0%` smooth stop, or `-50%` respectively without label overlays blocking the handlebar track.

#### Scenario: Re-selecting an attenuated Reverse gear restores full reverse speed
- **WHEN** a short brake tap lowers reverse speed from `-50%` to `-30%` while `Reverse` stays active and the user selects `Reverse` again.
- **THEN** the active brake ramp cancels and speed returns to full `-50%`.

#### Scenario: Selecting Neutral smoothly stops the vehicle and clears active gear
- **WHEN** the vehicle is moving and the user selects `Neutral` on the T-bar shifter.
- **THEN** active gear clears and simulated speed ramps smoothly to `0%`.

#### Scenario: Gearbox scales vertically without misaligned slots
- **WHEN** the vertical T-bar shifter renders at a shorter or taller container height.
- **THEN** the vertical slot, detents, labels, drag track, and handle scale across the available height with aligned drag and tap positions.

### Requirement: Ribbed rubber tap-and-hold progressive brake pedal
The workspace SHALL place a ribbed rubber spring brake pedal with a five-segment radial force arc on the left. A short tap (under `250 ms`) SHALL smoothly lower speed toward `0%` by `20%`, downshifting forward gears to match the new speed and stopping below the stop threshold. A long press (`250 ms` or longer) SHALL clear active gear immediately at the hold threshold and smoothly brake to `0%`.

#### Scenario: Short tap downshifts forward gears by 20% steps and attenuates reverse speed
- **WHEN** the vehicle holds `+100%` in `5th` gear and the user taps the brake pedal twice for under `250 ms`, or holds `-50%` in `Reverse` and taps once.
- **THEN** forward speed steps to `+80%` in `4th` gear and `+60%` in `3rd` gear, while reverse speed ramps toward `-30%` keeping `Reverse` active.

#### Scenario: Short tap near zero snaps to full stop and clears active gear
- **WHEN** remaining speed after a `20%` brake step falls below the minimum stop threshold.
- **THEN** speed ramps smoothly to `0%` and the active gear clears.

#### Scenario: Long press brakes smoothly to 0% and clears active gear at the hold threshold
- **WHEN** the user presses and holds the brake pedal for `250 ms` or longer while moving.
- **THEN** active gear clears immediately once the hold threshold passes and speed ramps smoothly to `0%`.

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
