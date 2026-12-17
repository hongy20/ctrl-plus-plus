# lwp-transport Specification

## Purpose

Manages reliable Bluetooth communication with LEGO hubs, including pairing, ordered delivery, priority emergency stop, send timeouts, and session-only safety.

## Requirements

### Requirement: Bluetooth hub pairing and setup
The system SHALL discover compatible LEGO Bluetooth hubs through the browser picker, connect, and subscribe to live notifications. It SHALL expose hub identity and status, clean up and stay disconnected on setup failure, and report missing browser Bluetooth clearly.

#### Scenario: Successful Bluetooth connection enables live updates
- **WHEN** the user starts a connection in a supported browser and selects a compatible LEGO Hub.
- **THEN** the connection completes and live hub notifications start. The hub's identity and connected status become available.

#### Scenario: Connection setup failure closes link and stays disconnected
- **WHEN** establishing the link or starting notifications fails after a hub selection.
- **THEN** the system cleans up listeners and closes any open link. Status stays disconnected, and the connection attempt reports failure.

#### Scenario: Missing browser Bluetooth throws descriptive error
- **WHEN** the user tries to connect in a browser without Web Bluetooth support.
- **THEN** the connection attempt fails with a clear unsupported-browser error.

### Requirement: Ordered hub command delivery
The system SHALL send outbound hub commands one at a time in first-in, first-out order so concurrent actions never overlap. The system SHALL reject commands issued while disconnected.

#### Scenario: Concurrent commands execute in arrival order
- **WHEN** the caller sends three ordinary hub commands before the first finishes sending.
- **THEN** the second and third commands wait in line and send one at a time in arrival order. Each waits until the prior transmission finishes or fails.

#### Scenario: Commands issued while disconnected are rejected
- **WHEN** the caller sends a command while no hub is connected.
- **THEN** the command fails immediately without queueing.

### Requirement: Priority delivery for emergency stop commands
Emergency stop commands (braking the drive motor and cutting steering power) SHALL move to the front of the command queue. They SHALL cancel any waiting ordinary drive and steering commands and SHALL send next as soon as the single active transmission finishes.

#### Scenario: Emergency stop supersedes queued motor commands
- **WHEN** the system triggers emergency stop commands while another command actively sends and ordinary drive or steering commands wait in line.
- **THEN** the system cancels the waiting ordinary motor commands before they reach the hub. The emergency stop commands send next ahead of queued traffic once the active write finishes.

#### Scenario: Emergency stop jumps ahead of queued non-motor commands without cancelling them
- **WHEN** the system triggers emergency stop commands while another command actively sends and a non-motor ordinary command, such as an LED color change, waits in line.
- **THEN** the emergency stop commands send first once the active write finishes. The waiting non-motor command stays queued to send afterward instead of canceling.

### Requirement: Command send timeout
During Driving or Calibrating, the driver turns on a `1000 ms` telemetry watchdog. Fresh active-motor feedback resets it, silence triggers emergency stop, and Ready, Emergency Stop, or Disconnected turn it off. Each outbound command SHALL have up to `500 ms` to finish sending. When under `500 ms` remains on the watchdog, an ordinary command SHALL expire at that remaining time. Emergency stop commands on an open link SHALL still keep `500 ms`.

#### Scenario: Ordinary commands without an active telemetry watchdog use the full send timeout
- **WHEN** the system sends an ordinary command during connection setup or while idle in Ready, when the telemetry watchdog is inactive.
- **THEN** the command keeps the full `500 ms` send timeout without shortening from the watchdog.

#### Scenario: Ordinary commands during motion with 500 ms or more watchdog time left stay capped at 500 ms
- **WHEN** the system sends an ordinary command while Driving or Calibrating and `500 ms` or more remains on the `1000 ms` telemetry watchdog.
- **THEN** the command keeps a maximum `500 ms` timeout instead of waiting for the remaining watchdog time.

#### Scenario: Ordinary commands during motion shorten when under 500 ms remains on the telemetry watchdog
- **WHEN** the system sends an ordinary command while Driving or Calibrating and less than `500 ms` remains on the `1000 ms` telemetry watchdog without motor feedback.
- **THEN** its send timeout shortens to that remaining time. The command times out at the watchdog deadline instead of waiting `500 ms`.

#### Scenario: Emergency stop commands during motion retain the full 500 ms send timeout when under 500 ms remains on the telemetry watchdog
- **WHEN** emergency stop triggers while Driving or Calibrating with less than `500 ms` left on the `1000 ms` telemetry watchdog and the Bluetooth link stays open.
- **THEN** each emergency stop command keeps the full `500 ms` send timeout instead of shortening to the remaining watchdog time.

#### Scenario: Emergency stop commands retain the full send timeout on an open link
- **WHEN** the `1000 ms` telemetry watchdog expires without motor feedback and triggers an emergency stop while the Bluetooth link stays open.
- **THEN** each emergency stop command keeps the full `500 ms` send timeout instead of dropping to zero remaining watchdog time.

### Requirement: Link-loss disconnect and hub motor cutoff
If any command times out or an emergency stop command fails, the system SHALL cancel queued commands and disconnect Bluetooth immediately. Non-timeout errors on ordinary commands SHALL reject only that command while keeping Bluetooth connected. Compatible LEGO hubs stop all motors automatically when Bluetooth disconnects.

#### Scenario: Command exceeding the 500 ms send timeout disconnects immediately
- **WHEN** any ordinary or emergency stop command fails to finish within its `500 ms` timeout while connected.
- **THEN** the system cancels active and waiting commands without retry and disconnects Bluetooth immediately so hub link-loss safety stops the motors. No further commands send on the closed link.

#### Scenario: Unresponsive ordinary command during motion disconnects immediately
- **WHEN** an ordinary command sends in Driving or Calibrating with under `500 ms` left on the `1000 ms` watchdog, and fails to finish in time.
- **THEN** the command times out at the deadline, active and waiting commands fail without retry, and Bluetooth disconnects immediately so hub link-loss safety stops the motors. The vehicle enters Disconnected, and no further commands send.

#### Scenario: Failed emergency stop command disconnects immediately
- **WHEN** an emergency stop command fails to send while connected.
- **THEN** the system cancels waiting commands and closes the Bluetooth connection immediately so hub link-loss safety stops the motors.

#### Scenario: Non-timeout failure on an ordinary command keeps Bluetooth connected
- **WHEN** an ordinary command fails with a non-timeout error while connected.
- **THEN** only that command rejects. Bluetooth stays open, and subsequent queued commands can still send.

### Requirement: Session-only hub commands
The system SHALL send only session-only hub commands that reset automatically when the hub powers off. The system MUST refuse any operation that persists hub settings or resets hub memory or firmware.

#### Scenario: Session-only hub commands are permitted
- **WHEN** an operation requests temporary session-only hub commands, such as reading properties, subscribing to live updates, setting LED color, or commanding motors.
- **THEN** the system permits the commands for transmission because their effects reset when the hub powers off.

#### Scenario: Persistent hub modification is refused
- **WHEN** an operation requests writing persistent hub properties or resetting hub storage.
- **THEN** the system rejects the request before sending anything to the hub.
