# Spec Delta

## REMOVED Requirements

### Requirement: Interactive speed calibration ruler
**Reason**: Renamed to `Interactive distance calibration ruler` so UI terminology matches 1-meter distance calibration and distance correction.
**Migration**: Replaced by `Interactive distance calibration ruler` below.

## ADDED Requirements

### Requirement: Interactive distance calibration ruler
The distance calibration interface SHALL show a horizontal ruler from `0.80 m` to `1.20 m` in `1 cm` steps centered on `1.00 m`. It SHALL show a finish mark, a draggable marker, and `-1 cm`, `+1 cm`, and `1.00 m` buttons. It SHALL also provide a live distance correction preview and a positive numeric input.

#### Scenario: Dragging the ruler marker updates measured distance and live correction
- **WHEN** the expected distance is `1.00 m` and the user drags the ruler marker to `1.08 m` along the `0.80 m` to `1.20 m` track.
- **THEN** the selected distance updates in `0.01 m` steps to `1.08 m`. The live distance correction preview shows `1.080`.

#### Scenario: Fine nudges and numeric fallback handle out-of-range measurements
- **WHEN** the user enters `1.35` in the numeric input or adjusts the distance past `0.80 m` or `1.20 m`.
- **THEN** the system accepts `1.35 m` and updates the live distance correction preview for `1.35 m`. The ruler holds the visual marker at the track edge.

#### Scenario: Disabled ruler blocks drag, nudge, and numeric edits
- **WHEN** the app disables the distance calibration ruler.
- **THEN** the ruler ignores pointer drags and disables the `-1 cm`, `+1 cm`, `1.00 m`, and numeric controls. The measured distance does not change.
