# Spec Delta

## Purpose

Provides the mobile-first Drive cockpit with live speed, throttle, and steering gauges, simultaneous two-thumb multi-touch controls, Cruise Hold, orientation-aware Tilt driving, and Tap-vs-Hold progressive braking.

## ADDED Requirements

### Requirement: Live cockpit gauges and readiness gating
While on the Drive view, the app SHALL display live speed in `m/s`, target throttle percentage, and steering angle and percentage, disable drive and steer controls whenever unavailable for the current state, and prompt for calibration until session steering calibration completes.

#### Scenario: Gauges update from telemetry and unready steering warns user
- **WHEN** a hub connects while current-session steering is not yet calibrated
- **THEN** live gauges continue displaying speed and wheel angles while steering inputs stay disabled and prompt the user to calibrate steering

### Requirement: Simultaneous multi-touch steering and throttle controls
In Touch mode, the Drive view SHALL provide a spring-return horizontal steering pad (`-100%` to `+100%`, snapping back to `0%` on release) and a vertical throttle pad (`-100%` to `+100%`), each tracking its own touch independently so two-thumb steering and throttle operate simultaneously.

#### Scenario: Two-thumb simultaneous touch operates steering and throttle independently
- **WHEN** one thumb holds and drags the vertical throttle pad while a second thumb drags and releases the horizontal steering pad
- **THEN** steering snaps back to `0%` upon release while throttle keeps following the first thumb's active input

### Requirement: Cruise Hold throttle release behavior
When Cruise Hold is off in Touch mode, lifting or canceling a touch on the throttle pad SHALL clear pending throttle updates, reset target throttle to `0%`, and smoothly brake to a stop; when Cruise Hold is on, lifting or canceling a touch SHALL maintain the current target speed until adjusted or braked.

#### Scenario: Cruise Hold OFF ramps to stop on thumb release
- **WHEN** Cruise Hold is off and the user releases the throttle pad from `60%`
- **THEN** pending throttle updates clear, target throttle resets to `0%`, and progressive braking brings the vehicle smoothly to a stop

#### Scenario: Pointer cancel on Touch throttle obeys Cruise Hold setting
- **WHEN** a system gesture interrupts and cancels the Touch throttle gesture at `60%`
- **THEN** pending throttle updates clear and progressive braking stops the vehicle with `0%` throttle when Cruise Hold is off, or cruising speed persists when Cruise Hold is on

#### Scenario: Cruise Hold ON maintains target speed after release
- **WHEN** Cruise Hold is on and the user releases the throttle pad at `60%`
- **THEN** target throttle stays at `60%` and the vehicle continues cruising at speed

### Requirement: Orientation-aware Tilt mode
Switching Tilt mode on SHALL cancel active Touch tracking and pending commands, brake and center steering, request motion-sensor permission if required, capture a neutral baseline across portrait or landscape orientation, map `5°` deadzone through `30°` full tilt to full output, and offer a Re-Center Tilt action; switching Tilt off cancels pending updates before stopping and centering.

#### Scenario: Tilt mode normalizes pitch and roll beyond deadzone
- **WHEN** Tilt mode captures a portrait baseline and the phone tilts halfway between `5°` and `30°` along pitch and roll
- **THEN** tilts inside `±5°` remain at `0%` and halfway tilts produce `50%` normalized output

#### Scenario: Toggling Tilt mode ON stops prior Touch motion and invalidates pending commands
- **WHEN** Touch throttle is active at `60%` and the user switches Tilt mode on
- **THEN** active Touch tracking and pending Touch updates cancel and braking plus steering centering run immediately so prior Touch throttle cannot persist even if sensor permission is denied

#### Scenario: Toggling Tilt mode OFF cancels pending samples and stops vehicle
- **WHEN** a non-zero Tilt input is queued and the user switches back to Touch mode
- **THEN** pending Tilt updates cancel before braking and steering centering run so queued tilt cannot restart motion

### Requirement: Tap-vs-Hold progressive brake in Touch and Tilt modes
The Brake button SHALL remain accessible in both Touch and Tilt modes: a quick tap (`< 250 ms`) steps target speed toward zero by `20%` using smooth braking, while a long hold (`>= 250 ms`) brakes to a full stop with electrical hold; overlapping presses transfer control cleanly to the newest brake action.

#### Scenario: Short brake tap steps speed down without full stop
- **WHEN** cruising at `100%` max speed and the user taps Brake for less than `250 ms` in Touch or Tilt mode
- **THEN** target speed steps down by `20%` (to `80%` max speed), brakes smoothly to the new target, and completes without stopping

