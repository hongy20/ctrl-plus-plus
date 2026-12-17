# Spec Delta

## MODIFIED Requirements

### Requirement: Command send timeout
During Driving or Calibrating, the driver turns on a `1000 ms` telemetry watchdog. Fresh active-motor feedback resets it, silence triggers emergency stop, and Ready, Emergency Stop, or Disconnected turn it off. Each outbound command SHALL have up to `500 ms` to finish sending. When under `500 ms` remains on the watchdog, an ordinary command SHALL expire at that remaining time. Emergency stop commands on an open link SHALL still keep `500 ms`.

#### Scenario: Ordinary commands without an active telemetry watchdog use the full send timeout
- **WHEN** the system sends an ordinary command during connection setup or while idle in Ready, when the telemetry watchdog is inactive.
- **THEN** the command keeps the full `500 ms` send timeout without shortening from the watchdog.

#### Scenario: Ordinary commands during motion with 500 ms or more watchdog time left stay capped at 500 ms
- **WHEN** the system sends an ordinary command while Driving or Calibrating and `500 ms` or more remains on the `1000 ms` telemetry watchdog.
- **THEN** the command keeps a maximum `500 ms` timeout instead of waiting for the remaining watchdog time.

#### Scenario: Ordinary commands during motion shorten when under 500 ms remains on the telemetry watchdog
- **WHEN** the system sends an ordinary command while Driving or Calibrating and less than `500 ms` remains on the `1000 ms` telemetry watchdog without motor feedback.
- **THEN** its send timeout shortens to that remaining time. The command times out at the watchdog deadline instead of waiting `500 ms`.

#### Scenario: Emergency stop commands during motion retain the full 500 ms send timeout when under 500 ms remains on the telemetry watchdog
- **WHEN** emergency stop triggers while Driving or Calibrating with less than `500 ms` left on the `1000 ms` telemetry watchdog and the Bluetooth link stays open.
- **THEN** each emergency stop command keeps the full `500 ms` send timeout instead of shortening to the remaining watchdog time.

#### Scenario: Emergency stop commands retain the full send timeout on an open link
- **WHEN** the `1000 ms` telemetry watchdog expires without motor feedback and triggers an emergency stop while the Bluetooth link stays open.
- **THEN** each emergency stop command keeps the full `500 ms` send timeout instead of dropping to zero remaining watchdog time.
