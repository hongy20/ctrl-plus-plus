# Spec Delta

## Purpose

Provides the mobile Drive view with live speed, throttle, and steering gauges, two-thumb touch controls, Cruise Hold, orientation-aware Tilt driving, and Tap-vs-Hold braking.

## ADDED Requirements

### Requirement: Live cockpit gauges and readiness gating
On the Drive view, the app SHALL show live speed in `m/s`, target throttle percentage, and steering angle and percentage. It SHALL disable drive and steer controls when unavailable for the current state, and SHALL prompt for calibration until session steering finishes.

#### Scenario: Gauges update from telemetry and unready steering warns user
- **WHEN** a hub connects while current-session steering is not yet calibrated.
- **THEN** live gauges show speed and wheel angles while steering inputs stay disabled and prompt the user to calibrate steering.

### Requirement: Simultaneous multi-touch steering and throttle controls
In Touch mode, Drive SHALL provide a horizontal steering pad (`-100%` to `+100%`) and a vertical throttle pad (`-100%` to `+100%`). Steering SHALL return to `0%` on release, and both pads SHALL track independent touches simultaneously.

#### Scenario: Two-thumb simultaneous touch operates steering and throttle independently
- **WHEN** one thumb holds and drags the vertical throttle pad while a second thumb drags and releases the horizontal steering pad.
- **THEN** steering returns to `0%` on release while throttle keeps following the first thumb's active input.

### Requirement: Cruise Hold throttle release behavior
When Cruise Hold is off in Touch mode, releasing or canceling throttle SHALL clear pending updates, reset throttle to `0%`, and brake smoothly. When Cruise Hold is on, releasing or canceling touch SHALL keep current target speed.

#### Scenario: Cruise Hold OFF ramps to stop on thumb release
- **WHEN** Cruise Hold is off and the user releases the throttle pad from `60%`.
- **THEN** pending throttle updates clear, target throttle resets to `0%`, and progressive braking brings the vehicle to a stop.

#### Scenario: Pointer cancel on Touch throttle obeys Cruise Hold setting
- **WHEN** a system gesture cancels the Touch throttle gesture at `60%`.
- **THEN** pending throttle updates clear. Progressive braking stops the vehicle with `0%` throttle when Cruise Hold is off, or cruising speed stays active when Cruise Hold is on.

#### Scenario: Cruise Hold ON maintains target speed after release
- **WHEN** Cruise Hold is on and the user releases the throttle pad at `60%`.
- **THEN** target throttle stays at `60%` and the vehicle continues cruising at speed.

### Requirement: Orientation-aware Tilt mode
Turning Tilt mode on SHALL cancel Touch tracking and pending commands, brake and center steering, request motion permission if needed, and capture a baseline. It SHALL map `5°` deadzone through `30°` tilt to full output and provide Re-Center Tilt. Turning Tilt off SHALL cancel pending updates before stopping.

#### Scenario: Tilt mode normalizes pitch and roll beyond deadzone
- **WHEN** Tilt mode captures a portrait baseline and the phone tilts halfway between `5°` and `30°` along pitch and roll.
- **THEN** tilts inside `±5°` stay at `0%` and halfway tilts produce `50%` normalized output.

#### Scenario: Toggling Tilt mode ON stops prior Touch motion and invalidates pending commands
- **WHEN** Touch throttle is active at `60%` and the user turns Tilt mode on.
- **THEN** active Touch tracking and pending Touch updates cancel. Braking and steering centering run immediately so prior Touch throttle cannot persist even if permission is denied.

#### Scenario: Toggling Tilt mode OFF cancels pending samples and stops vehicle
- **WHEN** a non-zero Tilt input is queued and the user switches back to Touch mode.
- **THEN** pending Tilt updates cancel before braking and steering centering run so queued tilt cannot restart motion.

### Requirement: Tap-vs-Hold progressive brake in Touch and Tilt modes
The Brake button SHALL stay accessible in both Touch and Tilt modes. A short tap (`< 250 ms`) SHALL step target speed toward zero by `20%` with smooth braking. A long hold (`>= 250 ms`) SHALL brake to stop with motor hold, and newer presses take control.

#### Scenario: Short brake tap steps speed down without full stop
- **WHEN** cruising at `100%` max speed and the user taps Brake for under `250 ms` in Touch or Tilt mode.
- **THEN** target speed steps down by `20%` to `80%` max speed. Smooth braking reaches the new target without stopping.

