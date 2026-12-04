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
While on `Drive`, the UI SHALL display live Speed in `m/s` (from drive `speedDegPerSec`, `driveGearRatio`, `tireDiameterMm`, `kCal`, and `drivePolarity`), Target Throttle `%`, and Steering (`%` and encoder degrees), disabling driving controls unless `VehicleDriver` is `READY` or `DRIVING` and battery >= `LOW_BATTERY_CUTOFF_PCT`, and gating steering until `driver.isSteeringReady()` is `true`.

#### Scenario: Gauges update from telemetry and unready steering warns user
- **WHEN** the Hub is connected while `driver.isSteeringReady()` is `false`
- **THEN** live telemetry gauges render `m/s` and encoder values while steering controls are gated and prompt for session steering calibration

### Requirement: Simultaneous multi-touch steering and throttle controls
In Touch mode, the UI SHALL render a spring-return horizontal steering pad (`-100%..+100%`, snapping back to `0` on pointer release/cancel) and a vertical throttle pad (`-100%..+100%`), each tracking its own captured `pointerId` so simultaneous two-thumb steering and throttle operate independently with coalesced outbound commands.

#### Scenario: Two-thumb simultaneous touch operates steering and throttle independently
- **WHEN** pointer 1 drags the vertical throttle pad while pointer 2 drags and releases the horizontal steering pad
- **THEN** steering snaps back to `0%` on pointer 2 release while throttle retains pointer 1's active input

### Requirement: Cruise Hold throttle release behavior
When Cruise Hold is OFF in Touch mode, pointer release or `pointercancel` on the throttle control SHALL clear pending throttle writes, reset target throttle to `0%`, and ramp speed to `0` via `brake()`; when Cruise Hold is ON, release or `pointercancel` SHALL retain the current target speed until adjusted or braked.

#### Scenario: Cruise Hold OFF ramps to stop on thumb release
- **WHEN** Cruise Hold is unchecked and the user releases the throttle control from `60%`
- **THEN** pending throttle writes clear, throttle resets to `0%`, and `driver.brake()` ramps the vehicle smoothly to a stop

#### Scenario: Pointer cancel on Touch throttle obeys Cruise Hold setting
- **WHEN** `pointercancel` fires on the Touch throttle pad at `60%`
- **THEN** pending throttle writes clear and `driver.brake()` stops the car with `0%` throttle if Cruise Hold is OFF, or target speed is retained if Cruise Hold is ON

#### Scenario: Cruise Hold ON maintains target speed after release
- **WHEN** Cruise Hold is checked and the user releases the throttle control at `60%`
- **THEN** target throttle remains at `60%` and the vehicle continues cruising

### Requirement: Orientation-aware Tilt mode
Toggling Tilt ON SHALL cancel pending Touch coalescer setpoints and pointer tracking, call `brake()` and `setSteering(0)`, request `DeviceOrientationEvent.requestPermission()` if present, capture `(beta, gamma)` baseline, adapt portrait/landscape axes (`screen.orientation.angle`), map `±TILT_DEADZONE_DEG..±TILT_MAX_DEG` to `[-1, +1]`, and provide "Re-Center Tilt". Toggling Tilt OFF cancels pending Tilt setpoints before `brake()` and `setSteering(0)`.

#### Scenario: Tilt mode normalizes pitch and roll beyond deadzone
- **WHEN** Tilt mode captures baseline `(beta: 45, gamma: 0)` in portrait and receives `(beta: 27.5, gamma: 17.5)`
- **THEN** deltas inside `±TILT_DEADZONE_DEG` yield `0` and deltas halfway between `TILT_DEADZONE_DEG` and `TILT_MAX_DEG` yield `0.5` normalized output

