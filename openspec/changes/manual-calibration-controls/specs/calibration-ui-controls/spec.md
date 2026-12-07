# Spec Delta

## Purpose

Defines reusable, pointer-captured calibration UI controls (`SpeedCalRuler`, `SteeringCalDial`, and `createLatestCoalescer`) under `src/components/` shared between the hardware bench and mobile cockpit views.

## ADDED Requirements

### Requirement: Calibration UI range constants
`src/core/constants.ts` SHALL export `SPEED_CAL_RULER_HALF_SPAN_METERS = 0.2` and `SPEED_CAL_RULER_STEP_METERS = 0.01`.

#### Scenario: Ruler constants are exported by canonical name
- **WHEN** UI components or unit tests import speed calibration ruler constants
- **THEN** `SPEED_CAL_RULER_HALF_SPAN_METERS` equals `0.2` and `SPEED_CAL_RULER_STEP_METERS` equals `0.01`

### Requirement: Reusable speed calibration ruler component
`src/components/SpeedCalRuler.tsx` SHALL import only from `src/core/*`, `src/session/*`, or sibling UI modules, render a horizontal ruler focused on `SPEED_CAL_TARGET_METERS` (`0.80 m .. 1.20 m`, `1 cm` steps) with a finish-line mark, pointer-captured draggable marker, `-1 cm` / `+1 cm` / `1.00 m` controls, live `kCal` preview (`valueMeters / theoreticalMeters`), and a compact numeric fallback for out-of-range distances (`> 0`).

#### Scenario: Dragging the ruler marker updates measured distance and live kCal
- **WHEN** the user drags the `SpeedCalRuler` marker across the `0.80 m .. 1.20 m` track with `theoreticalMeters = 1.00`
- **THEN** `onChange` emits quantized `0.01 m` values (e.g. `1.08`) and the preview displays the matching `kCal` (`1.080`)

#### Scenario: Fine nudges and numeric fallback handle out-of-range measurements
- **WHEN** the user enters `1.35` in the numeric fallback or nudges beyond `[0.80, 1.20]`
- **THEN** `onChange` emits `1.35`, `kCal` previews `1.35 / theoreticalMeters`, and the visual marker clamps cleanly to the track edge

#### Scenario: Disabled ruler blocks drag, nudge, and numeric edits
- **WHEN** `SpeedCalRuler` is rendered with `disabled={true}`
- **THEN** pointer drags ignore input, nudge/reset buttons and the numeric input are disabled, and `onChange` is not invoked

### Requirement: Reusable steering calibration dial component
`src/components/SteeringCalDial.tsx` SHALL import only from `src/core/*`, `src/session/*`, or sibling UI modules, render a top-arc clock dial around 12 o'clock (`0°` = auto-homed midpoint) with pointer-captured rotational drag (visual knob clamped to `[minTrimDeg, maxTrimDeg]`), `-1°` / `0°` Reset / `+1°` buttons, true `trimDeg` and limit readouts, and immediate live `onChange` updates without internal Save/Cancel buttons.

#### Scenario: Dragging or nudging the dial emits clamped integer trim immediately
- **WHEN** `SteeringCalDial` is enabled with `minTrimDeg: -24`, `maxTrimDeg: 24` and the user rotates the dial or clicks `+1°` / `-1°`
- **THEN** `onChange` fires immediately with an integer degree clamped within `[-24, 24]`; host views provide the external `Save Steering Cal` action alongside the dial

#### Scenario: Tightened bounds clamp only the visual knob while displaying true trimDeg
- **WHEN** `trimDeg` is `30` while `minTrimDeg: -20`, `maxTrimDeg: 20`
- **THEN** the readout displays `+30°`, the visual knob renders clamped at the `+20°` limit stop, and dragging/nudging emits values clamped to `[-20, 20]`

#### Scenario: Reset button returns steering trim to 12 o'clock
- **WHEN** current trim is non-zero and the user clicks the `0°` Reset button
- **THEN** `onChange(0)` fires immediately to return the wheels to the auto-homed midpoint

#### Scenario: Disabled dial locks interaction before homing or outside CALIBRATING
- **WHEN** `SteeringCalDial` is rendered with `disabled={true}`
- **THEN** pointer drags and fine buttons do not emit `onChange`

### Requirement: Latest-value coalescing for live steering trim
`src/components/latest-coalescer.ts` SHALL export `createLatestCoalescer` ensuring at most one async dispatch runs at a time, coalescing intermediate updates to the latest value, skipping redundant consecutive duplicates, and dropping queued work on `cancel()`.

#### Scenario: Rapid trim updates coalesce without overlapping writes
- **WHEN** sequential `push(1)`, `push(2)`, `push(3)` calls occur while `push(1)` is still awaiting BLE dispatch
- **THEN** `push(2)` is dropped, only `push(3)` dispatches after `push(1)` settles, and an immediate duplicate `push(3)` is skipped

#### Scenario: Cancel prevents queued updates from running after state exit
- **WHEN** `cancel()` is called while a dispatch is in flight and another value is queued
- **THEN** the queued value is discarded and never invokes the dispatch callback
