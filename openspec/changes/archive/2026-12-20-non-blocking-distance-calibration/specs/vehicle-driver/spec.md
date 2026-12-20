# Spec Delta

## MODIFIED Requirements

### Requirement: Vehicle operating states and allowed actions
The system SHALL enforce six operating states: Disconnected, Connecting, Ready, Calibrating, Driving, and Emergency Stop. It SHALL permit only safe actions for each state as the single gating authority across control and UI layers. Saving distance correction is a browser-only update allowed in Ready, Driving, and Emergency Stop, and blocked in Calibrating, Connecting, and Disconnected.

#### Scenario: Operating states permit and reject actions consistently
- **WHEN** the caller requests actions across vehicle operating states.
- **THEN** Calibrating blocks driving, steering, braking, and saving distance correction, and Driving blocks calibration routines while allowing saving distance correction. Ready and Emergency Stop allow saving distance correction. Disconnected allows only connect and local emergency stop, and Emergency Stop allows only safe resume, saving distance correction, or disconnect.