#### Scenario: Brake tap while accelerating clamps safely without accelerating
- **WHEN** target speed is `1.0 m/s` while actual speed accelerates through `0.2 m/s` and the user taps Brake for `0.8 m/s`.
- **THEN** progressive braking clamps target speed to `0.2 m/s` without speeding up, completes, and updates shown target throttle.

#### Scenario: Long brake hold brings vehicle to full stop
- **WHEN** the user holds the Brake button for `250 ms` or longer.
- **THEN** progressive braking slows to zero and engages active motor hold at standstill.

### Requirement: Short Brake tap precedence in Tilt mode
When a short Brake tap (`< 250 ms`) triggers in Tilt mode, pending Tilt updates SHALL clear. Tilt throttle SHALL stay blocked until braking finishes (or Emergency Stop clears the lock) and a fresh `±5°` neutral reading arrives.

#### Scenario: Continuing Tilt input cannot cancel a short Brake tap
- **WHEN** cruising at full Tilt throttle, the user taps Brake for under `250 ms`, and full-throttle tilt readings keep arriving.
- **THEN** the app discards queued Tilt throttle updates without interrupting the `80%` slowdown. Tilt regains throttle control only after braking finishes and a fresh neutral reading arrives.

### Requirement: Short Brake tap precedence in Touch mode
When a short Brake tap (`< 250 ms`) triggers in Touch mode, pending Touch updates SHALL clear and active drags SHALL stay ignored. Releasing a finger during the ramp SHALL keep the reduced speed. Touch throttle SHALL resume only on a new gesture after the brake finishes or Emergency Stop recovery.

#### Scenario: Touch throttle drag or release cannot cancel a short Brake tap
- **WHEN** the user drags Touch throttle while tapping Brake for under `250 ms`, then keeps dragging, releases, or cancels during the ramp.
- **THEN** queued Touch updates clear, and the `80%` target speed holds without release braking until the ramp finishes. Touch throttle resumes only on a new touch gesture afterward.

#### Scenario: Overlapping Brake taps transfer gate ownership to the latest brake call
- **WHEN** a second Brake tap starts before an earlier Brake tap finishes.
- **THEN** the first brake yields cleanly without unlocking throttle early. Throttle control unlocks only after the second brake finishes and required input arrives.

### Requirement: Long Brake hold overrides Tilt throttle
When Brake is held `250 ms` or longer in Tilt mode, queued Tilt updates SHALL clear. Tilt throttle SHALL stay blocked until Brake releases and braking finishes (or Emergency Stop clears the lock). Driving controls MUST also be enabled and a fresh neutral tilt reading MUST arrive.

#### Scenario: Continued Tilt input cannot override a long Brake hold
- **WHEN** Brake reaches `250 ms` while Tilt input continues through the hold and after Brake release.
- **THEN** queued Tilt updates clear, and no Tilt throttle sends until release, braking completion, and enabled controls. Acceleration stays blocked until a fresh neutral reading arrives first.

### Requirement: Long Brake hold overrides Touch throttle
When Brake is held `250 ms` or longer in Touch mode, queued Touch updates SHALL clear. Active drags SHALL stay ignored, and throttle SHALL reset to `0%`. Throttle SHALL stay blocked until Brake releases, braking finishes (or Emergency Stop clears), and controls enable, resuming on a new gesture.

#### Scenario: Touch throttle cannot override a long Brake hold
- **WHEN** the user drags Touch throttle while holding Brake for `250 ms` or longer and keeps dragging after release.
- **THEN** queued Touch updates clear and active drags stay ignored at `0%` throttle. Speed commands resume only on a new gesture after Brake release and braking completion.

### Requirement: Brake-gate recovery on Emergency Stop resume
When emergency stop or disconnect interrupts an active Touch or Tilt brake ramp, resuming to Ready SHALL clear the interrupted brake lock once Brake releases. Recovery SHALL still require fresh post-recovery input (a new Touch gesture or fresh neutral Tilt sample first).

#### Scenario: Touch throttle recovers after E-STOP interrupts a long Brake hold
- **WHEN** emergency stop interrupts a long Touch Brake hold, the user releases Brake, and resumes to Ready.
- **THEN** the interrupted brake lock clears on recovery, uninterrupted drags stay ignored, and a new Touch gesture resumes driving normally.
