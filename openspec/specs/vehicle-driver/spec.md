# vehicle-driver Specification

## Purpose

Defines vehicle operating states, hub session initialization, calibrated steering and driving control, smooth progressive braking, telemetry watchdog protection, emergency stop, low-battery protection, and safe disconnection.

## Requirements

### Requirement: Vehicle operating states and allowed actions
The system SHALL enforce distinct vehicle operating states (Disconnected, Connecting, Ready, Calibrating, Driving, and Emergency Stop) and permit only safe actions for each state as the single gating authority across control and UI layers.

#### Scenario: Operating states permit and reject actions consistently
- **WHEN** actions are requested across vehicle operating states
- **THEN** Calibrating blocks driving, steering, and braking; Driving blocks calibration; Disconnected allows only connecting and safe local emergency stop; and Emergency Stop allows only resuming (when safe) or disconnecting

### Requirement: Connecting and initializing a hub session
Upon connecting to a hub, the system SHALL query hub identity and status, load the hub's profile, apply its LED color, configure smooth drive ramping, subscribe to live telemetry, require fresh session steering calibration, wait for a healthy battery reading (`>= 10%`) before entering Ready, and disconnect cleanly on setup errors.

#### Scenario: Successful connection initializes profile and telemetry subscriptions
- **WHEN** connection completes with a hub and a fresh battery reading of `10%` or higher arrives
- **THEN** the vehicle enters Ready with the active hub profile loaded, the hub LED set, and live telemetry subscriptions active

#### Scenario: Reconnect waits for fresh battery reading before Ready
- **WHEN** a hub with prior low-battery history disconnects and reconnects before a new battery reading arrives
- **THEN** any stale low-battery latch resets, and the vehicle waits for a fresh battery reading for the new session before becoming Ready or accepting drive commands

#### Scenario: Failed handshake disconnects cleanly
- **WHEN** an error occurs during initialization after Bluetooth pairing succeeds
- **THEN** the connection closes cleanly and the vehicle returns to Disconnected

### Requirement: Full-range calibrated steering control
In Ready or Driving, steering SHALL reject unless calibrated in the current session; otherwise it SHALL map normalized left-to-right input across `100%` of the calibrated physical stop span and steer in the right physical direction regardless of motor wiring orientation.

#### Scenario: Uncalibrated steering rejects manual steering
- **WHEN** steering is commanded before any steering calibration exists
- **THEN** the command rejects and no steering motion is sent

#### Scenario: Reconnected hub rejects steering until calibrated in current session
- **WHEN** a hub completes steering calibration, disconnects, and reconnects, and steering is commanded before calibrating in the new session
- **THEN** the command rejects without moving steering until fresh session steering calibration completes

#### Scenario: Calibrated steering uses 100% of the calibrated physical stop span
- **WHEN** steering stops are `[-100, +100]` centered at `0` and full right (`+1.0`) or full left (`-1.0`) is commanded
- **THEN** steering targets `+100` for full right and `-100` for full left across the full calibrated span

#### Scenario: Reversed motor orientation maps steering direction correctly
- **WHEN** steering wiring is reversed, homing detects stops at `90` (left) and `-110` (right), and full right (`+1.0`) is commanded
- **THEN** ordered bounds `[-110, 90]` centered at `-10` are applied for the current session and steering commands `-110` (physical right)

### Requirement: Driving speed control
In Ready or Driving, setting a target speed SHALL cancel any active braking ramp, convert target speed in meters per second using calibrated speed scaling and motor wiring direction, transition to Driving for non-zero speeds, and stop to Ready for zero speed.

#### Scenario: Non-zero speed enters Driving with motor direction applied
- **WHEN** maximum forward speed is commanded on a `42124` vehicle
- **THEN** the drive motor runs at full speed in the vehicle's forward orientation and state enters Driving

