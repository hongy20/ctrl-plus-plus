import { describe, it, expect } from 'vitest';
import {
  BRAKE_FULL_STOP_DURATION_MS,
  BRAKE_TAP_STEP_RATIO,
  DISTANCE_CAL_DRIVE_SPEED,
  DISTANCE_CAL_IMU_WAIT_MS,
  DISTANCE_CAL_RULER_HALF_SPAN_METERS,
  DISTANCE_CAL_RULER_STEP_METERS,
  DISTANCE_CAL_TARGET_METERS,
  DISTANCE_CAL_TIMEOUT_MS,
  DISTANCE_CAL_TRIM_DEADBAND_DEG,
  DISTANCE_CAL_TRIM_EARLY_YAW_DEG,
  DISTANCE_CAL_TRIM_GAIN,
  DISTANCE_CAL_TRIM_MAX_ATTEMPTS,
  DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO,
  DISTANCE_CAL_TRIM_MAX_STALL_RETRIES,
  DISTANCE_CAL_TRIM_MAX_STEP_DEG,
  DISTANCE_CAL_TRIM_METERS,
  DISTANCE_CAL_TRIM_MIN_METERS,
  DISTANCE_CAL_TRIM_SHRINK_RATIO,
  DISTANCE_CAL_TRIM_SPEED,
  DISTANCE_CAL_TRIM_TIMEOUT_MS,
  DRIVE_IMPACT_CONFIRM_MS,
  DRIVE_IMPACT_LOSS_RATIO,
  DRIVE_IMPACT_MIN_LOSS_MPS,
  DRIVE_IMPACT_RECOVERY_RATIO,
  DRIVE_IMPACT_UNRECOVERED_MIN_MPS,
  DRIVE_IMPACT_WINDOW_MS,
  DRIVE_LAUNCH_DV_RATIO,
  DRIVE_LAUNCH_MIN_DV_MPS,
  DRIVE_LAUNCH_SLIP_MAX_MS,
  DRIVE_LAUNCH_SLIP_SPEED_MPS,
  DRIVE_LAUNCH_SLIP_WINDOW_MS,
  DRIVE_SLIP_MIN_SPEED_MPS,
  DRIVE_STALL_ACTIVE_SPEED_MPS,
  DRIVE_TURN_MIN_EXPECTED_YAW_DEG,
  DRIVE_TURN_PROGRESS_RATIO,
  DRIVE_TURN_RESET_EXPECTED_YAW_DEG,
  DRIVE_TURN_SLIP_MIN_STEER_NORM,
  DRIVE_TURN_SLIP_WINDOW_MS,
  DRIVE_TURN_YAW_GAIN_DEG_PER_M,
  HEADING_HOLD_DEADBAND_DEG,
  HEADING_HOLD_DERIVATIVE_TAU_SEC,
  HEADING_HOLD_IMU_STALE_MS,
  HEADING_HOLD_KD,
  HEADING_HOLD_KI,
  HEADING_HOLD_KP,
  HEADING_HOLD_LAG_GUARD_DEG,
  HEADING_HOLD_MAX_CORRECTION_NORM,
  HEADING_HOLD_MAX_HZ,
  HEADING_HOLD_MIN_SPEED_MPS,
  HEADING_HOLD_MIN_STEP_DEG,
  HEADING_HOLD_PREEMPT_BACKOFF_DEG,
  HEADING_HOLD_SETTLE_MS,
  HEADING_HOLD_SETTLED_RATE_DEG_S,
  HEADING_HOLD_STEER_DEADBAND,
  HUB_IMU_ACCEL_DELTA_RAW,
  HUB_IMU_ACCEL_IO_TYPE_ID,
  HUB_IMU_ACCEL_LSB_PER_G,
  HUB_IMU_ACCEL_PORT,
  HUB_IMU_DELTA_DEG,
  HUB_IMU_ORIENTATION_IO_TYPE_ID,
  HUB_IMU_ORIENTATION_PORT,
  STANDARD_GRAVITY_MPS2,
  STEER_CAL_MAX_POWER,
  STEER_CAL_MAX_ROLL_METERS,
  STEER_CAL_RETURN_TIMEOUT_MS,
  STEER_CAL_ROLL_SPEED,
  STEER_CAL_SETTLE_MS,
  STEER_MAX_POWER,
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
      imuForwardAxis: 0,
      imuForwardPolarity: 1,
      imuPitchAxis: 1,
      imuPitchPolarity: 1,
      stockTireDiameterMm: 75.1,
      driveGearRatio: 28 / 36,
      motorMaxRpm: 250,
    });
    expect(IMU_AXES).toContain(buggy.imuYawAxis);
    expect(MOTOR_POLARITIES).toContain(buggy.imuYawPolarity);
    expect(IMU_AXES).toContain(buggy.imuForwardAxis);
    expect(MOTOR_POLARITIES).toContain(buggy.imuForwardPolarity);
    expect(IMU_AXES).toContain(buggy.imuPitchAxis);
    expect(MOTOR_POLARITIES).toContain(buggy.imuPitchPolarity);
  });

  it('exports canonical driver brake default, IMU, rolling homing, heading-hold, and distance calibration constants', () => {
    expect(BRAKE_FULL_STOP_DURATION_MS).toBe(800);
    expect(BRAKE_TAP_STEP_RATIO).toBe(0.2);
    expect(STEER_STALL_SETTLE_MS).toBe(250);
    expect(STEER_STALL_MOTION_MIN_DEG).toBe(2);
    expect(STEER_STALL_MAX_WAIT_MS).toBe(1500);
    expect(STEER_RELEASE_POWER).toBe(127);
    expect(HUB_IMU_ORIENTATION_PORT).toBe(0x63);
    expect(HUB_IMU_ORIENTATION_IO_TYPE_ID).toBe(0x003b);
    expect(HUB_IMU_DELTA_DEG).toBe(1);
    expect(HUB_IMU_ACCEL_PORT).toBe(0x61);
    expect(HUB_IMU_ACCEL_IO_TYPE_ID).toBe(0x0039);
    expect(HUB_IMU_ACCEL_DELTA_RAW).toBe(40);
    expect(HUB_IMU_ACCEL_LSB_PER_G).toBe(4096);
    expect(STANDARD_GRAVITY_MPS2).toBe(9.80665);
    expect(DRIVE_STALL_ACTIVE_SPEED_MPS).toBe(0.08);
    expect(DRIVE_SLIP_MIN_SPEED_MPS).toBe(0.15);
    expect(DRIVE_TURN_SLIP_MIN_STEER_NORM).toBe(0.22);
    expect(DRIVE_TURN_SLIP_WINDOW_MS).toBe(700);
    expect(DRIVE_TURN_YAW_GAIN_DEG_PER_M).toBe(80);
    expect(DRIVE_TURN_MIN_EXPECTED_YAW_DEG).toBe(6);
    expect(DRIVE_TURN_RESET_EXPECTED_YAW_DEG).toBe(4);
    expect(DRIVE_TURN_PROGRESS_RATIO).toBe(0.25);
    expect(DRIVE_LAUNCH_SLIP_SPEED_MPS).toBe(0.2);
    expect(DRIVE_LAUNCH_SLIP_WINDOW_MS).toBe(750);
    expect(DRIVE_LAUNCH_SLIP_MAX_MS).toBe(1500);
    expect(DRIVE_LAUNCH_MIN_DV_MPS).toBe(0.06);
    expect(DRIVE_LAUNCH_DV_RATIO).toBe(0.25);
    expect(DRIVE_IMPACT_WINDOW_MS).toBe(350);
    expect(DRIVE_IMPACT_CONFIRM_MS).toBe(450);
    expect(DRIVE_IMPACT_MIN_LOSS_MPS).toBe(0.14);
    expect(DRIVE_IMPACT_LOSS_RATIO).toBe(0.45);
    expect(DRIVE_IMPACT_UNRECOVERED_MIN_MPS).toBe(0.12);
    expect(DRIVE_IMPACT_RECOVERY_RATIO).toBe(0.5);
    expect(STEER_CAL_MAX_POWER).toBe(40);
    expect(STEER_MAX_POWER).toBe(100);
    expect(STEER_CAL_ROLL_SPEED).toBe(25);
    expect(STEER_CAL_MAX_ROLL_METERS).toBe(0.6);
    expect(STEER_CAL_RETURN_TIMEOUT_MS).toBe(6000);
    expect(STEER_CAL_SETTLE_MS).toBe(250);
    expect(HEADING_HOLD_STEER_DEADBAND).toBe(0.05);
    expect(HEADING_HOLD_KP).toBe(0.03);
    expect(HEADING_HOLD_KI).toBe(0.008);
    expect(HEADING_HOLD_KD).toBe(0.015);
    expect(HEADING_HOLD_DERIVATIVE_TAU_SEC).toBe(0.25);
    expect(HEADING_HOLD_SETTLED_RATE_DEG_S).toBe(3.0);
    expect(HEADING_HOLD_MAX_CORRECTION_NORM).toBe(0.5);
    expect(HEADING_HOLD_DEADBAND_DEG).toBe(1.0);
    expect(HEADING_HOLD_MIN_SPEED_MPS).toBe(0.05);
    expect(HEADING_HOLD_SETTLE_MS).toBe(300);
    expect(HEADING_HOLD_IMU_STALE_MS).toBe(300);
    expect(HEADING_HOLD_MIN_STEP_DEG).toBe(2);
    expect(HEADING_HOLD_MAX_HZ).toBe(10);
    expect(HEADING_HOLD_LAG_GUARD_DEG).toBe(4);
    expect(HEADING_HOLD_PREEMPT_BACKOFF_DEG).toBe(6);
    expect(HEADING_HOLD_DISENGAGE_REASONS).toContain('diverging');
    expect(DISTANCE_CAL_TARGET_METERS).toBe(1.0);
    expect(DISTANCE_CAL_DRIVE_SPEED).toBe(40);
    expect(DISTANCE_CAL_TIMEOUT_MS).toBe(10000);
    expect(DISTANCE_CAL_RULER_HALF_SPAN_METERS).toBe(0.2);
    expect(DISTANCE_CAL_RULER_STEP_METERS).toBe(0.01);
    expect(DISTANCE_CAL_IMU_WAIT_MS).toBe(500);
    expect(DISTANCE_CAL_TRIM_METERS).toBe(0.4);
    expect(DISTANCE_CAL_TRIM_MIN_METERS).toBe(0.2);
    expect(DISTANCE_CAL_TRIM_SPEED).toBe(35);
    expect(DISTANCE_CAL_TRIM_TIMEOUT_MS).toBe(6000);
    expect(DISTANCE_CAL_TRIM_MAX_ATTEMPTS).toBe(5);
    expect(DISTANCE_CAL_TRIM_DEADBAND_DEG).toBe(2.0);
    expect(DISTANCE_CAL_TRIM_EARLY_YAW_DEG).toBe(15.0);
    expect(DISTANCE_CAL_TRIM_GAIN).toBe(0.35);
    expect(DISTANCE_CAL_TRIM_MAX_STEP_DEG).toBe(8);
    expect(DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO).toBe(0.5);
    expect(DISTANCE_CAL_TRIM_SHRINK_RATIO).toBe(0.75);
    expect(DISTANCE_CAL_TRIM_MAX_STALL_RETRIES).toBe(2);
  });

  it('falls back to 42124 when legoSetId is omitted or unknown', () => {
    const expected = getVehicleProfile('42124');
    expect(getVehicleProfile()).toBe(expected);
    expect(getVehicleProfile(undefined)).toBe(expected);
    expect(getVehicleProfile('')).toBe(expected);
    expect(getVehicleProfile('99999')).toBe(expected);
  });
});
