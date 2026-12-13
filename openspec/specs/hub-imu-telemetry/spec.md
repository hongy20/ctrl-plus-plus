# hub-imu-telemetry Specification

## Purpose

Tracks live continuous vehicle heading in degrees from the hub's built-in orientation sensor and displays it cleanly across sessions and user interfaces.

## Requirements

### Requirement: Continuous vehicle heading tracking
On connect, the system SHALL subscribe once to temporary hub orientation updates, unwrap yaw across ±180° boundaries into a continuous clockwise heading in degrees, reset heading on connect and disconnect, and connect normally if a hub reports no heading data.

#### Scenario: Yaw wraparound unwraps continuously across full turns
- **WHEN** consecutive orientation updates report raw yaw moving clockwise from `+175°` to `-175°` across the `±180°` boundary
- **THEN** the continuous heading advances smoothly by `+10°` (from `175°` to `185°`) rather than jumping `-350°`

#### Scenario: Connect deduplicates orientation subscriptions during handshake
- **WHEN** the hub announces its built-in orientation sensor during initial connection setup
- **THEN** the system subscribes to temporary orientation updates only once without repeating the request

#### Scenario: Connect succeeds even if hub provides no heading data
- **WHEN** a hub completes connection without sending orientation updates
- **THEN** the vehicle enters Ready normally and heading reports as unavailable

### Requirement: Live heading readout
The session and bench workspace SHALL expose the vehicle's live continuous heading in degrees whenever available, displaying `--` when heading telemetry is unavailable.

#### Scenario: Bench workspace displays live heading when orientation data arrives
- **WHEN** orientation updates arrive during a connected session
- **THEN** the workspace renders the unwrapped heading in degrees (and displays `--` before updates arrive or when unavailable)
