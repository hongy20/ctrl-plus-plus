# Spec Delta

## REMOVED Requirements

### Requirement: Connection safety monitor during motion
**Reason**: Replace "Connection safety monitor" and "motion monitor" phrasing with "telemetry watchdog" and define the `1000 ms` telemetry watchdog timeout explicitly.
**Migration**: Replaced by `Telemetry watchdog during motion` below.

### Requirement: Immediate emergency stop
**Reason**: Replace `motion monitor` and `drive brake and steering release` wording (including scenario titles) with `telemetry watchdog`, `emergency stop commands`, and plain-verb stop phrasing.
**Migration**: Replaced by `Emergency stop behavior` below.

### Requirement: Safe hub disconnection
**Reason**: Replace `brake and release steering` wording (including scenario title) with plain-verb phrasing (*brake the drive motor and cut steering power*).
**Migration**: Replaced by `Voluntary and unexpected disconnection` below.

## ADDED Requirements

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
