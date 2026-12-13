# drive-stall-detection Specification

## Purpose

Detects when the vehicle's drive motor is blocked (e.g. by an obstacle) while a non-zero speed is commanded, stops the drive to protect the motor and gearing, and reports the blocked condition to the UI.

## Requirements

### Requirement: Drive stall detection
While the driver is in `DRIVING` with a non-zero commanded speed, the system SHALL flag a drive stall if the absolute measured drive speed stays below `DRIVE_STALL_SPEED_MPS` for at least `DRIVE_STALL_WINDOW_MS` of fresh drive telemetry. Detection SHALL be suppressed for `DRIVE_STALL_GRACE_MS` after each command that starts motion from standstill or reverses direction.

#### Scenario: Blocked vehicle is detected
- **WHEN** the driver is `DRIVING` at a commanded `+60%` speed and drive telemetry reports near-zero speed for longer than `DRIVE_STALL_WINDOW_MS` (after the grace period)
- **THEN** a drive stall is flagged

#### Scenario: Normal acceleration from standstill is not flagged
- **WHEN** a non-zero speed is commanded from standstill and the measured speed is still near zero during the first `DRIVE_STALL_GRACE_MS`
- **THEN** no drive stall is flagged

#### Scenario: Zero commanded speed never flags a stall
- **WHEN** the commanded speed is `0`, the driver is `READY`, or a brake ramp has reached its hold
- **THEN** no drive stall is flagged regardless of measured speed

### Requirement: Fresh drive telemetry for stall detection
Only elapsed time between consecutive fresh, below-threshold drive telemetry frames after the grace period SHALL count toward the stall window. A gap at least as long as the drive telemetry idle timeout SHALL reset the window, even if the next frame also reports below-threshold speed. Heartbeat ticks and idle-zero values SHALL NOT advance the window or trigger detection without a new drive frame.

#### Scenario: Missing drive telemetry does not flag a stall
- **WHEN** near-zero drive telemetry stops before the stall window completes and no drive frame arrives for at least the telemetry idle timeout while the driver remains in `DRIVING` with a non-zero commanded speed
- **THEN** no drive stall is flagged during the gap, and a full new window of fresh below-threshold drive telemetry is required after frames resume

### Requirement: Protective stop on drive stall
When a drive stall is flagged, the system SHALL stop the drive (commanded speed `0` with electrical brake hold), cancel any active brake ramp, and transition to `READY` without entering `EMERGENCY_STOP` or disconnecting. Steering is left as it was.

#### Scenario: Stall stops the drive motor
- **WHEN** a drive stall is flagged while `DRIVING`
- **THEN** a drive brake-hold command is sent, the commanded speed becomes `0`, and the driver state becomes `READY`

### Requirement: Blocked condition reporting
`VehicleSession` SHALL expose whether the last drive stall is still active (`session.drive.isBlocked()`), notify subscribers when it changes, and record a debug log entry when a stall is detected. The flag SHALL clear on the next accepted `setSpeed` or `brake` command, on emergency stop, or on disconnect.

#### Scenario: UI sees and clears the blocked flag
- **WHEN** a drive stall is detected and the user then issues a new `setSpeed` command
- **THEN** `session.drive.isBlocked()` is `true` after detection (with a debug log entry recorded) and `false` after the new command is accepted

#### Scenario: Bench shows a Blocked banner
- **WHEN** `session.drive.isBlocked()` is `true`
- **THEN** `BenchApp` shows a "Blocked: drive stalled" banner until the flag clears
