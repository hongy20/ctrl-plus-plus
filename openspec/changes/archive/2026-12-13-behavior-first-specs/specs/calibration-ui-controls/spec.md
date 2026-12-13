# Spec Delta

## REMOVED Requirements

### Requirement: Calibration UI range constants
**Reason**: Removed internal constant-export requirement so the specification focuses on user-visible ruler behavior rather than code module constants.
**Migration**: User-visible ruler range (`0.80 m` to `1.20 m` in `1 cm` steps) is defined in `Interactive speed calibration ruler` below.

### Requirement: Reusable speed calibration ruler component
**Reason**: Refactored requirement title and wording to omit internal file paths, component names, and callback props.
**Migration**: Replaced by `Interactive speed calibration ruler` below.

## ADDED Requirements

### Requirement: Interactive speed calibration ruler
The speed calibration interface SHALL provide a horizontal ruler centered on `1.00 m` spanning `0.80 m` to `1.20 m` in `1 cm` steps with a finish-line mark, a draggable marker, `-1 cm` / `+1 cm` / `1.00 m` controls, a live speed-correction factor preview, and a positive numeric fallback input.

#### Scenario: Dragging the ruler marker updates measured distance and live correction
- **WHEN** expected distance is `1.00 m` and the user drags the ruler marker across the `0.80 m` to `1.20 m` track to `1.08 m`
- **THEN** the selected distance updates in `0.01 m` increments to `1.08 m` and the live correction preview displays `1.080`

#### Scenario: Fine nudges and numeric fallback handle out-of-range measurements
- **WHEN** the user enters `1.35` in the numeric fallback or nudges beyond `0.80 m` or `1.20 m`
- **THEN** the measured distance accepts `1.35 m`, updates the live correction preview using `1.35 m`, and clamps the visual marker cleanly to the track edge

#### Scenario: Disabled ruler blocks drag, nudge, and numeric edits
- **WHEN** the speed calibration ruler is disabled
- **THEN** pointer drags are ignored, the `-1 cm`, `+1 cm`, `1.00 m`, and numeric controls are disabled, and the measured distance does not change
