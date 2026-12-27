# Spec Delta

## MODIFIED Requirements

### Requirement: Blocked condition reporting
The session SHALL track active drive stall blocks together with the stalled travel direction (`forward`, `reverse`, or none when unblocked) and notify user interfaces on changes. The session SHALL log an entry on detection and SHALL clear both the blocked state and stalled direction on the next drive command, brake command, autonomous maneuver start, emergency stop, or disconnect.

#### Scenario: UI sees and clears the blocked flag
- **WHEN** the system detects a drive stall and the user then sends a new drive speed command.
- **THEN** the blocked indicator activates with a diagnostic log entry after detection. Once the system accepts the new command, the indicator and stalled direction clear.

#### Scenario: Forward stall reports forward blocked direction
- **WHEN** the vehicle drives forward and the system detects a drive stall.
- **THEN** the session reports the blocked condition as active with a `forward` stalled direction until cleared.

#### Scenario: Reverse stall reports reverse blocked direction
- **WHEN** the vehicle drives in reverse and the system detects a drive stall.
- **THEN** the session reports the blocked condition as active with a `reverse` stalled direction until cleared.

#### Scenario: Brake command, autonomous maneuver, emergency stop, or disconnect clears blocked state and direction
- **WHEN** a drive stall block is active and a brake command, autonomous maneuver start, emergency stop, or disconnect occurs.
- **THEN** both the blocked condition and the stalled direction clear.

#### Scenario: Bench shows a Blocked banner
- **WHEN** the drive-blocked condition is active.
- **THEN** the bench workspace shows a `Blocked: drive stalled` alert until the condition clears.
