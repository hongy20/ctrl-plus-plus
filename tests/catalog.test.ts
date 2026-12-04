import { describe, it, expect } from 'vitest';
import {
  OFFICIAL_VEHICLE_CATALOG,
  getVehicleProfile,
  listVehicleProfiles,
} from '../src/core/catalog.ts';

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

  it('returns exact 42124 Off-Road Buggy hardware and tuning baseline', () => {
    const buggy = getVehicleProfile('42124');
    expect(buggy).toEqual({
      legoSetId: '42124',
      displayName: 'Off-Road Buggy',
      hubType: 'TechnicHub 88012',
      drivePort: 0x00,
      drivePolarity: -1,
      steerPort: 0x01,
      steerPolarity: 1,
      stockTireDiameterMm: 71.6,
      driveGearRatio: 28 / 12,
      motorMaxRpm: 380,
      defaultSteeringClampRatio: 0.9,
      defaultBrakeIntensity: 0.6,
    });
  });

  it('falls back to 42124 when legoSetId is omitted or unknown', () => {
    const expected = getVehicleProfile('42124');
    expect(getVehicleProfile()).toBe(expected);
    expect(getVehicleProfile(undefined)).toBe(expected);
    expect(getVehicleProfile('')).toBe(expected);
    expect(getVehicleProfile('99999')).toBe(expected);
  });
});
