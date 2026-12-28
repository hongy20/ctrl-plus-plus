# Spec Delta

## REMOVED Requirements

### Requirement: Automatic tilt-to-turn steering with eased response
**Reason**: Replaced by gentle ease-in steering response with wider flat center deadzone and full removal of screen-down flip detection and clamping.
**Migration**: See the new `Automatic tilt-to-turn steering with gentle ease-in response` requirement below.

## ADDED Requirements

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

## MODIFIED Requirements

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
