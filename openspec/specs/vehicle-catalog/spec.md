# vehicle-catalog Specification

## Purpose

Provides an immutable, read-only catalog of official LEGO Technic and Powered Up vehicle hardware profiles with port assignments, motor polarities, wheel dimensions, RPM ratings, and default driving tuning.

## Requirements

### Requirement: Static official vehicle catalog lookup
The system SHALL expose read-only lookup functions `listVehicleProfiles()` and `getVehicleProfile(legoSetId?)` returning vehicle entries containing `legoSetId`, `displayName`, `hubType`, `drivePort`, `drivePolarity` (`1` or `-1`), `steerPort`, `steerPolarity` (`1` or `-1`), `stockTireDiameterMm`, `driveGearRatio`, `motorMaxRpm`, `defaultSteeringClampRatio`, and `defaultBrakeIntensity`.

#### Scenario: Catalog returns immutable official entries
- **WHEN** `listVehicleProfiles()` is called
- **THEN** it returns a non-empty read-only array of official LEGO vehicle profiles with every required hardware and tuning field populated

### Requirement: Baseline 42124 Off-Road Buggy profile
The catalog SHALL include set `"42124"` (`"Off-Road Buggy"`) configured for `TechnicHub 88012` with `drivePort: 0x00`, `drivePolarity: -1`, `steerPort: 0x01`, `steerPolarity: 1`, `imuYawAxis: 0`, `imuYawPolarity: -1`, `stockTireDiameterMm: 75.1`, `driveGearRatio: 28 / 36`, `motorMaxRpm: 250`, `defaultSteeringClampRatio: 0.75`, and `defaultBrakeIntensity: 0.6`.

#### Scenario: Explicit lookup for 42124 returns exact hardware baseline
- **WHEN** `getVehicleProfile("42124")` is called
- **THEN** it returns the `"42124"` Off-Road Buggy profile with Port A CCW drive (`0x00`, `-1`), Port B steer (`0x01`, `1`), `imuYawAxis: 0`, `imuYawPolarity: -1`, `75.1` mm tire diameter (`69909`), `28 / 36` drive gear ratio (`32498` -> `65413`), `250` max RPM, `0.75` steering clamp, and `0.6` brake intensity

### Requirement: Default vehicle profile fallback
When `getVehicleProfile()` is called with no `legoSetId` or an unknown `legoSetId`, the system SHALL return the `"42124"` Off-Road Buggy profile.

#### Scenario: Unknown or omitted legoSetId falls back to 42124
- **WHEN** `getVehicleProfile()` or `getVehicleProfile("99999")` is called
- **THEN** the system returns the `"42124"` Off-Road Buggy profile
