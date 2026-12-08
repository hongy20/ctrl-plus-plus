import { DEFAULT_LEGO_SET_ID } from './constants.ts';
import type { VehicleProfile } from './contracts.ts';

const BUGGY_42124: VehicleProfile = Object.freeze({
  legoSetId: '42124',
  displayName: 'Off-Road Buggy',
  hubType: 'TechnicHub 88012',
  drivePort: 0x00,
  drivePolarity: -1,
  steerPort: 0x01,
  steerPolarity: 1,
  imuYawAxis: 0,
  imuYawPolarity: -1,
  stockTireDiameterMm: 71.6,
  driveGearRatio: 28 / 12,
  motorMaxRpm: 250,
  defaultSteeringClampRatio: 0.75,
  defaultBrakeIntensity: 0.6,
});

/** Immutable catalog of official LEGO Technic / Powered Up vehicle profiles. */
export const OFFICIAL_VEHICLE_CATALOG: readonly VehicleProfile[] = Object.freeze([BUGGY_42124]);

/** Return all official vehicle profiles as an immutable read-only list. */
export function listVehicleProfiles(): readonly VehicleProfile[] {
  return OFFICIAL_VEHICLE_CATALOG;
}

/** Look up an official vehicle profile by LEGO set ID, falling back to 42124. */
export function getVehicleProfile(legoSetId?: string): VehicleProfile {
  if (!legoSetId) {
    return BUGGY_42124;
  }
  return (
    OFFICIAL_VEHICLE_CATALOG.find((profile) => profile.legoSetId === legoSetId) ??
    OFFICIAL_VEHICLE_CATALOG.find((profile) => profile.legoSetId === DEFAULT_LEGO_SET_ID) ??
    BUGGY_42124
  );
}
