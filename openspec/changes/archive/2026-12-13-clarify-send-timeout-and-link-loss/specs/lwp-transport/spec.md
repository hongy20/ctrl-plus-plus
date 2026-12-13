# Spec Delta

## MODIFIED Requirements

### Requirement: Command send timeout and link-loss disconnect
Each outbound command SHALL have up to `500 ms` to send; while Driving or Calibrating, ordinary commands shorten if under `500 ms` remains on the `1000 ms` telemetry watchdog, while emergency stop commands on an open link keep `500 ms`. On timeout or failed emergency stop, the system SHALL cancel queued commands and disconnect immediately. LEGO hubs have built-in safety that stops all motors on Bluetooth loss—immediately on disconnect, or after the unconfigurable link-loss timeout.

#### Scenario: Ordinary commands without an active telemetry watchdog use the full send timeout
- **WHEN** an ordinary command is sent during connection setup or while idle in Ready, when the telemetry watchdog is inactive
- **THEN** it has the full `500 ms` to finish sending without being shortened by the watchdog

#### Scenario: Unresponsive ordinary command during motion disconnects immediately
- **WHEN** an ordinary command is sent while Driving or Calibrating with less than `500 ms` left before the `1000 ms` telemetry watchdog expires without motor feedback, and the send does not finish before that remaining time runs out
- **THEN** the command times out at the watchdog deadline, active and waiting commands fail without retry, Bluetooth disconnects immediately so the hub's built-in link-loss safety stops the motors, the vehicle enters Disconnected, and no further commands are sent on the closed link

#### Scenario: Emergency stop commands retain the full send timeout on an open link
- **WHEN** the `1000 ms` telemetry watchdog expires without motor feedback and triggers an emergency stop while the Bluetooth link is still open
- **THEN** each emergency stop command still gets the full `500 ms` to finish sending instead of being cut down to zero remaining watchdog time

#### Scenario: Failed emergency stop command disconnects immediately
- **WHEN** an emergency stop command fails to send while connected
- **THEN** waiting commands are cancelled and the Bluetooth connection closes immediately so hub link-loss safety stops the motors
