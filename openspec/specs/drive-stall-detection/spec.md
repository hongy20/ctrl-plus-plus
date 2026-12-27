# drive-stall-detection Specification

## Purpose

Detects when a vehicle drive motor stalls while moving, stops the motor to protect gears, and reports the blocked condition to user interfaces.

## Requirements

### Requirement: Drive stall detection
While the vehicle drives at non-zero speed, the system SHALL detect a drive stall if measured wheel speed stays near zero across the stall window. The system SHALL pause detection during a short grace period after starting from standstill or reversing direction, and SHALL end that grace period early once wheels reach active travel speed in the target direction.

#### Scenario: Blocked vehicle is detected
- **WHEN** the vehicle drives at a non-zero forward speed and fresh drive feedback reports near-zero speed past the startup grace period for the full stall window.
- **THEN** the system flags a drive stall.

#### Scenario: Normal acceleration from standstill is not flagged
- **WHEN** the user commands a non-zero speed from standstill and measured speed stays near zero during the startup grace period.
- **THEN** the system does not flag a drive stall.

#### Scenario: Crash right after reaching active speed is detected before full grace expires
- **WHEN** the vehicle starts from standstill or reverses direction, measured wheel speed reaches active travel speed in the target direction, and fresh drive feedback then reports near-zero speed for the full stall window.
- **THEN** the system ends the grace period early and flags a drive stall without waiting for the full startup grace duration.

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

### Requirement: Kinematic wheel-slip stall detection
While the vehicle drives with spinning wheels outside an autonomous U-turn, the system SHALL detect a drive stall when hub motion sensors show the chassis is blocked. It SHALL flag a stall on sustained lack of expected heading rotation while steered, on pinned launches without chassis acceleration, and on sharp collision deceleration without speed recovery. Brief bumps that recover motion SHALL NOT flag a stall.

#### Scenario: Turning into an obstacle with spinning wheels flags a stall
- **WHEN** the vehicle drives forward or in reverse with steering turned past the minimum turn angle, wheels spin at active speed, and continuous heading fails to rotate in the expected turn direction across the turning-slip window.
- **THEN** the system flags a drive stall.

#### Scenario: Angled wall blockage under heading hold flags a stall
- **WHEN** the vehicle drives forward or in reverse with straight steering intention against an angled wall, heading deflects so heading hold steers the front wheels toward the reference heading, and wheels keep spinning while the wall stops expected heading rotation across the turning-slip window.
- **THEN** the system flags a drive stall.

#### Scenario: Pinned launch straight against a wall flags a stall
- **WHEN** the vehicle starts forward or in reverse from standstill against a wall and wheels spin up to active speed while tilt-compensated longitudinal chassis acceleration stays near zero across the launch-slip window without chassis turning.
- **THEN** the system flags a drive stall.

#### Scenario: Straight-on wall collision with continued wheel spin flags a stall
- **WHEN** the vehicle cruises forward or in reverse into a wall and experiences sharp opposing longitudinal deceleration that does not recover while wheels keep spinning across the post-impact confirmation window.
- **THEN** the system flags a drive stall.

#### Scenario: Driving over a door frame does not flag a stall
- **WHEN** the vehicle crosses a low floor threshold and experiences either a brief deceleration followed by climb-over re-acceleration or a momentary turn slip shorter than the turning-slip window.
- **THEN** the system does not flag a drive stall.

#### Scenario: Missing or stale hub motion updates fall back to wheel-speed stall detection
- **WHEN** orientation or accelerometer updates are unavailable or stale while Driving.
- **THEN** wheel-slip checks do not flag a false drive stall and near-zero wheel-speed stall detection remains active.

#### Scenario: Autonomous U-turn suppresses session drive stall detection
- **WHEN** the vehicle runs an autonomous U-turn and hits a wall while maneuvering.
- **THEN** the maneuver uses its own leg-stall handling without flagging a session drive stall.
