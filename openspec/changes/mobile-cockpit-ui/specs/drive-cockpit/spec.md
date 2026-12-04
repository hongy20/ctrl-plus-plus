# Spec Delta

## Purpose

Provides the mobile-first `Drive` Cockpit HUD with live speed, throttle, and steering gauges, simultaneous two-thumb multi-touch controls, Cruise Hold, orientation-aware Tilt driving, and Tap-vs-Hold progressive braking.

## ADDED Requirements

### Requirement: Drive cockpit tuning constants
The `Drive` cockpit SHALL export and reference the following canonical UI tuning constants by name:
- `BRAKE_TAP_MAX_MS = 250`
- `BRAKE_TAP_STEP_RATIO = 0.2`
- `TILT_DEADZONE_DEG = 5`
- `TILT_MAX_DEG = 30`

#### Scenario: Drive cockpit exports UI tuning constants
- **WHEN** UI components or tests import cockpit brake and tilt constants
- **THEN** each constant matches its specified canonical name and value

### Requirement: Live cockpit gauges and readiness gating
While on `Drive`, the UI SHALL display live Speed in `m/s` (derived from drive encoder `speedDegPerSec`, `tireDiameterMm`, `kCal`, and `drivePolarity`), Target Throttle `%`, and Steering (`%` and encoder degrees), disabling driving controls unless `VehicleDriver` is `READY` or `DRIVING` and battery is at or above `LOW_BATTERY_CUTOFF_PCT`, and prompting calibration if steering limits are uncalibrated.

#### Scenario: Gauges update from telemetry and uncalibrated steering warns user
- **WHEN** the Hub is connected with `calibration.centerPos === null`
- **THEN** live telemetry gauges render `m/s` and encoder values while steering controls indicate calibration is required before driving

### Requirement: Simultaneous multi-touch steering and throttle controls
In Touch mode, the UI SHALL render a spring-return horizontal steering pad (`-100%..+100%`, snapping back to `0` on pointer release/cancel) and a vertical throttle pad (`-100%..+100%`), each tracking its own captured `pointerId` so simultaneous two-thumb steering and throttle operate independently with coalesced outbound commands.

#### Scenario: Two-thumb simultaneous touch operates steering and throttle independently
- **WHEN** pointer 1 drags the vertical throttle pad while pointer 2 drags and releases the horizontal steering pad
- **THEN** steering snaps back to `0%` on pointer 2 release while throttle retains pointer 1's active input

### Requirement: Cruise Hold throttle release behavior
When Cruise Hold is OFF in Touch mode, releasing the throttle control SHALL reset target throttle to `0%` and smoothly ramp speed to `0` via `brake()`; when Cruise Hold is ON, releasing the throttle control SHALL retain the current target speed until adjusted or braked.

#### Scenario: Cruise Hold OFF ramps to stop on thumb release
- **WHEN** Cruise Hold is unchecked and the user releases the throttle control from `60%`
- **THEN** throttle resets to `0%` and `driver.brake()` ramps the vehicle smoothly to a stop

#### Scenario: Cruise Hold ON maintains target speed after release
- **WHEN** Cruise Hold is checked and the user releases the throttle control at `60%`
- **THEN** target throttle remains at `60%` and the vehicle continues cruising

### Requirement: Orientation-aware Tilt mode
Toggling Tilt mode ON SHALL invoke `DeviceOrientationEvent.requestPermission()` if present, capture initial `(beta, gamma)` as the zero baseline, adapt pitch/roll axes for portrait vs. landscape (`screen.orientation.angle`), map deltas outside `±TILT_DEADZONE_DEG` up to `±TILT_MAX_DEG` to throttle and steering `[-1, +1]`, provide a "Re-Center Tilt" button, and command `brake()` plus `setSteering(0)` when toggled OFF.

#### Scenario: Tilt mode normalizes pitch and roll beyond deadzone
- **WHEN** Tilt mode captures baseline `(beta: 45, gamma: 0)` in portrait and receives `(beta: 27.5, gamma: 17.5)`
- **THEN** deltas inside `±TILT_DEADZONE_DEG` yield `0` and deltas halfway between `TILT_DEADZONE_DEG` and `TILT_MAX_DEG` yield `0.5` normalized output

#### Scenario: Toggling Tilt mode OFF stops and centers vehicle
- **WHEN** the user switches from Tilt mode back to Touch mode
- **THEN** `driver.brake()` and `driver.setSteering(0)` are invoked immediately

### Requirement: Tap-vs-Hold progressive brake in Touch and Tilt modes
The Brake button SHALL be accessible in both Touch and Tilt modes; a tap shorter than `BRAKE_TAP_MAX_MS` SHALL step active target speed toward `0` by `BRAKE_TAP_STEP_RATIO` of max speed and ramp smoothly to that target, whereas a press held for at least `BRAKE_TAP_MAX_MS` SHALL ramp smoothly to `0` and engage hold-brake.

#### Scenario: Short brake tap steps speed down without full stop
- **WHEN** the vehicle is cruising at `100%` max speed and the user taps Brake for `< BRAKE_TAP_MAX_MS` in either Touch or Tilt mode
- **THEN** target speed steps down by `BRAKE_TAP_STEP_RATIO` (`80%` max speed) and `driver.brake(undefined, nextTargetMps)` ramps smoothly to the new target

#### Scenario: Long brake hold brings vehicle to full stop
- **WHEN** the user holds the Brake button for `>= BRAKE_TAP_MAX_MS`
- **THEN** `driver.brake()` ramps speed to `0` and engages motor hold-brake

### Requirement: Long Brake hold overrides Tilt throttle
When the press reaches `BRAKE_TAP_MAX_MS`, the cockpit SHALL discard queued non-zero Tilt throttle setpoints and suppress all new Tilt throttle commands until Brake is released and the full stop completes. Tilt throttle SHALL regain authority only after a fresh post-release sample is within the throttle deadzone, received after the full stop with driving controls enabled. Only subsequent samples may command non-zero throttle.

#### Scenario: Continued Tilt input cannot override a long Brake hold
- **WHEN** Brake reaches `BRAKE_TAP_MAX_MS` with a non-zero Tilt throttle setpoint queued, and non-neutral Tilt input continues through the hold and after release
- **THEN** the queued setpoint is discarded, Tilt does not override the ramp or hold-brake, and non-zero throttle stays blocked after release until a neutral sample arrives with driving controls enabled and the stop complete; a subsequent non-neutral sample can then command throttle
