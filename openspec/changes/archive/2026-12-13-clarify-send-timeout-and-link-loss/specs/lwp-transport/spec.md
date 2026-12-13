# Spec Delta

## REMOVED Requirements

### Requirement: Command send timeout and link-loss disconnect
**Reason**: Split this combined requirement into two focused requirements so both timeout timing and the LEGO hub's built-in link-loss motor cutoff can be explained clearly in plain language within strict OpenSpec length limits.
**Migration**: Replaced by `Command send timeout` and `Link-loss disconnect and hub motor cutoff` below.

## ADDED Requirements

### Requirement: Command send timeout
Each outbound command SHALL have up to `500 ms` to finish sending. While Driving or Calibrating, if less than `500 ms` remains before the `1000 ms` telemetry watchdog expires without motor feedback, an ordinary command SHALL time out when that remaining time runs out; emergency stop commands on an open link SHALL still keep the full `500 ms`.

#### Scenario: Ordinary commands without an active telemetry watchdog use the full send timeout
- **WHEN** an ordinary command is sent during connection setup or while idle in Ready, when the telemetry watchdog is inactive
- **THEN** it has the full `500 ms` to finish sending without being shortened by the watchdog

#### Scenario: Ordinary commands during motion with 500 ms or more watchdog time left stay capped at 500 ms
- **WHEN** an ordinary command is sent while Driving or Calibrating and `500 ms` or more remains before the `1000 ms` telemetry watchdog expires
- **THEN** it has at most `500 ms` to finish sending rather than waiting for the full remaining watchdog time

#### Scenario: Ordinary commands during motion shorten when under 500 ms remains on the telemetry watchdog
- **WHEN** an ordinary command is sent while Driving or Calibrating and less than `500 ms` remains before the `1000 ms` telemetry watchdog expires without motor feedback
- **THEN** its send timeout shortens to that remaining time so it times out at the watchdog deadline instead of waiting `500 ms`

#### Scenario: Emergency stop commands retain the full send timeout on an open link
- **WHEN** the `1000 ms` telemetry watchdog expires without motor feedback and triggers an emergency stop while the Bluetooth link is still open
- **THEN** each emergency stop command still gets the full `500 ms` to finish sending instead of being cut down to zero remaining watchdog time

### Requirement: Link-loss disconnect and hub motor cutoff
If any command times out—or if an emergency stop command fails to send—the system SHALL cancel queued commands and disconnect Bluetooth immediately. Compatible LEGO hubs have a built-in safety feature that automatically stops all motors when the Bluetooth connection is lost—immediately if the disconnect reaches the hub, or after the Bluetooth link-loss timeout expires (a duration set by the device and hub, not configurable by the app) if the wireless link drops unexpectedly.

#### Scenario: Unresponsive ordinary command during motion disconnects immediately
- **WHEN** an ordinary command is sent while Driving or Calibrating with less than `500 ms` left before the `1000 ms` telemetry watchdog expires without motor feedback, and the send does not finish before that remaining time runs out
- **THEN** the command times out at the watchdog deadline, active and waiting commands fail without retry, Bluetooth disconnects immediately so the hub's built-in link-loss safety stops the motors, the vehicle enters Disconnected, and no further commands are sent on the closed link

#### Scenario: Failed emergency stop command disconnects immediately
- **WHEN** an emergency stop command fails to send while connected
- **THEN** waiting commands are cancelled and the Bluetooth connection closes immediately so hub link-loss safety stops the motors
