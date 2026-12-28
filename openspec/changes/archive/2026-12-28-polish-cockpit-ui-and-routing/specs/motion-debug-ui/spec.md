# Spec Delta

## REMOVED Requirements

### Requirement: Automatic tilt-to-turn steering with gentle ease-in response
**Reason**: Replaced by a wider `-12°` to `+12°` flat center straight zone paired with a responsive ease-out curve so turning feels easier and crisper.
**Migration**: See `Automatic tilt-to-turn steering with wide straight zone and responsive ease-out` below.

## ADDED Requirements

### Requirement: Automatic tilt-to-turn steering with wide straight zone and responsive ease-out
While open, the motion workspace SHALL listen for device orientation to steer from `100%` left to `100%` right and detach listeners when closed. Tilt from `-12°` to `+12°` SHALL hold straight `0%` steering. Tilt past `±12°` SHALL follow a responsive ease-out curve that ramps briskly and clamps at `100%` at maximum tilt, with no screen-down flip lock.

#### Scenario: Opening and closing the motion workspace attaches and detaches tilt orientation sensing automatically
- **WHEN** the user opens the motion workspace without tapping a start control and later switches away.
- **THEN** orientation listening attaches automatically on open, drives live steering immediately, and detaches cleanly on close.

#### Scenario: Sideways tilt inside the wide straight deadzone holds centered 0% steering
- **WHEN** the phone tilts between `-12°` and `+12°` relative to level.
- **THEN** simulated steering stays at `0%` and displays centered status.

#### Scenario: Moderate tilt rises briskly via ease-out and clamps at maximum tilt
- **WHEN** the phone tilts halfway between the `12°` deadzone and maximum steering angle, and then tilts at or past the maximum angle.
- **THEN** halfway tilt produces higher steering than a straight linear slope, and tilt at or beyond the maximum angle clamps at `100%`.

#### Scenario: Tilting past vertical does not trigger a screen-down flip clamp or badge
- **WHEN** the phone tilts past vertical while the motion workspace is open.
- **THEN** no screen-down badge appears and no flip override forces steering to `0%`.

## MODIFIED Requirements

### Requirement: Sequential vertical T-bar speed-holding gear shifter
The workspace SHALL place a flat, responsive T-bar shifter on the right with a vertically centered grip icon and gear labels only (no percentages). It SHALL support dragging and tapping across `1st`–`5th`, `Neutral`, and `Reverse` with aligned targets at any height. Selecting a gear SHALL hold its speed (`+20%`, `+40%`, `+60%`, `+80%`, `+100%`, or `-50%`) and cancel braking. `Neutral` SHALL stop smoothly and clear gear, and re-selecting an attenuated `Reverse` SHALL restore `-50%`.

#### Scenario: Dragging the vertical T-bar handlebar or tapping its gear labels selects any gear
- **WHEN** the user views the flat shifter and drags the vertical T-bar handlebar or taps a gear label for `1st`, `2nd`, `3rd`, `4th`, `5th`, `Neutral`, or `Reverse`.
- **THEN** the shifter displays a flat style with a vertically centered handlebar grip icon and gear labels without percentage text, and simulated target speed updates to `+20%`, `+40%`, `+60%`, `+80%`, `+100%`, `0%` smooth stop, or `-50%` respectively without label overlays blocking the handlebar track.

#### Scenario: Re-selecting an attenuated Reverse gear restores full reverse speed
- **WHEN** a short brake tap lowers reverse speed from `-50%` to `-30%` while `Reverse` stays active and the user selects `Reverse` again.
- **THEN** the active brake ramp cancels and speed returns to full `-50%`.

#### Scenario: Selecting Neutral smoothly stops the vehicle and clears active gear
- **WHEN** the vehicle is moving and the user selects `Neutral` on the T-bar shifter.
- **THEN** active gear clears and simulated speed ramps smoothly to `0%`.

#### Scenario: Gearbox scales vertically without misaligned slots
- **WHEN** the vertical T-bar shifter renders at a shorter or taller container height.
- **THEN** the flat vertical slot, detents, labels, drag track, and handle scale across the available height with aligned drag and tap positions.
