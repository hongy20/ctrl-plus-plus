# vehicle-driver Specification

## Purpose

Defines vehicle operating states, session setup, calibrated steering and speed control, progressive braking, telemetry watchdog, emergency stop, battery protection, and disconnect.

## Requirements

### Requirement: Vehicle operating states and allowed actions
The system SHALL enforce six operating states: Disconnected, Connecting, Ready, Calibrating, Driving, and Emergency Stop. It SHALL permit only safe actions for each state as the single gating authority across control and UI layers. Saving distance correction is a browser-only update allowed in Ready, Driving, and Emergency Stop, and blocked in Calibrating, Connecting, and Disconnected.

#### Scenario: Operating states permit and reject actions consistently
- **WHEN** the caller requests actions across vehicle operating states.
- **THEN** Calibrating blocks driving, steering, braking, and saving distance correction, and Driving blocks calibration routines while allowing saving distance correction. Ready and Emergency Stop allow saving distance correction. Disconnected allows only connect and local emergency stop, and Emergency Stop allows only safe resume, saving distance correction, or disconnect.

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

### Requirement: Calibrated steering range and parked release
In Ready or Driving, steering SHALL reject unless calibrated in the current session. When calibrated, it SHALL map input across `100%` of the calibrated span and steer correctly regardless of wiring. In Ready, after a manual turn or post-stop recentering, the system SHALL release active hold to silent passive braking after `250 ms` of settle or stall (ignoring `±1°` chatter) or a `1500 ms` fallback, unless superseded or stopped first. In Driving, it SHALL NOT release.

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
- **THEN** the system sends a silent passive-brake release to the steering motor so the motor stops humming against the stop, and it keeps the remembered steering target.

#### Scenario: Manual steering while driving keeps active hold
- **WHEN** the vehicle drives manually outside heading hold, the user commands a turn, and steering motion settles within `1°` for `250 ms`.
- **THEN** the system does not send a passive-brake release and keeps active steering hold while driving continues.

#### Scenario: Already-stalled steering with no new movement releases after the settle window
- **WHEN** the vehicle is in Ready, the user repeats a steering command at an already-stalled angle, and no new steering encoder updates arrive for `250 ms`.
- **THEN** the system still triggers the silent passive-brake release after the `250 ms` settle window and keeps the remembered target.

#### Scenario: Slow steering travel extends settle detection up to the fallback timeout
- **WHEN** the vehicle is in Ready and the steering wheel keeps turning by at least `2°` steps past `250 ms` until `1500 ms` elapses.
- **THEN** each `2°` movement resets the `250 ms` quiet window, and the `1500 ms` fallback timeout triggers the silent passive-brake release.

#### Scenario: Newer steering or safety events cancel pending stall-settle release
- **WHEN** a newer steering command, heading hold engagement, calibration run, emergency stop, or disconnect occurs during the `250 ms` settle window.
- **THEN** the pending stall-settle release cancels immediately without sending a stale release command.

#### Scenario: Post-stop heading-hold recentering releases active motor hold after settling
- **WHEN** driving with active heading hold stops cleanly into Ready, triggering a steering recenter command, and steering settles for `250 ms`.
- **THEN** the system sends a silent passive-brake release after the recenter move settles.

#### Scenario: Clean stop returns to Ready and applies settle release
- **WHEN** driving stops cleanly and the vehicle returns to Ready.
- **THEN** active steering hold releases to silent passive braking once steering settles for `250 ms` or hits the `1500 ms` fallback timeout.

### Requirement: Steering target hold while driving
The system SHALL remember the latest steering target from manual steering, heading hold, U-turn, or post-stop recenter, keep it across Ready release, and clear it when session calibration resets. Steering counts as reached within `±1°`. In Driving, when stalled off target by over `1°`, it SHALL re-send the target at most once per `150 ms`. It SHALL NOT interrupt wheels moving toward target, correct while heading hold is engaged, or correct outside Driving or in safety states.

#### Scenario: Parked steering miss re-sends target when driving starts
- **WHEN** the vehicle is in Ready, the user commands steering to `-7°`, the wheels settle at `-9°` (2° off), the motor releases to passive braking, and the user then starts driving.
- **THEN** the system sends the `-7°` steering target again without overshoot-and-return as steering updates arrive in Driving.

