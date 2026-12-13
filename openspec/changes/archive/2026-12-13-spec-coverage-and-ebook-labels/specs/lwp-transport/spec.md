# Spec Delta

## MODIFIED Requirements

### Requirement: Link-loss disconnect and hub motor cutoff
If any command times out or an emergency stop command fails to send, the system SHALL cancel queued commands and disconnect Bluetooth immediately; non-timeout failures on ordinary commands SHALL reject only that command while keeping Bluetooth connected. Compatible LEGO hubs automatically stop all motors when Bluetooth disconnects—immediately if the disconnect reaches the hub, or after the hub's non-configurable link-loss timeout if the wireless link drops unexpectedly.

#### Scenario: Command exceeding the 500 ms send timeout disconnects immediately
- **WHEN** any outbound command (ordinary or emergency stop) fails to finish sending within its `500 ms` send timeout while connected
- **THEN** active and waiting commands are cancelled without retry, Bluetooth disconnects immediately so the hub's built-in link-loss safety stops the motors, and no further commands are sent on the closed link

#### Scenario: Unresponsive ordinary command during motion disconnects immediately
- **WHEN** an ordinary command is sent while Driving or Calibrating with less than `500 ms` left before the `1000 ms` telemetry watchdog expires without motor feedback, and the send does not finish before that remaining time runs out
- **THEN** the command times out at the watchdog deadline, active and waiting commands fail without retry, Bluetooth disconnects immediately so the hub's built-in link-loss safety stops the motors, the vehicle enters Disconnected, and no further commands are sent on the closed link

#### Scenario: Failed emergency stop command disconnects immediately
- **WHEN** an emergency stop command fails to send while connected
- **THEN** waiting commands are cancelled and the Bluetooth connection closes immediately so hub link-loss safety stops the motors

#### Scenario: Non-timeout failure on an ordinary command keeps Bluetooth connected
- **WHEN** an ordinary command fails to send with a non-timeout error while connected
- **THEN** only that command rejects while Bluetooth remains open and subsequent queued commands can still send
