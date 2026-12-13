# Spec Delta

## MODIFIED Requirements

### Requirement: Priority delivery for emergency stop commands
Emergency stop commands (braking the drive motor and cutting steering power) SHALL jump to the front of the command queue, cancel any waiting ordinary drive and steering commands, and send next as soon as the single active transmission finishes.

#### Scenario: Emergency stop supersedes queued motor commands
- **WHEN** emergency stop commands are issued while another command is actively sending and ordinary drive or steering commands are waiting in line
- **THEN** the waiting ordinary motor commands are cancelled without reaching the hub, and the emergency stop commands cut ahead of any other queued traffic to send next as soon as the active transmission finishes

## REMOVED Requirements

### Requirement: Bluetooth hub connection setup
**Reason**: Rephrase the mid-setup failure scenario title (`Partial connection failure cleans up cleanly` -> `Connection setup failure closes link and stays disconnected`), which OpenSpec strict validation rejects inside a `MODIFIED` block.
**Migration**: Replaced by `Bluetooth hub pairing and setup` below.

### Requirement: Automatic disconnect on unresponsive hub communication
**Reason**: Replace `motion-monitor` and `emergency drive-brake`/`steering-release` scenario headings and explicitly define the `500 ms` command send timeout and `1000 ms` telemetry watchdog timeout.
**Migration**: Replaced by `Command send timeout and link-loss disconnect` below.

## ADDED Requirements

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

### Requirement: Command send timeout and link-loss disconnect
Each outbound command SHALL enforce a `500 ms` command send timeout (max wait for one send). During Driving or Calibrating, ordinary commands cap this at the remaining `1000 ms` telemetry watchdog time (max motor-feedback silence), while emergency stop commands on an open link keep the full `500 ms`. On any send timeout or failed emergency stop command, the system SHALL cancel queued commands and disconnect immediately so hub link-loss safety stops the motors.

#### Scenario: Ordinary commands without an active telemetry watchdog use the full send timeout
- **WHEN** an ordinary command runs during connection setup or while idle in Ready
- **THEN** it receives the full `500 ms` command send timeout rather than timing out prematurely

#### Scenario: Unresponsive ordinary command during motion disconnects immediately
- **WHEN** an ordinary command stays unresponsive past the remaining `1000 ms` telemetry watchdog time while driving or calibrating
- **THEN** the link disconnects immediately, active and waiting commands fail without retry, the vehicle enters Disconnected relying on hub link-loss cutoff, and no commands send on the dead link

#### Scenario: Emergency stop commands retain the full send timeout on an open link
- **WHEN** the telemetry watchdog triggers an emergency stop while the Bluetooth link is still open
- **THEN** each emergency stop command executes with the full `500 ms` command send timeout

#### Scenario: Failed emergency stop command disconnects immediately
- **WHEN** an emergency stop command fails to send while connected
- **THEN** waiting commands are cancelled and the Bluetooth connection closes immediately so hub link-loss safety stops the motors
