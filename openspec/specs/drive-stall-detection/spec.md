# drive-stall-detection Specification

## Purpose

Detects when a vehicle drive motor stalls while moving, stops the motor to protect gears, and reports the blocked condition to user interfaces.

## Requirements

### Requirement: Drive stall detection
While the vehicle drives at non-zero speed, the system SHALL detect a stall if measured speed stays near zero across the stall window. The system SHALL suppress detection during a brief grace period after starting from standstill or reversing direction.

#### Scenario: Blocked vehicle is detected
- **WHEN** the vehicle drives at a non-zero forward speed and fresh drive feedback reports near-zero speed past the startup grace period for the full stall window.
- **THEN** the system flags a drive stall.

#### Scenario: Normal acceleration from standstill is not flagged
- **WHEN** the user commands a non-zero speed from standstill and measured speed stays near zero during the startup grace period.
- **THEN** the system does not flag a drive stall.

#### Scenario: Zero commanded speed never flags a stall
- **WHEN** the target speed is zero, the vehicle is in Ready at standstill, or progressive braking holds the vehicle stopped.
- **THEN** the system does not flag a drive stall regardless of measured speed.

### Requirement: Fresh drive telemetry for stall detection
Only elapsed time between consecutive fresh, near-zero drive feedback updates after the grace period SHALL count toward the stall window. A telemetry gap reaching the idle timeout SHALL reset the window. Periodic heartbeat ticks without fresh drive updates SHALL NOT cause a stall.

#### Scenario: Missing drive telemetry does not flag a stall
- **WHEN** near-zero drive feedback stops before the stall window ends and no new update arrives for the idle timeout while driving.
- **THEN** the system flags no drive stall during the gap. Once updates resume, a full new window of fresh near-zero feedback is necessary.

### Requirement: Protective stop on drive stall
When the system detects a drive stall, it SHALL cancel any active braking ramp. It SHALL brake and hold the drive motor at zero speed, return the vehicle to Ready without Emergency Stop or disconnect, and keep steering unchanged.

#### Scenario: Stall stops the drive motor
- **WHEN** the system detects a drive stall while driving.
- **THEN** the drive motor actively brakes to a stop. Target speed becomes zero, and the vehicle enters Ready.

### Requirement: Blocked condition reporting
The session SHALL track active drive stall blocks and notify user interfaces on changes. The session SHALL log an entry and clear the blocked state on the next drive or brake command, emergency stop, or disconnect.

#### Scenario: UI sees and clears the blocked flag
- **WHEN** the system detects a drive stall and the user then sends a new drive speed command.
- **THEN** the blocked indicator activates with a diagnostic log entry after detection. Once the system accepts the new command, the indicator clears.

#### Scenario: Bench shows a Blocked banner
- **WHEN** the drive-blocked condition is active.
- **THEN** the bench workspace shows a `Blocked: drive stalled` alert until the condition clears.