#### Scenario: Parked steering stall re-sends target when driving starts
- **WHEN** the vehicle is in Ready, the user commands steering to `+27°`, tire scrub holds the wheels at `8°`, the motor releases to passive braking, and the user then starts driving.
- **THEN** the system sends the `+27°` steering target again while driving so the wheels move toward the target as the car rolls.

#### Scenario: Steering within one degree does not re-send target
- **WHEN** the vehicle is in Driving with a remembered target of `-7°` and the measured steering angle is `-6°`, `-7°`, or `-8°`.
- **THEN** the system treats the target as reached and sends no correction command.

#### Scenario: Drift while driving triggers a steering re-send
- **WHEN** the vehicle is in Driving with a remembered target of `+27°` and a bump pushes the measured steering angle to `+24°` (`3°` off).
- **THEN** the system sends the `+27°` target again to hold the steering position.

#### Scenario: Driving corrections are rate-limited to once every 150 ms
- **WHEN** the vehicle is in Driving and steering stays more than `1°` off target across rapid steering updates.
- **THEN** the system sends at most one correction command every `150 ms`.

#### Scenario: Actively moving steering is not interrupted mid-travel
- **WHEN** the vehicle is in Driving and steering moves steadily closer to its remembered target in steps of at least `2°`.
- **THEN** the system does not re-send the target while motion continues toward it, and re-sends only if steering stalls off target for `150 ms` or drifts away.

#### Scenario: Heading hold supplies the remembered target while driving
- **WHEN** heading hold is engaged while driving and commands a steering correction angle.
- **THEN** heading hold owns steering using its latest correction as the remembered target, and the hold correction loop does not send competing re-sends while heading hold stays engaged.

#### Scenario: Non-driving and safety states send no steering corrections
- **WHEN** the vehicle is in Ready, Calibrating, Emergency Stop, Disconnected, low-battery cutoff, or disconnecting, even if the measured steering angle is more than `1°` from the remembered target.
- **THEN** the system sends no steering correction command.

#### Scenario: Clearing session steering calibration forgets the steering target
- **WHEN** session steering calibration resets or clears.
- **THEN** the system clears the remembered steering target and sends no correction until a new target is commanded after calibration.

### Requirement: Driving speed control
In Ready or Driving, setting a target speed SHALL cancel any active braking ramp. It SHALL scale speed with motor direction, enter Driving for non-zero speeds, and stop to Ready for zero speed.

#### Scenario: Non-zero speed enters Driving with motor direction applied
- **WHEN** the user commands maximum forward speed on a `42124` vehicle.
- **THEN** the drive motor runs at full speed in the forward orientation and state enters Driving.

#### Scenario: Setting speed to zero supersedes brake ramp and enters Ready
- **WHEN** the user commands zero speed while driving or actively braking.
- **THEN** any active braking ramp cancels, the drive motor stops, and state becomes Ready.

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
When effective hub battery percentage drops below `10%` while connected, the system SHALL trigger an emergency stop immediately and latch low-battery protection. It SHALL reject driving, steering, calibration, and resume until effective battery recovers to `10%` or higher or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a connected hub reports raw battery at `9%` (below the `10%` cutoff) before any idle voltage sample, or idle voltage maps below `10%` on the active chemistry curve.
- **THEN** emergency stop triggers immediately, and later driving, steering, calibration, and resume attempts reject.

#### Scenario: Transient motor load voltage sag does not falsely trip low-battery cutoff
- **WHEN** the vehicle drives or calibrates after establishing healthy idle voltage and live voltage dips below `10%` under motor load.
- **THEN** the battery estimate ignores the under-load voltage sample, low-battery protection stays unlatched, and no false emergency stop occurs.

#### Scenario: Switching battery chemistry re-evaluates cutoff immediately
- **WHEN** connected in Ready with idle pack voltage `6.80 V` (`~18%` on `alkaline`, `~4%` on `nimh`) and the user switches chemistry from `alkaline` to `nimh`.
- **THEN** effective battery percentage updates immediately to the `nimh` value (below `10%`), low-battery protection latches, and emergency stop triggers.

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

### Requirement: Progressive braking modes
Braking SHALL support two modes: a full stop and a step. A step SHALL lower the target speed by `20%` of max speed in the same direction of travel. Both modes SHALL taper speed with a hard-initial ease-out curve over `800 ms`. Braking SHALL skip duplicate steps, hold stopped wheels (`< 0.05 m/s`), clamp safely while accelerating, and report interruptions.