#### Scenario: Setting speed to zero supersedes brake ramp and enters Ready
- **WHEN** zero speed is commanded while driving or actively braking
- **THEN** any active braking ramp cancels, the drive motor stops, and state becomes Ready

### Requirement: Smooth progressive braking
Braking SHALL support full stop and partial slowdown at configurable intensity (defaulting to `60%` when intensity is omitted), ramp smoothly while skipping duplicate steps, hold wheels stopped near standstill (`< 0.05 m/s`), clamp safely while accelerating, reject speeding up or reversing, and report interruption if superseded.

#### Scenario: Full progressive brake engages standstill hold near zero
- **WHEN** a full brake is triggered while driving at `1.0 m/s`
- **THEN** speed ramps down smoothly, engages active motor hold once below `0.05 m/s`, returns to Ready, and completes normally

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** a partial brake to `0.4 m/s` at `60%` intensity is triggered while driving at `1.0 m/s`
- **THEN** speed ramps smoothly down to `0.4 m/s`, stays in Driving without locking the wheels, and completes normally

#### Scenario: Partial brake while accelerating clamps safely without accelerating
- **WHEN** target speed is `1.0 m/s` while actual speed is still accelerating through `0.2 m/s` and a brake to `0.8 m/s` is triggered
- **THEN** the brake succeeds without rejecting, clamps target speed down to `0.2 m/s` without speeding up, and completes normally

#### Scenario: Partial brake target below standstill threshold snaps to full stop
- **WHEN** cruising at `0.065 m/s` and a partial brake targets `0.032 m/s` (below `0.05 m/s`)
- **THEN** braking proceeds cleanly to a full stop with electrical brake hold and enters Ready instead of leaving the motor crawling

#### Scenario: Progressive brake avoids duplicate consecutive speed updates
- **WHEN** consecutive braking ticks map to the same discrete motor speed step
- **THEN** the redundant motor command is omitted while internal braking progress continues advancing

#### Scenario: Brake rejects targets that accelerate or reverse direction
- **WHEN** driving forward at `1.0 m/s` and a brake target of `2.0 m/s` or `-0.5 m/s` is requested
- **THEN** the brake rejects without changing target speed or sending motor commands

#### Scenario: Superseded brake ramp reports incomplete
- **WHEN** an active partial brake is interrupted by a new brake, drive speed command, or emergency stop before reaching its target
- **THEN** the interrupted brake reports incomplete rather than completed

#### Scenario: Braking without explicit intensity uses the 60% default
- **WHEN** braking is triggered while driving without specifying an intensity
- **THEN** progressive braking ramps smoothly using the driver's `60%` default braking intensity

### Requirement: Telemetry watchdog during motion
While Driving or Calibrating, the system SHALL run a `1000 ms` telemetry watchdog (max time allowed without fresh feedback from the active motor), polling active motor feedback as needed and triggering an emergency stop automatically if no feedback arrives for `1000 ms`, regardless of telemetry from unrelated sensors.

#### Scenario: Telemetry silence triggers emergency stop
- **WHEN** the vehicle is driving or calibrating and no feedback arrives from the monitored motor for `1000 ms`
- **THEN** the telemetry watchdog triggers an emergency stop automatically even if another motor still reports updates

#### Scenario: Regular feedback keeps telemetry watchdog armed
- **WHEN** feedback from the monitored motor continues arriving within `1000 ms` during motion
- **THEN** the telemetry watchdog resets and no false emergency stop occurs

### Requirement: Emergency stop behavior
When disconnected, emergency stop SHALL clear local state without hub commands; when connected, it SHALL synchronously latch Emergency Stop, cancel in-flight driving or calibration so stale responses cannot revert state, and send emergency stop commands (brake the drive motor and cut steering power) ahead of ordinary commands.

#### Scenario: Emergency stop while disconnected stays Disconnected without hub writes
- **WHEN** emergency stop is triggered while disconnected
- **THEN** local speed and calibration tracking clear without sending Bluetooth commands and state stays Disconnected

