# lwp-transport Specification

## Purpose

Manages reliable Bluetooth communication with LEGO hubs, including device pairing, ordered command delivery, emergency stop cutting ahead of queued commands, automatic disconnect when hub commands stop responding, and session-only safety.

## Requirements

### Requirement: Bluetooth hub pairing and setup
The system SHALL discover compatible LEGO Bluetooth hubs through the browser's device picker, connect and subscribe to live hub notifications, expose the hub's identity and connection state, clean up and stay disconnected if any setup step fails midway, and report a clear error when browser Bluetooth is unavailable.

#### Scenario: Successful Bluetooth connection enables live updates
- **WHEN** the user initiates connection in a supported browser and selects a compatible LEGO Hub
- **THEN** the connection completes, live hub notifications start, and the hub's identity and connected status become available

#### Scenario: Connection setup failure closes link and stays disconnected
- **WHEN** establishing the link or starting notifications fails after a hub is selected
- **THEN** listeners are cleaned up, any open connection closes, status remains disconnected, and the connection attempt reports failure

#### Scenario: Missing browser Bluetooth throws descriptive error
- **WHEN** connection is attempted in a browser without Web Bluetooth support
- **THEN** the connection attempt fails with a clear unsupported-browser error

### Requirement: Ordered hub command delivery
The system SHALL transmit outbound hub commands one at a time in first-in, first-out order so concurrent actions never overlap, and SHALL reject commands issued while disconnected.

#### Scenario: Concurrent commands execute in arrival order
- **WHEN** three ordinary hub commands are issued before the first finishes sending
- **THEN** the second and third commands wait in line and send one at a time in arrival order, each waiting until the prior transmission completes or fails

#### Scenario: Commands issued while disconnected are rejected
- **WHEN** a command is sent while no hub is connected
- **THEN** the command fails immediately without queueing

### Requirement: Priority delivery for emergency stop commands
Emergency stop commands (braking the drive motor and cutting steering power) SHALL jump to the front of the command queue, cancel any waiting ordinary drive and steering commands, and send next as soon as the single active transmission finishes.

#### Scenario: Emergency stop supersedes queued motor commands
- **WHEN** emergency stop commands are issued while another command is actively sending and ordinary drive or steering commands are waiting in line
- **THEN** the waiting ordinary motor commands are cancelled without reaching the hub, and the emergency stop commands cut ahead of any other queued traffic to send next as soon as the active transmission finishes

#### Scenario: Emergency stop jumps ahead of queued non-motor commands without cancelling them
- **WHEN** emergency stop commands are issued while another command is actively sending and a non-motor ordinary command (such as an LED color change) is waiting in line
- **THEN** the emergency stop commands send first as soon as the active transmission finishes, and the waiting non-motor command remains queued to send afterward rather than being cancelled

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

#### Scenario: Emergency stop commands during motion retain the full 500 ms send timeout when under 500 ms remains on the telemetry watchdog
- **WHEN** an emergency stop is triggered while Driving or Calibrating with less than `500 ms` remaining before the `1000 ms` telemetry watchdog expires and the Bluetooth link is still open
- **THEN** each emergency stop command still gets the full `500 ms` to finish sending rather than being shortened to the remaining watchdog time

#### Scenario: Emergency stop commands retain the full send timeout on an open link
- **WHEN** the `1000 ms` telemetry watchdog expires without motor feedback and triggers an emergency stop while the Bluetooth link is still open
- **THEN** each emergency stop command still gets the full `500 ms` to finish sending instead of being cut down to zero remaining watchdog time

### Requirement: Link-loss disconnect and hub motor cutoff
If any command times out—or if an emergency stop command fails to send—the system SHALL cancel queued commands and disconnect Bluetooth immediately. Compatible LEGO hubs have a built-in safety feature that automatically stops all motors when the Bluetooth connection is lost—immediately if the disconnect reaches the hub, or after the Bluetooth link-loss timeout expires (a duration set by the device and hub, not configurable by the app) if the wireless link drops unexpectedly.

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

### Requirement: Session-only hub commands
The system SHALL send only session-only hub commands that reset automatically when the hub powers off, and MUST refuse any operation that persists hub settings or resets hub memory or firmware.

#### Scenario: Session-only hub commands are permitted
- **WHEN** an operation requests temporary session-only hub commands (such as reading hub properties, subscribing to live updates, setting the hub LED color, or commanding motors)
- **THEN** the system permits the commands for transmission because their effects reset automatically when the hub powers off

#### Scenario: Persistent hub modification is refused
- **WHEN** an operation requests writing persistent hub properties or resetting hub storage
- **THEN** the system rejects the request before sending anything to the hub