#### Scenario: Full brake engages standstill hold near zero
- **WHEN** the user triggers a full brake while driving at `1.0 m/s`.
- **THEN** speed drops most sharply on the first steps, tapers smoothly to zero over `800 ms`, engages motor hold below `0.05 m/s`, returns to Ready, and completes normally.

#### Scenario: Brake step slows smoothly without locking wheels
- **WHEN** max speed is `1.0 m/s` and the user triggers a brake step while cruising forward at `1.0 m/s`.
- **THEN** speed slows with larger initial steps tapering toward `0.8 m/s` over `800 ms`, stays in Driving without locking wheels, and completes normally.

#### Scenario: Brake step in reverse keeps the direction of travel
- **WHEN** max speed is `1.0 m/s` and the user triggers a brake step while cruising in reverse at `-0.6 m/s`.
- **THEN** speed tapers toward `-0.4 m/s` over `800 ms` without changing direction, stays in Driving, and completes normally.

#### Scenario: Brake step below standstill threshold becomes a full stop
- **WHEN** max speed is `1.0 m/s` and the user triggers a brake step while cruising at `0.22 m/s`, so the step result (`0.02 m/s`) is below `0.05 m/s`.
- **THEN** braking goes to a full stop over `800 ms` with electrical brake hold and enters Ready instead of leaving the motor turning slowly.

#### Scenario: Brake step while accelerating clamps safely without accelerating
- **WHEN** max speed is `1.0 m/s`, target speed is `1.0 m/s`, actual speed accelerates through `0.2 m/s`, and the user triggers a brake step.
- **THEN** the brake succeeds, clamps target speed down to `0.2 m/s` without speeding up, and completes normally.

#### Scenario: Brake while stationary holds the wheels
- **WHEN** the vehicle is below `0.05 m/s` and the user triggers a full brake or a brake step.
- **THEN** the drive motor engages electrical brake hold, the vehicle stays in or enters Ready, and the brake completes normally.

#### Scenario: Progressive brake avoids duplicate consecutive speed updates
- **WHEN** consecutive braking ticks map to the same discrete motor speed step.
- **THEN** the driver omits the redundant motor command while braking progress keeps advancing.

#### Scenario: Superseded brake ramp reports incomplete
- **WHEN** a new brake, drive speed command, or emergency stop interrupts an active brake step before it reaches its target speed.
- **THEN** the interrupted brake reports incomplete instead of completed.

### Requirement: Chemistry-aware voltage-based battery estimation
The system SHALL provide 6-cell AA discharge curves (`0%` to `100%`) for `alkaline` and `nimh` chemistries. It SHALL estimate battery percentage from smoothed idle voltage while ignoring load sag, falling back to raw hub battery before voltage arrives. It SHALL also show live voltage and raw hub battery separately.

#### Scenario: Alkaline and NiMH curves produce chemistry-accurate percentages
- **WHEN** the system calculates battery percentage across representative 6-cell AA pack voltages.
- **THEN** `alkaline` maps `9.00 V -> 100%`, `7.63 V -> 50%`, `6.31 V -> 10%`, and `5.40 V -> 0%`. `nimh` maps `8.64 V -> 100%`, `7.63 V -> 50%`, `7.15 V -> 10%`, and `6.00 V -> 0%`, clamping outside `0%..100%`.

#### Scenario: System exposes curved percentage, live voltage, and raw hub reading independently
- **WHEN** a connected hub using `alkaline` reports `100%` raw hub battery and an idle pack voltage of `7.63 V`.
- **THEN** raw hub battery reports `100%`, live pack voltage reports `7.63 V` within measurement precision, and curved battery reports `50%`.

#### Scenario: Motor-load voltage samples update live voltage without corrupting resting battery percentage
- **WHEN** the vehicle starts driving after an idle voltage of `7.80 V` and live pack voltage drops to `6.20 V` under motor load.
- **THEN** live voltage shows `6.20 V` while effective battery percentage keeps the resting-voltage curve estimate until a new idle reading arrives in Ready or Emergency Stop.

#### Scenario: System falls back to raw hub reading before first voltage reading arrives
- **WHEN** a hub connects reporting `85%` raw battery before any pack voltage reading arrives.
- **THEN** effective battery percentage and raw hub percentage both report `85%`, while live pack voltage reports unavailable.
