# drive-stall-detection Specification

## Purpose

Detects when the vehicle's drive motor is blocked while moving, stops the drive motor cleanly to protect gears, and reports the blocked condition to user interfaces.

## Requirements

### Requirement: Drive stall detection
While the vehicle is actively driving at a non-zero target speed, the system SHALL detect a drive stall if measured speed remains near zero throughout the stall window of fresh drive feedback, while suppressing detection during a brief grace period after starting from standstill or reversing direction.

#### Scenario: Blocked vehicle is detected
- **WHEN** the vehicle is driving at a non-zero forward speed and fresh drive feedback reports near-zero speed past the startup grace period for the full stall window
- **THEN** a drive stall is flagged

#### Scenario: Normal acceleration from standstill is not flagged
- **WHEN** a non-zero speed is commanded from standstill and measured speed remains near zero during the initial startup grace period
- **THEN** no drive stall is flagged

#### Scenario: Zero commanded speed never flags a stall
- **WHEN** the target speed is zero, the vehicle is ready at standstill, or progressive braking has reached its stop hold
- **THEN** no drive stall is flagged regardless of measured speed

### Requirement: Fresh drive telemetry for stall detection
Only elapsed time between consecutive fresh, near-zero drive feedback updates after the grace period SHALL count toward the stall window. A telemetry gap reaching the idle timeout SHALL reset the window, and periodic heartbeat ticks without fresh drive updates SHALL NOT trigger a stall.

#### Scenario: Missing drive telemetry does not flag a stall
- **WHEN** near-zero drive feedback stops before the stall window finishes and no new drive update arrives for the idle timeout while still driving
- **THEN** no drive stall is flagged during the gap, and a full new window of fresh near-zero feedback is required once updates resume

### Requirement: Protective stop on drive stall
When a drive stall is detected, the system SHALL cancel any active braking ramp, actively brake and hold the drive motor at zero speed, and return the vehicle to Ready without entering Emergency Stop or disconnecting, while leaving steering unchanged.

#### Scenario: Stall stops the drive motor
- **WHEN** a drive stall is detected while driving
- **THEN** the drive motor actively brakes to a stop, target speed becomes zero, and the vehicle transitions to Ready

### Requirement: Blocked condition reporting
The session SHALL track whether a drive stall block is currently active, notify user interfaces whenever that state changes, record an event in the diagnostic log, and clear the blocked state on the next accepted drive or brake command, emergency stop, or disconnect.

#### Scenario: UI sees and clears the blocked flag
- **WHEN** a drive stall is detected and the user then sends a new drive speed command
- **THEN** the blocked indicator is active after detection (with a diagnostic entry recorded) and clears once the new command is accepted

#### Scenario: Bench shows a Blocked banner
- **WHEN** the drive-blocked condition is active
- **THEN** the bench workspace displays a `Blocked: drive stalled` alert until the condition clears
