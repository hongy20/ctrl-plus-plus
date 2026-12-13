# lwp-transport Specification

## Purpose

Manages reliable Bluetooth communication with LEGO hubs, including device pairing, ordered command delivery, emergency stop cutting ahead of queued commands, automatic disconnect when hub commands stop responding, and temporary, session-only safety.

## Requirements

### Requirement: Bluetooth hub connection setup
The system SHALL discover compatible LEGO Bluetooth hubs through the browser's device picker, connect and subscribe to live hub notifications, expose the hub's identity and connection state, clean up and stay disconnected if any setup step fails midway, and report a clear error when browser Bluetooth is unavailable.

#### Scenario: Successful Bluetooth connection enables live updates
- **WHEN** the user initiates connection in a supported browser and selects a compatible LEGO Hub
- **THEN** the connection completes, live hub notifications start, and the hub's identity and connected status become available

#### Scenario: Partial connection failure cleans up cleanly
- **WHEN** establishing the link or starting notifications fails after a hub is selected
- **THEN** listeners are cleaned up, any open connection closes, status remains disconnected, and the connection attempt fails cleanly

#### Scenario: Missing browser Bluetooth throws descriptive error
- **WHEN** connection is attempted in a browser without Web Bluetooth support
- **THEN** the connection attempt fails with a clear unsupported-browser error

### Requirement: Ordered hub command delivery
The system SHALL transmit outbound hub commands one at a time in first-in, first-out order so concurrent actions never overlap, and SHALL reject commands issued while disconnected.

#### Scenario: Concurrent commands execute in arrival order
- **WHEN** two ordinary hub commands are issued before the first finishes sending
- **THEN** the second command waits until the first transmission completes or fails before sending

#### Scenario: Commands issued while disconnected are rejected
- **WHEN** a command is sent while no hub is connected
- **THEN** the command fails immediately without queueing

### Requirement: Priority delivery for emergency stop commands
Emergency stop commands (active drive braking and steering release) SHALL jump to the front of the command queue, cancel any waiting ordinary drive and steering commands, and send next as soon as the single active transmission finishes.

#### Scenario: Emergency stop supersedes queued motor commands
- **WHEN** emergency stop commands are issued while another command is actively sending and ordinary drive or steering commands are waiting in line
- **THEN** the waiting ordinary motor commands are cancelled without reaching the hub, and the emergency stop commands cut ahead of any other queued traffic to send next as soon as the active transmission finishes

### Requirement: Automatic disconnect on unresponsive hub communication
The system SHALL enforce a `500 ms` send deadline on each outbound command—tightened to the remaining motion-monitor window while driving or calibrating—while giving emergency stop commands on a healthy link the full `500 ms`; if any command exceeds its deadline or an emergency stop command fails to send, the system SHALL cancel waiting commands and disconnect immediately so hub link-loss safety stops the motors.

#### Scenario: Ordinary commands without an active motion monitor use the full send timeout
- **WHEN** an ordinary command runs during connection setup or while idle in Ready
- **THEN** it receives the full `500 ms` send deadline rather than timing out prematurely

#### Scenario: Unresponsive ordinary command during motion disconnects immediately
- **WHEN** an ordinary command stays unresponsive past the `1000 ms` motion-monitor deadline while driving or calibrating
- **THEN** the link disconnects immediately, active and waiting commands fail without retry, the vehicle enters Disconnected relying on hub link-loss cutoff, and no commands send on the dead link

#### Scenario: Emergency stop commands retain a full send window on a healthy link
- **WHEN** the motion monitor triggers an emergency stop while the Bluetooth link is still open
- **THEN** the emergency drive-brake and steering-release commands each execute with a full `500 ms` send deadline

#### Scenario: Failed emergency stop command disconnects immediately
- **WHEN** an emergency drive-brake or steering-release command fails to send while connected
- **THEN** waiting commands are cancelled and the Bluetooth connection closes immediately so hub link-loss safety stops the motors

### Requirement: Temporary, session-only hub commands
The system SHALL send only temporary, per-session hub commands that reset automatically when the hub powers off, and MUST refuse any operation that persists hub settings or resets hub memory or firmware.

#### Scenario: Persistent hub modification is refused
- **WHEN** an operation requests writing persistent hub properties or resetting hub storage
- **THEN** the system rejects the request before sending anything to the hub
