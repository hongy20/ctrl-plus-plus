# Spec Delta

## MODIFIED Requirements

### Requirement: Declarative driver state machine
`src/driver/state-machine.ts` SHALL define exhaustive `DRIVER_ACTIONS` (`as const`, including `setSteeringCenterTrim`), `ALLOWED_ACTIONS: Record<DriverState, ReadonlySet<DriverAction>>` (permitting `setSteeringCenterTrim` exclusively in `READY`), `VALID_TRANSITIONS: Record<DriverState, readonly DriverState[]>`, `canPerformAction(state, action)`, `canTransition(from, to)`, and `assertActionAllowed(state, action)` as the single source of truth gating driver and session actions.

#### Scenario: State machine permits and rejects actions per DRIVER_STATES
- **WHEN** `canPerformAction(state, action)` is queried across all `DRIVER_STATES`
- **THEN** `CALIBRATING` forbids `setSpeed`/`setSteering`/`brake`, `DRIVING` forbids calibration, `DISCONNECTED` allows only `connect`, `cancelSpeedCalibration`, and `emergencyStop`, `EMERGENCY_STOP` allows `resetEmergencyStop`, `cancelSpeedCalibration`, and `disconnect`, and `setSteeringCenterTrim` is allowed only in `READY`

#### Scenario: Manual steering center trim is permitted only in READY
- **WHEN** `canPerformAction(state, 'setSteeringCenterTrim')` is evaluated for every state in `DRIVER_STATES`
- **THEN** it returns `true` for `'READY'` and `false` for `'DISCONNECTED'`, `'CONNECTING'`, `'CALIBRATING'`, `'DRIVING'`, and `'EMERGENCY_STOP'`