#### Scenario: Emergency stop halts motors immediately
- **WHEN** emergency stop is triggered during driving or calibration
- **THEN** active timers and routines abort, emergency stop commands brake the drive motor and cut steering power, and state enters Emergency Stop

#### Scenario: Emergency stop latches synchronously before writes finish
- **WHEN** emergency stop is triggered while driving and a new speed command arrives before stop commands finish sending
- **THEN** state is already Emergency Stop immediately, the new speed command rejects, and no post-stop drive command can run

#### Scenario: In-flight drive completion cannot overwrite Emergency Stop
- **WHEN** a drive command is in flight when emergency stop triggers and that write settles afterward
- **THEN** the stale completion does not return state to Driving or re-arm the telemetry watchdog, and Emergency Stop persists until resumed

#### Scenario: Telemetry watchdog emergency stop retains full send timeout on an open link
- **WHEN** the telemetry watchdog expires while the Bluetooth link is still open and triggers emergency stop
- **THEN** each emergency stop command receives the full `500 ms` command send timeout (whereas a simultaneously timed-out ordinary command closes Bluetooth immediately via link-loss safety)

### Requirement: Resuming from emergency stop
Resuming from Emergency Stop SHALL transition back to Ready only after emergency-stop writes finish sending, while Bluetooth remains connected, and while battery is at or above the `10%` safety cutoff; otherwise resume SHALL reject.

#### Scenario: Reset rejected while emergency-stop writes are pending
- **WHEN** emergency-stop commands are still sending and resume is requested
- **THEN** resume rejects without entering Ready so new driving commands cannot queue prematurely

#### Scenario: Resume blocked when Bluetooth is disconnected
- **WHEN** resume is requested while disconnected
- **THEN** resume rejects and state stays Disconnected

#### Scenario: Resume blocked while connected below low-battery cutoff
- **WHEN** resume is requested while connected with hub battery below `10%`
- **THEN** resume rejects and state stays Emergency Stop

### Requirement: Low-battery cutoff protection
When reported hub battery drops below `10%` while connected, the system SHALL immediately trigger an emergency stop, latch low-battery protection, and reject driving, steering, calibration, and resume actions until battery recovers to `10%` or higher or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a connected hub reports battery at `9%` (below the `10%` cutoff)
- **THEN** emergency stop fires immediately and subsequent driving, steering, calibration, and resume attempts reject

### Requirement: Voluntary and unexpected disconnection
Voluntary disconnection SHALL lock out new motor commands, brake the drive motor and cut steering power ahead of queued traffic, wait while moving until stopped (or link timeout), and close Bluetooth cleanly; unexpected Bluetooth loss during driving or calibration SHALL clear active routines, flag unexpected loss, and permit immediate reconnection.

#### Scenario: Voluntary disconnect supersedes queued commands to brake drive and cut steering power
- **WHEN** disconnect is triggered while connected with ordinary motor commands queued
- **THEN** active routines abort, queued motor commands cancel, commands to brake the drive motor and cut steering power run before Bluetooth closes, and unexpected-disconnect remains false

#### Scenario: Voluntary disconnect while moving holds brake until stopped
- **WHEN** disconnect is triggered while moving (`>= 0.05 m/s`) and braking succeeds
- **THEN** Bluetooth remains open under the disconnect lock until speed drops below `0.05 m/s` (or timeout/link error), then closes and enters Disconnected

#### Scenario: Disconnect lock rejects concurrent motor commands before link closes
- **WHEN** disconnect starts and a speed or calibration command arrives before Bluetooth finishes closing
- **THEN** the concurrent command rejects immediately without restarting motors or bypassing disconnect

#### Scenario: Unexpected Bluetooth drop while driving allows direct reconnect
- **WHEN** Bluetooth drops unexpectedly while driving
- **THEN** active routines clear, state becomes Disconnected, unexpected disconnect is flagged, and a fresh connection can start immediately
