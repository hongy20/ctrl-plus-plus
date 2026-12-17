import { describe, it, expect } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  BRAKE_MIN_DURATION_MS,
  DEFAULT_BRAKE_INTENSITY,
  HEADING_HOLD_DEADBAND_DEG,
  HEADING_HOLD_IMU_STALE_MS,
  HEADING_HOLD_KI,
  HEADING_HOLD_KP,
  HEADING_HOLD_MAX_CORRECTION_NORM,
  HEADING_HOLD_MAX_HZ,
  HEADING_HOLD_MIN_SPEED_MPS,
  HEADING_HOLD_MIN_STEP_DEG,
  HEADING_HOLD_SETTLE_MS,
  HEADING_HOLD_STEER_DEADBAND,
  HUB_IMU_DELTA_DEG,
  HUB_IMU_ORIENTATION_IO_TYPE_ID,
  HUB_IMU_ORIENTATION_PORT,
  SPEED_CAL_RULER_HALF_SPAN_METERS,
  SPEED_CAL_RULER_STEP_METERS,
  STEER_CAL_MAX_ROLL_METERS,
  STEER_CAL_RETURN_TIMEOUT_MS,
  STEER_CAL_ROLL_SPEED,
  STEER_CAL_SETTLE_MS,
  STEER_RELEASE_POWER,
  STEER_STALL_MAX_WAIT_MS,
  STEER_STALL_MOTION_MIN_DEG,
  STEER_STALL_SETTLE_MS,
} from './constants.ts';
import { HEADING_HOLD_DISENGAGE_REASONS, IMU_AXES, MOTOR_POLARITIES } from './contracts.ts';
import {
  OFFICIAL_VEHICLE_CATALOG,
  getVehicleProfile,
  listVehicleProfiles,
} from './catalog.ts';

describe('Vehicle Catalog (src/core/catalog.ts)', () => {
  it('exposes an immutable official vehicle catalog', () => {
    const profiles = listVehicleProfiles();
    expect(profiles.length).toBeGreaterThan(0);
    expect(profiles).toBe(OFFICIAL_VEHICLE_CATALOG);
    expect(Object.isFrozen(profiles)).toBe(true);
    expect(Object.isFrozen(profiles[0])).toBe(true);

    expect(() => {
      (profiles as unknown as unknown[]).push({});
    }).toThrow();

    expect(() => {
      (profiles[0] as { stockTireDiameterMm: number }).stockTireDiameterMm = 99;
    }).toThrow();
  });

  it('returns exact 42124 Off-Road Buggy hardware baseline including IMU config', () => {
    const buggy = getVehicleProfile('42124');
    expect(buggy).toEqual({
      legoSetId: '42124',
      displayName: 'Off-Road Buggy',
      hubType: 'TechnicHub 88012',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      imuYawAxis: 0,
      imuYawPolarity: -1,
      stockTireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      motorMaxRpm: 250,
    });
    expect(IMU_AXES).toContain(buggy.imuYawAxis);
    expect(MOTOR_POLARITIES).toContain(buggy.imuYawPolarity);
  });

  it('exports canonical driver brake default, IMU, rolling homing, heading-hold, and speed ruler constants', () => {
    expect(BRAKE_FULL_STOP_DURATION_MS).toBe(800);
    expect(BRAKE_MIN_DURATION_MS).toBe(100);
    expect(DEFAULT_BRAKE_INTENSITY).toBe(0.6);
    expect(STEER_STALL_SETTLE_MS).toBe(250);
    expect(STEER_STALL_MOTION_MIN_DEG).toBe(2);
    expect(STEER_STALL_MAX_WAIT_MS).toBe(1500);
    expect(STEER_RELEASE_POWER).toBe(127);
    expect(HUB_IMU_ORIENTATION_PORT).toBe(0x63);
    expect(HUB_IMU_ORIENTATION_IO_TYPE_ID).toBe(0x003b);
    expect(HUB_IMU_DELTA_DEG).toBe(1);
    expect(STEER_CAL_ROLL_SPEED).toBe(25);
    expect(STEER_CAL_MAX_ROLL_METERS).toBe(0.6);
    expect(STEER_CAL_RETURN_TIMEOUT_MS).toBe(6000);
    expect(STEER_CAL_SETTLE_MS).toBe(250);
    expect(HEADING_HOLD_STEER_DEADBAND).toBe(0.05);
    expect(HEADING_HOLD_KP).toBe(0.03);
    expect(HEADING_HOLD_KI).toBe(0.02);
    expect(HEADING_HOLD_MAX_CORRECTION_NORM).toBe(0.5);
    expect(HEADING_HOLD_DEADBAND_DEG).toBe(1.0);
    expect(HEADING_HOLD_MIN_SPEED_MPS).toBe(0.05);
    expect(HEADING_HOLD_SETTLE_MS).toBe(300);
    expect(HEADING_HOLD_IMU_STALE_MS).toBe(300);
    expect(HEADING_HOLD_MIN_STEP_DEG).toBe(2);
    expect(HEADING_HOLD_MAX_HZ).toBe(10);
    expect(HEADING_HOLD_DISENGAGE_REASONS).toContain('diverging');
    expect(SPEED_CAL_RULER_HALF_SPAN_METERS).toBe(0.2);
    expect(SPEED_CAL_RULER_STEP_METERS).toBe(0.01);
  });

  it('falls back to 42124 when legoSetId is omitted or unknown', () => {
    const expected = getVehicleProfile('42124');
    expect(getVehicleProfile()).toBe(expected);
    expect(getVehicleProfile(undefined)).toBe(expected);
    expect(getVehicleProfile('')).toBe(expected);
    expect(getVehicleProfile('99999')).toBe(expected);
  });
});
