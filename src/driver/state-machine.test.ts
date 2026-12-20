import { describe, it, expect } from 'vitest';
import { DRIVER_STATES } from '../core/contracts.ts';
import {
  ALLOWED_ACTIONS,
  DRIVER_ACTIONS,
  VALID_TRANSITIONS,
  assertActionAllowed,
  canPerformAction,
  canTransition,
} from './state-machine.ts';

describe('Driver State Machine (src/driver/state-machine.ts)', () => {
  it('defines exhaustive action and transition entries for every DriverState', () => {
    for (const state of DRIVER_STATES) {
      expect(ALLOWED_ACTIONS[state]).toBeInstanceOf(Set);
      expect(Array.isArray(VALID_TRANSITIONS[state])).toBe(true);
    }
    expect(DRIVER_ACTIONS.length).toBeGreaterThan(0);
    expect((DRIVER_ACTIONS as readonly string[]).includes('cancelSpeedCalibration')).toBe(false);
  });

  it('enforces allowed actions and valid transitions per state', () => {
    expect(canPerformAction('DISCONNECTED', 'connect')).toBe(true);
    expect(canPerformAction('DISCONNECTED', 'setSpeed')).toBe(false);
    expect(canPerformAction('DISCONNECTED', 'saveDistanceCalibration')).toBe(false);
    expect(canPerformAction('CONNECTING', 'saveDistanceCalibration')).toBe(false);
    expect(canPerformAction('READY', 'runSteeringCalibration')).toBe(true);
    expect(canPerformAction('READY', 'startDistanceCalibration')).toBe(true);
    expect(canPerformAction('READY', 'saveDistanceCalibration')).toBe(true);
    expect(canPerformAction('READY', 'setHubLed')).toBe(true);
    expect(canPerformAction('CALIBRATING', 'setSpeed')).toBe(false);
    expect(canPerformAction('CALIBRATING', 'startDistanceCalibration')).toBe(false);
    expect(canPerformAction('CALIBRATING', 'saveDistanceCalibration')).toBe(false);
    expect(canPerformAction('DRIVING', 'runSteeringCalibration')).toBe(false);
    expect(canPerformAction('DRIVING', 'startDistanceCalibration')).toBe(false);
    expect(canPerformAction('DRIVING', 'saveDistanceCalibration')).toBe(true);
    expect(canPerformAction('DRIVING', 'brake')).toBe(true);
    expect(canPerformAction('EMERGENCY_STOP', 'resetEmergencyStop')).toBe(true);
    expect(canPerformAction('EMERGENCY_STOP', 'saveDistanceCalibration')).toBe(true);
    expect(canPerformAction('EMERGENCY_STOP', 'setSpeed')).toBe(false);

    expect(() => assertActionAllowed('CALIBRATING', 'setSpeed')).toThrow(/CALIBRATING/);
    expect(() => assertActionAllowed('READY', 'setSpeed')).not.toThrow();

    expect(canTransition('DISCONNECTED', 'CONNECTING')).toBe(true);
    expect(canTransition('DISCONNECTED', 'DRIVING')).toBe(false);
    expect(canTransition('DRIVING', 'EMERGENCY_STOP')).toBe(true);
    expect(canTransition('EMERGENCY_STOP', 'READY')).toBe(true);
  });
});