#### Scenario: Toggling Tilt mode ON stops prior Touch motion and invalidates pending commands
- **WHEN** Touch throttle has commanded `60%` (or a Touch command/pointer is active) and the user toggles Tilt mode ON
- **THEN** pending Touch coalescer setpoints and active Touch pointer tracking cancel and `driver.brake()` plus `driver.setSteering(0)` run so prior Touch throttle cannot persist even if permission is denied or no orientation sample arrives

#### Scenario: Toggling Tilt mode OFF cancels pending samples and stops vehicle
- **WHEN** a non-zero Tilt setpoint is pending in the coalescer and the user switches from Tilt mode back to Touch mode
- **THEN** pending Tilt coalescer setpoints are canceled/invalidated first so they cannot restart motion after `driver.brake()` and `driver.setSteering(0)` run

### Requirement: Tap-vs-Hold progressive brake in Touch and Tilt modes
The Brake button SHALL work in Touch and Tilt modes: a tap (`< BRAKE_TAP_MAX_MS`) steps active target toward `0` by `BRAKE_TAP_STEP_RATIO` via `driver.brake(undefined, nextTargetMps)`, while a hold (`>= BRAKE_TAP_MAX_MS`) ramps to `0` with electrical brake. The cockpit SHALL track the latest brake token so an overlapping tap/hold supersedes the prior `brake()` promise and only the latest `{ completed: true }` (or `EMERGENCY_STOP` recovery) releases Touch/Tilt gates.

#### Scenario: Short brake tap steps speed down without full stop
- **WHEN** the vehicle is cruising at `100%` max speed and the user taps Brake for `< BRAKE_TAP_MAX_MS` in either Touch or Tilt mode
- **THEN** target speed steps down by `BRAKE_TAP_STEP_RATIO` (`80%` max speed) and `driver.brake(undefined, nextTargetMps)` ramps smoothly and resolves `{ completed: true }` on reaching the new target

#### Scenario: Brake tap while accelerating clamps safely without accelerating
- **WHEN** active target speed is `1.0` m/s while live speed is `0.2` m/s and the user taps Brake (requesting `0.8` m/s)
- **THEN** `driver.brake(undefined, 0.8)` clamps commanded speed to `0.2` m/s without accelerating, resolves `{ completed: true }`, and updates cockpit target throttle to match

#### Scenario: Long brake hold brings vehicle to full stop
- **WHEN** the user holds the Brake button for `>= BRAKE_TAP_MAX_MS`
- **THEN** `driver.brake()` ramps speed to `0`, engages motor electrical brake, and resolves `{ completed: true }`

### Requirement: Short Brake tap precedence in Tilt mode
When a short Brake tap (`< BRAKE_TAP_MAX_MS`) triggers in Tilt mode, the cockpit SHALL discard queued Tilt setpoints and suppress Tilt throttle until the latest `driver.brake()` resolves `{ completed: true }` (or `EMERGENCY_STOP` recovery clears the canceled gate) AND a fresh post-completion/post-recovery Tilt sample falls within the deadzone; only subsequent samples may command throttle.

#### Scenario: Continuing Tilt input cannot cancel a short Brake tap
- **WHEN** cruising at full Tilt throttle, the user taps Brake for `< BRAKE_TAP_MAX_MS` and full Tilt orientation samples continue arriving
- **THEN** queued Tilt throttle setpoints are discarded, continuing full Tilt samples do not cancel the `80%` brake ramp, and Tilt regains acceleration authority only after the latest `driver.brake()` resolves `{ completed: true }` and a fresh neutral deadzone sample arrives

### Requirement: Short Brake tap precedence in Touch mode
When a short Brake tap (`< BRAKE_TAP_MAX_MS`) triggers in Touch mode, the cockpit SHALL discard queued Touch throttle setpoints (including zero), ignore active drags, and ensure release/`pointercancel` during the ramp preserves the reduced target until the latest `driver.brake()` resolves `{ completed: true }` (or `EMERGENCY_STOP` recovery clears the gate). Touch throttle resumes only on a new pointer interaction afterward.

