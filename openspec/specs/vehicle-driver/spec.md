# vehicle-driver Specification

## Purpose

Defines vehicle operating states, session setup, calibrated steering and speed control, progressive braking, telemetry watchdog, emergency stop, battery protection, and disconnect.

## Requirements

### Requirement: Vehicle operating states and allowed actions
The system SHALL enforce six operating states: Disconnected, Connecting, Ready, Calibrating, Driving, and Emergency Stop. It SHALL permit only safe actions for each state as the single gating authority across control and UI layers.

#### Scenario: Operating states permit and reject actions consistently
- **WHEN** the caller requests actions across vehicle operating states.
- **THEN** Calibrating blocks driving, steering, and braking, and Driving blocks calibration. Disconnected allows only connect and local emergency stop, and Emergency Stop allows only safe resume or disconnect.

### Requirement: Connecting and initializing a hub session
On connect, the system SHALL query hub identity and status, load the hub profile, apply LED color, configure drive ramping, and subscribe to live telemetry. It SHALL require fresh session steering calibration, wait for battery `>= 10%` before Ready, and disconnect on setup errors.

#### Scenario: Successful connection initializes profile and telemetry subscriptions
- **WHEN** connection completes with a hub and a fresh battery reading of `10%` or higher arrives.
- **THEN** the vehicle enters Ready with the active profile loaded, the hub LED set, and live telemetry subscriptions active.

#### Scenario: Reconnect waits for fresh battery reading before Ready
- **WHEN** a hub with prior low-battery history disconnects and reconnects before a new battery reading arrives.
- **THEN** any stale low-battery latch resets. The vehicle waits for a fresh battery reading before entering Ready or accepting drive commands.

#### Scenario: Failed handshake disconnects cleanly
- **WHEN** an error occurs during initialization after Bluetooth pairing succeeds.
- **THEN** the connection closes and the vehicle returns to Disconnected.

### Requirement: Full-range calibrated steering control
In Ready or Driving, steering SHALL reject unless calibrated in the current session. When calibrated, it SHALL map normalized input across `100%` of the calibrated span and steer right or left correctly regardless of wiring. After a manual turn or post-stop recentering finishes, the system SHALL release active position hold to silent passive braking once steering settles or stalls for `250 ms` (ignoring `±1°` chatter) or reaches a `1500 ms` fallback timeout, unless superseded or stopped first.

#### Scenario: Uncalibrated steering rejects manual steering
- **WHEN** the user commands steering before any steering calibration exists.
- **THEN** the system rejects the command and sends no steering motion.

#### Scenario: Reconnected hub rejects steering until calibrated in current session
- **WHEN** a hub finishes steering calibration, disconnects, and reconnects, and the user commands steering before new calibration.
- **THEN** the system rejects the command without moving steering until fresh session steering calibration finishes.

#### Scenario: Calibrated steering uses 100% of the calibrated physical stop span
- **WHEN** steering stops are `[-100, +100]` centered at `0` and full right (`+1.0`) or full left (`-1.0`) is commanded.
- **THEN** steering targets `+100` for full right and `-100` for full left across the full calibrated span.

#### Scenario: Reversed motor orientation maps steering direction correctly
- **WHEN** steering wiring is reversed, homing detects stops at `90` (left) and `-110` (right), and full right (`+1.0`) is commanded.
- **THEN** the system applies bounds `[-110, 90]` centered at `-10` for the session and commands `-110` (physical right).

#### Scenario: Stationary full-lock steering releases active motor hold after stall or settle
- **WHEN** the vehicle is in Ready, the user commands full left steering against tire scrub, and the steering angle stays within `1°` chatter for `250 ms`.
- **THEN** the system sends a silent passive-brake release to the steering motor so the motor stops humming against the stop.

#### Scenario: Manual steering while driving releases active motor hold after stall or settle
- **WHEN** the vehicle drives manually outside heading hold, the user commands a turn, and steering motion settles within `1°` for `250 ms`.
- **THEN** the system sends a silent passive-brake release to the steering motor while driving continues normally.

#### Scenario: Already-stalled steering with no new movement releases after the settle window
- **WHEN** the user repeats a steering command at an already-stalled angle and no new steering encoder updates arrive for `250 ms`.
- **THEN** the system still triggers the silent passive-brake release after the `250 ms` settle window.

#### Scenario: Slow steering travel extends settle detection up to the fallback timeout
- **WHEN** the steering wheel keeps turning by at least `2°` steps past `250 ms` until `1500 ms` elapses.
- **THEN** each `2°` movement resets the `250 ms` quiet window, and the `1500 ms` fallback timeout triggers the silent passive-brake release.