#### Scenario: Brake tap while accelerating clamps safely without accelerating
- **WHEN** target speed is `1.0 m/s` while actual speed is still accelerating through `0.2 m/s` and the user taps Brake (requesting `0.8 m/s`)
- **THEN** progressive braking clamps target speed to `0.2 m/s` without speeding up, completes cleanly, and updates displayed target throttle to match

#### Scenario: Long brake hold brings vehicle to full stop
- **WHEN** the user holds the Brake button for `250 ms` or longer
- **THEN** progressive braking slows to zero and engages active motor hold at standstill

### Requirement: Short Brake tap precedence in Tilt mode
When a short Brake tap (`< 250 ms`) triggers in Tilt mode, pending Tilt updates SHALL clear and Tilt throttle SHALL stay suppressed until the latest brake finishes (or Emergency Stop recovery clears the lock) AND a fresh tilt reading inside the `±5°` neutral deadzone arrives before subsequent tilting commands throttle.

#### Scenario: Continuing Tilt input cannot cancel a short Brake tap
- **WHEN** cruising at full Tilt throttle, the user taps Brake for under `250 ms`, and full-throttle tilt readings keep arriving
- **THEN** queued Tilt throttle updates are discarded, ongoing tilt does not interrupt the `80%` tap slowdown, and Tilt regains throttle control only after braking finishes and a fresh neutral reading arrives

### Requirement: Short Brake tap precedence in Touch mode
When a short Brake tap (`< 250 ms`) triggers in Touch mode, pending Touch throttle updates SHALL clear, active drags SHALL be ignored, finger release during the ramp SHALL keep the reduced speed, and Touch throttle SHALL resume only on a new touch gesture after the latest brake completes (or Emergency Stop recovery clears the lock).

#### Scenario: Touch throttle drag or release cannot cancel a short Brake tap
- **WHEN** the user drags Touch throttle while tapping Brake for under `250 ms`, then keeps dragging, lifts off, or cancels the gesture during the ramp
- **THEN** queued Touch updates clear, the `80%` reduced target speed holds without release braking until the tap ramp finishes, and Touch throttle resumes only on a new touch gesture afterward

#### Scenario: Overlapping Brake taps transfer gate ownership to the latest brake call
- **WHEN** a second Brake tap starts before an earlier Brake tap finishes
- **THEN** the first brake yields cleanly without unlocking throttle early, and throttle control unlocks only after the second brake finishes (followed by required post-completion input)

### Requirement: Long Brake hold overrides Tilt throttle
When Brake is held for `250 ms` or longer in Tilt mode, queued Tilt updates SHALL be discarded and Tilt throttle SHALL stay blocked until Brake is released, the latest brake finishes (or Emergency Stop recovery clears the lock), driving controls are enabled, and a fresh neutral tilt reading arrives before subsequent tilts accelerate.

#### Scenario: Continued Tilt input cannot override a long Brake hold
- **WHEN** Brake reaches `250 ms` while Tilt input continues through the hold and after Brake release
- **THEN** queued Tilt updates clear, no Tilt throttle command reaches the vehicle until release, braking completion, and enabled controls, and acceleration stays blocked until a fresh neutral deadzone reading arrives first

### Requirement: Long Brake hold overrides Touch throttle
When Brake is held for `250 ms` or longer in Touch mode, queued Touch throttle updates SHALL be discarded, active drags SHALL be ignored, and target throttle SHALL reset to `0%` until Brake is released, the latest brake completes (or Emergency Stop recovery clears the lock), and driving controls are enabled; Touch throttle resumes only on a new touch gesture afterward.

#### Scenario: Touch throttle cannot override a long Brake hold
- **WHEN** the user drags Touch throttle while holding Brake for `250 ms` or longer and keeps dragging after Brake release
- **THEN** queued Touch updates clear, ongoing drags are ignored with target throttle at `0%`, and speed commands resume only on a new touch gesture started after Brake release and braking completion

### Requirement: Brake-gate recovery on Emergency Stop resume
When an emergency stop or disconnect interrupts an active Touch or Tilt brake ramp, resuming to Ready SHALL clear the interrupted brake lock once Brake is released so driving can recover, while still requiring fresh post-recovery input (a new Touch gesture or a fresh neutral Tilt sample first).

#### Scenario: Touch throttle recovers after E-STOP interrupts a long Brake hold
- **WHEN** an emergency stop interrupts a long Touch Brake hold, the user releases Brake, and resumes back to Ready
- **THEN** the interrupted brake lock clears on recovery, prior uninterrupted drags stay ignored, and a new Touch throttle gesture resumes driving normally
