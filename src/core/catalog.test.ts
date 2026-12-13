import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BRAKE_INTENSITY,
  HUB_IMU_DELTA_DEG,
  HUB_IMU_ORIENTATION_IO_TYPE_ID,
  HUB_IMU_ORIENTATION_PORT,
  SPEED_CAL_RULER_HALF_SPAN_METERS,
  SPEED_CAL_RULER_STEP_METERS,
  STEER_ROLL_TRIM_DEADBAND_DEG,
  STEER_ROLL_TRIM_EARLY_YAW_DEG,
  STEER_ROLL_TRIM_GAIN,
  STEER_ROLL_TRIM_MAX_ATTEMPTS,
  STEER_ROLL_TRIM_MAX_OFFSET_RATIO,
  STEER_ROLL_TRIM_MAX_STALL_RETRIES,
  STEER_ROLL_TRIM_MAX_STEP_DEG,
  STEER_ROLL_TRIM_METERS,
  STEER_ROLL_TRIM_MIN_METERS,
  STEER_ROLL_TRIM_SETTLE_MS,
  STEER_ROLL_TRIM_SHRINK_RATIO,
  STEER_ROLL_TRIM_SPEED,
  STEER_ROLL_TRIM_TIMEOUT_MS,
} from './constants.ts';
import { IMU_AXES, MOTOR_POLARITIES } from './contracts.ts';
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

  it('exports canonical driver brake default, IMU, steering roll-trim, and speed ruler constants', () => {
    expect(DEFAULT_BRAKE_INTENSITY).toBe(0.6);
    expect(HUB_IMU_ORIENTATION_PORT).toBe(0x63);
    expect(HUB_IMU_ORIENTATION_IO_TYPE_ID).toBe(0x003b);
    expect(HUB_IMU_DELTA_DEG).toBe(1);
    expect(STEER_ROLL_TRIM_METERS).toBe(0.4);
    expect(STEER_ROLL_TRIM_MIN_METERS).toBe(0.2);
    expect(STEER_ROLL_TRIM_SHRINK_RATIO).toBe(0.75);
    expect(STEER_ROLL_TRIM_MAX_STALL_RETRIES).toBe(2);
    expect(STEER_ROLL_TRIM_EARLY_YAW_DEG).toBe(15);
    expect(STEER_ROLL_TRIM_SPEED).toBe(35);
    expect(STEER_ROLL_TRIM_TIMEOUT_MS).toBe(6000);
    expect(STEER_ROLL_TRIM_SETTLE_MS).toBe(250);
    expect(STEER_ROLL_TRIM_DEADBAND_DEG).toBe(2.0);
    expect(STEER_ROLL_TRIM_GAIN).toBe(0.35);
    expect(STEER_ROLL_TRIM_MAX_STEP_DEG).toBe(8);
    expect(STEER_ROLL_TRIM_MAX_ATTEMPTS).toBe(3);
    expect(STEER_ROLL_TRIM_MAX_OFFSET_RATIO).toBe(0.5);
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
