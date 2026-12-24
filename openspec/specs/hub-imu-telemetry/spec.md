# hub-imu-telemetry Specification

## Purpose

Tracks continuous vehicle heading in degrees from the hub orientation sensor and shows heading cleanly across sessions and user interfaces.

## Requirements

### Requirement: Live heading readout
The session and bench workspace SHALL show the live continuous vehicle heading in degrees while orientation updates are active, and SHALL show `--` when idle, unsubscribed, or unavailable.

#### Scenario: Bench workspace displays live heading when orientation data arrives
- **WHEN** orientation updates arrive while subscribed during driving or 1-meter distance calibration.
- **THEN** the workspace shows the unwrapped heading in degrees. Before active updates arrive, after unsubscribing on Ready/Emergency Stop/Disconnected, or when unavailable, the workspace shows `--`.

### Requirement: On-demand continuous vehicle heading tracking
The system SHALL discover hub orientation ports passively without idle streaming, subscribe on demand during driving or 1-meter distance calibration (including pre-drive straight-tracking trim), poll quiet intervals while active, and unwrap yaw across `±180°` into continuous clockwise degrees, clearing heading state when returning to Ready, Emergency Stop, or Disconnected.

#### Scenario: Yaw wraparound unwraps continuously across full turns
- **WHEN** consecutive orientation updates report raw yaw moving clockwise from `+175°` to `-175°` across the `±180°` boundary while subscribed.
- **THEN** the continuous heading advances smoothly by `+10°`, from `175°` to `185°`, instead of jumping `-350°`.

#### Scenario: Connect deduplicates orientation subscriptions during handshake
- **WHEN** the hub announces its built-in orientation sensor during connection setup and later begins an active driving or 1-meter distance calibration run.
- **THEN** handshake records the port without idle subscription and each active run sends at most one request for temporary orientation updates per transition.

#### Scenario: Connect succeeds even if hub provides no heading data
- **WHEN** a hub completes connection without sending orientation updates.
- **THEN** the vehicle enters Ready normally and reports heading as unavailable (`--`).

#### Scenario: Connect keeps hub orientation unsubscribed while idle
- **WHEN** the vehicle completes connection setup and remains idle in Ready or runs steering calibration.
- **THEN** the system sends no orientation subscription or polling requests, and live heading stays unavailable (`--`).

#### Scenario: Active driving and distance calibration subscribe on demand and unsubscribe on exit
- **WHEN** driving starts or 1-meter distance calibration begins, and later finishes, stops, or hits emergency stop or disconnect.
- **THEN** the system enables temporary orientation updates across the active run and disables them with cleared heading state once returning to Ready, Emergency Stop (after stop writes), or Disconnected.

#### Scenario: Quiet-interval polling keeps heading fresh while driving straight
- **WHEN** driving straight or running 1-meter distance calibration produces no orientation notification for `120 ms` because heading and tilt stay steady.
- **THEN** the system polls current orientation once per poll interval until updates resume so heading hold and straight-tracking trim do not stall with false stale-sensor exits.

### Requirement: On-demand hub accelerometer tracking during driving
The system SHALL discover the hub accelerometer passively during connection without idle streaming. It SHALL subscribe to temporary accelerometer updates on demand while Driving outside an autonomous U-turn, refresh quiet intervals while active, and disable updates while clearing accelerometer state on Ready, Calibrating, Emergency Stop, or Disconnected.

#### Scenario: Connect keeps hub accelerometer unsubscribed while idle or calibrating
- **WHEN** the hub announces its built-in accelerometer during connection and the vehicle remains in Ready or runs calibration.
- **THEN** the system records the accelerometer port without sending subscription or polling requests, and accelerometer state stays cleared.

#### Scenario: Driving subscribes to accelerometer updates on demand and unsubscribes on exit
- **WHEN** manual Driving starts outside an autonomous U-turn and later returns to Ready, enters Emergency Stop, or disconnects.
- **THEN** the system enables temporary accelerometer updates once for the active Driving session and disables them with cleared accelerometer state on exit.

#### Scenario: Quiet-interval polling refreshes accelerometer readings during steady driving
- **WHEN** steady Driving produces no accelerometer notification across the quiet interval.
- **THEN** the system polls the current accelerometer value once per poll interval until updates resume or Driving ends.

#### Scenario: Driving proceeds normally when hub provides no accelerometer data
- **WHEN** a hub completes connection and drives without announcing or sending accelerometer updates.
- **THEN** the vehicle drives normally with accelerometer state unavailable.
