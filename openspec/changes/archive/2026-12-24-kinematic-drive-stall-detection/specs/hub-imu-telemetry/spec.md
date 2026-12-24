# Spec Delta

## ADDED Requirements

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