#### Scenario: Touch throttle drag or release cannot cancel a short Brake tap
- **WHEN** the user drags Touch throttle (Cruise Hold OFF or ON) while tapping Brake for `< BRAKE_TAP_MAX_MS`, then continues dragging, releases, or triggers `pointercancel` during the tap ramp
- **THEN** queued Touch throttle setpoints are discarded, the `80%` tap ramp preserves its reduced target speed without zero-target release braking until the latest `driver.brake()` resolves `{ completed: true }`, and Touch throttle resumes commanding speed only on a new pointer interaction after completion with controls enabled

#### Scenario: Overlapping Brake taps transfer gate ownership to the latest brake call
- **WHEN** a first Brake tap starts `driver.brake(undefined, target1)` and a second Brake tap starts `driver.brake(undefined, target2)` before the first completes
- **THEN** the first `brake()` resolves `{ completed: false }` without deadlocking or releasing the gate early, and Touch/Tilt throttle gating releases only once the second `brake()` resolves `{ completed: true }` (followed by required post-completion input)

### Requirement: Long Brake hold overrides Tilt throttle
When Brake reaches `BRAKE_TAP_MAX_MS`, the cockpit SHALL discard every queued Tilt setpoint (including zero) and block Tilt setpoints until Brake is released, the latest `driver.brake()` resolves `{ completed: true }` (or `EMERGENCY_STOP` recovery clears the gate), and controls are enabled. Tilt regains authority only after a fresh post-completion/post-recovery sample within the deadzone; only subsequent samples may command non-zero throttle.

#### Scenario: Continued Tilt input cannot override a long Brake hold
- **WHEN** Brake reaches `BRAKE_TAP_MAX_MS` with any Tilt throttle setpoint (zero or non-zero) queued, and Tilt input continues through the hold and after release
- **THEN** every queued Tilt setpoint is discarded, no Tilt setpoint reaches the driver until release, the latest `driver.brake()` resolving `{ completed: true }`, and enabled driving controls, and non-zero throttle stays blocked until a fresh post-completion neutral sample arrives followed by a subsequent sample

### Requirement: Long Brake hold overrides Touch throttle
When a Touch-mode Brake press reaches `BRAKE_TAP_MAX_MS`, the cockpit SHALL discard queued Touch throttle setpoints (including zero), ignore active drags, and reset target throttle to `0%` until Brake is released, the latest `driver.brake()` resolves `{ completed: true }` (or `EMERGENCY_STOP` recovery clears the canceled gate), and controls are enabled. Touch throttle resumes only on a new pointer interaction afterward.

#### Scenario: Touch throttle cannot override a long Brake hold
- **WHEN** the user drags Touch throttle while holding Brake for `>= BRAKE_TAP_MAX_MS`, and continues dragging after Brake release
- **THEN** queued Touch throttle setpoints are discarded, active drags are ignored with target throttle reset to `0%`, and speed commands resume only on a new pointer interaction started after Brake release, the latest `driver.brake()` resolving `{ completed: true }`, and enabled controls

### Requirement: Brake-gate recovery on Emergency Stop resume
When `EMERGENCY_STOP` or disconnect interrupts an active Touch or Tilt brake ramp (`driver.brake()` resolves `{ completed: false }` or rejects), returning to `READY` via `Resume` SHALL clear the canceled brake-operation gate once Brake is released so controls recover, while still requiring fresh post-recovery input (a new Touch pointer interaction or a fresh Tilt deadzone sample followed by a subsequent sample).

#### Scenario: Touch throttle recovers after E-STOP interrupts a long Brake hold
- **WHEN** a long Touch Brake hold is interrupted by `emergencyStop()`, the user releases Brake, and resumes via `resetEmergencyStop()` to `READY`
- **THEN** the canceled brake-completion gate is cleared on recovery without waiting for `{ completed: true }`, prior pointer drags remain ignored, and a new Touch throttle pointer interaction resumes driving
