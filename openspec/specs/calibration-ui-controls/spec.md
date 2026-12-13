# calibration-ui-controls Specification

## Purpose

Defines the reusable, pointer-captured `SpeedCalRuler` component (`src/components/SpeedCalRuler.tsx`) and ruler range constants shared between the hardware bench and mobile cockpit views.

## Requirements

### Requirement: Calibration UI range constants
`src/core/constants.ts` SHALL export `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` and `SPEED_CAL_RULER_STEP_METERS = 0.01`.

#### Scenario: Ruler constants are exported by canonical name
- **WHEN** UI components or unit tests import speed calibration ruler constants
- **THEN** `SPEED_CAL_RULER_HALF_SPAN_METERS` equals `0.2` and `SPEED_CAL_RULER_STEP_METERS` equals `0.01`

### Requirement: Reusable speed calibration ruler component
`src/components/SpeedCalRuler.tsx` SHALL import only from `src/core/*`, `src/session/*`, or sibling UI modules, render a horizontal ruler focused on `SPEED_CAL_TARGET_METERS` (`0.80 m .. 1.20 m`, `1 cm` steps) with a finish-line mark, pointer-captured draggable marker, `-1 cm` / `+1 cm` / `1.00 m` controls, live `kCal` preview (`valueMeters / theoreticalMeters`), and a compact numeric fallback (`> 0`).

#### Scenario: Dragging the ruler marker updates measured distance and live kCal
- **WHEN** the user drags the `SpeedCalRuler` marker across the `0.80 m .. 1.20 m` track with `theoreticalMeters = 1.00`
- **THEN** `onChange` emits quantized `0.01 m` values (e.g. `1.08`) and the preview displays the matching `kCal` (`1.080`)

#### Scenario: Fine nudges and numeric fallback handle out-of-range measurements
- **WHEN** the user enters `1.35` in the numeric fallback or nudges beyond `[0.80, 1.20]`
- **THEN** `onChange` emits `1.35`, `kCal` previews `1.35 / theoreticalMeters`, and the visual marker clamps cleanly to the track edge

#### Scenario: Disabled ruler blocks drag, nudge, and numeric edits
- **WHEN** `SpeedCalRuler` is rendered with `disabled={true}`
- **THEN** pointer drags ignore input, nudge/reset buttons and the numeric input are disabled, and `onChange` is not invoked
