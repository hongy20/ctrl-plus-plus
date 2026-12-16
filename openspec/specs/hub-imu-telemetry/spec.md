# hub-imu-telemetry Specification

## Purpose

Tracks continuous vehicle heading in degrees from the hub orientation sensor and shows heading cleanly across sessions and user interfaces.

## Requirements

### Requirement: Continuous vehicle heading tracking
On connect, the system SHALL subscribe once to temporary hub orientation updates and unwrap yaw across `±180°` boundaries into a continuous clockwise heading in degrees. The system SHALL reset heading on connect and disconnect, and SHALL connect normally if a hub reports no heading data.

#### Scenario: Yaw wraparound unwraps continuously across full turns
- **WHEN** consecutive orientation updates report raw yaw moving clockwise from `+175°` to `-175°` across the `±180°` boundary.
- **THEN** the continuous heading advances smoothly by `+10°`, from `175°` to `185°`, instead of jumping `-350°`.

#### Scenario: Connect deduplicates orientation subscriptions during handshake
- **WHEN** the hub announces its built-in orientation sensor during connection setup.
- **THEN** the system sends only one request for temporary orientation updates.

#### Scenario: Connect succeeds even if hub provides no heading data
- **WHEN** a hub completes connection without sending orientation updates.
- **THEN** the vehicle enters Ready normally and reports heading as unavailable.

### Requirement: Live heading readout
The session and bench workspace SHALL show the live continuous vehicle heading in degrees whenever available. Both SHALL show `--` when heading telemetry is unavailable.

#### Scenario: Bench workspace displays live heading when orientation data arrives
- **WHEN** orientation updates arrive during a connected session.
- **THEN** the workspace shows the unwrapped heading in degrees. Before updates arrive or when unavailable, the workspace shows `--`.