#### Scenario: Newer steering or safety events cancel pending stall-settle release
- **WHEN** a newer steering command, heading hold engagement, calibration run, emergency stop, or disconnect occurs during the `250 ms` settle window.
- **THEN** the pending stall-settle release cancels immediately without sending a stale release command.

#### Scenario: Post-stop heading-hold recentering releases active motor hold after settling
- **WHEN** driving with active heading hold stops cleanly, triggering a steering recenter command, and steering settles for `250 ms`.
- **THEN** the system sends a silent passive-brake release after the recenter move settles.

### Requirement: Driving speed control
In Ready or Driving, setting a target speed SHALL cancel any active braking ramp. It SHALL scale speed with motor direction, enter Driving for non-zero speeds, and stop to Ready for zero speed.

#### Scenario: Non-zero speed enters Driving with motor direction applied
- **WHEN** the user commands maximum forward speed on a `42124` vehicle.
- **THEN** the drive motor runs at full speed in the forward orientation and state enters Driving.

#### Scenario: Setting speed to zero supersedes brake ramp and enters Ready
- **WHEN** the user commands zero speed while driving or actively braking.
- **THEN** any active braking ramp cancels, the drive motor stops, and state becomes Ready.

### Requirement: Smooth progressive braking
Braking SHALL support full stops and partial slowdowns at configurable intensity (`60%` default). It SHALL taper speed with a hard-initial ease-out curve within `800 ms` for default full stops and proportionally shorter durations down to `100 ms` for partial slowdowns. It SHALL skip duplicate steps, hold stopped wheels (`< 0.05 m/s`), clamp safely while accelerating, reject speeding up or reversing, and report interruptions.

#### Scenario: Full progressive brake engages standstill hold near zero
- **WHEN** the user triggers a full brake at `60%` intensity while driving at `1.0 m/s`.
- **THEN** speed drops most sharply on the first steps, tapers smoothly to zero within `800 ms`, engages motor hold below `0.05 m/s`, returns to Ready, and completes normally.

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** the user triggers a partial brake to `0.4 m/s` at `60%` intensity while driving at `1.0 m/s`.
- **THEN** speed slows with larger initial steps tapering toward `0.4 m/s` in proportionally less than `800 ms`, stays in Driving without locking wheels, and completes normally.

#### Scenario: Braking intensity scales ramp duration faster or slower than default
- **WHEN** the user triggers braking at `100%` intensity versus `30%` intensity from the same speed.
- **THEN** `100%` intensity finishes faster than the `800 ms` nominal duration, and `30%` intensity ramps over a longer duration.

#### Scenario: Partial brake while accelerating clamps safely without accelerating
- **WHEN** target speed is `1.0 m/s`, actual speed accelerates through `0.2 m/s`, and the user triggers a brake to `0.8 m/s`.
- **THEN** the brake succeeds without rejecting, clamps target speed down to `0.2 m/s` without speeding up, and completes normally.

#### Scenario: Partial brake target below standstill threshold snaps to full stop
- **WHEN** the vehicle cruises at `0.065 m/s` and a partial brake targets `0.032 m/s` (below `0.05 m/s`).
- **THEN** braking goes to a full stop with electrical brake hold and enters Ready instead of leaving the motor turning slowly.

#### Scenario: Progressive brake avoids duplicate consecutive speed updates
- **WHEN** consecutive braking ticks map to the same discrete motor speed step.
- **THEN** the driver omits the redundant motor command while braking progress keeps advancing.

#### Scenario: Brake rejects targets that accelerate or reverse direction
- **WHEN** the vehicle drives forward at `1.0 m/s` and a brake target of `2.0 m/s` or `-0.5 m/s` is requested.
- **THEN** the brake rejects without changing target speed or sending motor commands.

#### Scenario: Superseded brake ramp reports incomplete
- **WHEN** a new brake, drive speed command, or emergency stop interrupts an active partial brake before target speed.
- **THEN** the interrupted brake reports incomplete instead of completed.

#### Scenario: Braking without explicit intensity uses the 60% default
- **WHEN** the user triggers braking while driving without specifying an intensity.
- **THEN** progressive braking ramps along the ease-out curve using the driver's `60%` default braking intensity.

### Requirement: Telemetry watchdog during motion
While Driving or Calibrating, the system SHALL run a `1000 ms` telemetry watchdog polling active motor feedback as needed. If no feedback arrives from the active motor for `1000 ms`, it SHALL trigger an emergency stop regardless of other sensor updates.

