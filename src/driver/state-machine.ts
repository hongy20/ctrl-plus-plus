import type { DriverState } from '../core/contracts.ts';

export const DRIVER_ACTIONS = [
  'connect',
  'disconnect',
  'setHubLed',
  'runSteeringCalibration',
  'startSpeedCalibration',
  'saveSpeedCalibration',
  'cancelSpeedCalibration',
  'setSpeed',
  'setSteering',
  'brake',
  'emergencyStop',
  'resetEmergencyStop',
] as const;

export type DriverAction = (typeof DRIVER_ACTIONS)[number];

/** Exhaustive capability matrix keyed by DRIVER_STATES. */
export const ALLOWED_ACTIONS: Record<DriverState, ReadonlySet<DriverAction>> = {
  DISCONNECTED: new Set<DriverAction>(['connect', 'cancelSpeedCalibration', 'emergencyStop']),
  CONNECTING: new Set<DriverAction>(['disconnect', 'emergencyStop']),
  READY: new Set<DriverAction>([
    'disconnect',
    'setHubLed',
    'runSteeringCalibration',
    'startSpeedCalibration',
    'setSpeed',
    'setSteering',
    'brake',
    'emergencyStop',
  ]),
  CALIBRATING: new Set<DriverAction>([
    'disconnect',
    'saveSpeedCalibration',
    'cancelSpeedCalibration',
    'emergencyStop',
  ]),
  DRIVING: new Set<DriverAction>([
    'disconnect',
    'setHubLed',
    'setSpeed',
    'setSteering',
    'brake',
    'emergencyStop',
  ]),
  EMERGENCY_STOP: new Set<DriverAction>([
    'disconnect',
    'cancelSpeedCalibration',
    'emergencyStop',
    'resetEmergencyStop',
  ]),
};

/** Exhaustive allowed state transitions keyed by DRIVER_STATES. */
export const VALID_TRANSITIONS: Record<DriverState, readonly DriverState[]> = {
  DISCONNECTED: ['CONNECTING'],
  CONNECTING: ['READY', 'EMERGENCY_STOP', 'DISCONNECTED'],
  READY: ['CALIBRATING', 'DRIVING', 'EMERGENCY_STOP', 'DISCONNECTED'],
  CALIBRATING: ['READY', 'EMERGENCY_STOP', 'DISCONNECTED'],
  DRIVING: ['READY', 'EMERGENCY_STOP', 'DISCONNECTED'],
  EMERGENCY_STOP: ['READY', 'DISCONNECTED'],
};

/** Return true when action is permitted in the given driver state. */
export function canPerformAction(state: DriverState, action: DriverAction): boolean {
  return ALLOWED_ACTIONS[state].has(action);
}

/** Return true when transitioning directly from one DriverState to another is valid. */
export function canTransition(from: DriverState, to: DriverState): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

/** Throw a descriptive error if action is not allowed in the given driver state. */
export function assertActionAllowed(state: DriverState, action: DriverAction): void {
  if (!canPerformAction(state, action)) {
    throw new Error(`Cannot call ${action} while driver is in ${state} state.`);
  }
}