#### Scenario: Telemetry silence triggers emergency stop
- **WHEN** the vehicle drives or calibrates and no feedback arrives from the monitored motor for `1000 ms`.
- **THEN** the telemetry watchdog triggers an emergency stop automatically even if another motor reports updates.

#### Scenario: Regular feedback keeps telemetry watchdog armed
- **WHEN** feedback from the monitored motor arrives within `1000 ms` during motion.
- **THEN** the telemetry watchdog resets and triggers no false emergency stop.

### Requirement: Emergency stop behavior
While disconnected, emergency stop SHALL clear local state without hub writes. While connected, it SHALL synchronously latch Emergency Stop, cancel active routines so stale writes cannot revert state, and send stop commands ahead of ordinary traffic.

#### Scenario: Emergency stop while disconnected stays Disconnected without hub writes
- **WHEN** the caller triggers emergency stop while disconnected.
- **THEN** local speed and calibration tracking clear without Bluetooth commands, and state stays Disconnected.

#### Scenario: Emergency stop halts motors immediately
- **WHEN** emergency stop triggers during driving or calibration.
- **THEN** active timers and routines stop, emergency stop commands brake the drive motor and cut steering power, and state enters Emergency Stop.

#### Scenario: Emergency stop latches synchronously before writes finish
- **WHEN** emergency stop triggers while driving and a new speed command arrives before stop commands finish sending.
- **THEN** state enters Emergency Stop immediately, the new speed command rejects, and no post-stop drive command runs.

#### Scenario: In-flight drive completion cannot overwrite Emergency Stop
- **WHEN** a drive command is sending when emergency stop triggers and that write finishes afterward.
- **THEN** the stale write does not restore Driving or re-arm the telemetry watchdog. Emergency Stop stays active until resumed.

#### Scenario: Telemetry watchdog emergency stop retains full send timeout on an open link
- **WHEN** the telemetry watchdog expires while the Bluetooth link stays open and triggers emergency stop.
- **THEN** each emergency stop command receives the full `500 ms` send timeout. A simultaneously timed-out ordinary command closes Bluetooth immediately.

### Requirement: Resuming from emergency stop
Resuming from Emergency Stop SHALL return to Ready only after stop commands finish sending, while Bluetooth stays connected, and while battery is at least `10%`. Otherwise resume SHALL reject.

#### Scenario: Reset rejected while emergency-stop writes are pending
- **WHEN** emergency-stop commands still send and the user requests resume.
- **THEN** resume rejects without entering Ready so new driving commands cannot queue early.

#### Scenario: Resume blocked when Bluetooth is disconnected
- **WHEN** the user requests resume while disconnected.
- **THEN** resume rejects and state stays Disconnected.

#### Scenario: Resume blocked while connected below low-battery cutoff
- **WHEN** the user requests resume while connected with hub battery below `10%`.
- **THEN** resume rejects and state stays Emergency Stop.

### Requirement: Low-battery cutoff protection
When reported hub battery drops below `10%` while connected, the system SHALL trigger an emergency stop immediately and latch low-battery protection. It SHALL reject driving, steering, calibration, and resume until battery recovers to `10%` or higher or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a connected hub reports battery at `9%` (below the `10%` cutoff).
- **THEN** emergency stop triggers immediately, and later driving, steering, calibration, and resume attempts reject.

### Requirement: Voluntary and unexpected disconnection
Voluntary disconnect SHALL block new motor commands, brake drive, and cut steering power ahead of queued traffic. It SHALL wait while moving until stopped or timed out and close Bluetooth. Unexpected drop SHALL clear active routines, flag loss, and allow reconnect.

#### Scenario: Voluntary disconnect supersedes queued commands to brake drive and cut steering power
- **WHEN** disconnect triggers while connected with ordinary motor commands queued.
- **THEN** active routines stop and queued motor commands cancel. Stop commands run before Bluetooth closes, and unexpected-disconnect stays false.

#### Scenario: Voluntary disconnect while moving holds brake until stopped
- **WHEN** disconnect triggers while moving (`>= 0.05 m/s`) and braking succeeds.
- **THEN** Bluetooth stays open under the disconnect lock until speed drops below `0.05 m/s` (or timeout/link error), then closes to Disconnected.

#### Scenario: Disconnect lock rejects concurrent motor commands before link closes
- **WHEN** disconnect starts and a speed or calibration command arrives before Bluetooth closes.
- **THEN** the concurrent command rejects immediately without restarting motors or bypassing disconnect.

#### Scenario: Unexpected Bluetooth drop while driving allows direct reconnect
- **WHEN** Bluetooth drops unexpectedly while driving.
- **THEN** active routines clear, state becomes Disconnected, unexpected disconnect flags true, and a new connection can start immediately.
