# vehicle-catalog Specification

## Purpose

Provides a read-only catalog of official LEGO vehicle presets with motor layouts, sensor alignment, wheel sizes, gear ratios, and speed ratings.

## Requirements

### Requirement: Built-in LEGO vehicle presets
The system SHALL provide a read-only catalog of official LEGO vehicle presets. Each preset SHALL specify display name, hub type, drive and steering ports and directions, and sensor alignment. It SHALL also specify stock tire diameter, gear ratio, and max motor RPM.

#### Scenario: Catalog provides complete official vehicle presets
- **WHEN** the caller queries the vehicle catalog.
- **THEN** the catalog returns a non-empty read-only list of official LEGO vehicle presets with all stock hardware and mechanical values populated.

### Requirement: Default 42124 Off-Road Buggy preset
The catalog SHALL include the stock LEGO Technic `42124` Off-Road Buggy preset for the 4-port Technic Hub. It SHALL define Port A drive, Port B steering, orientation and longitudinal acceleration alignment, `75.1 mm` tire diameter, `28:36` gear ratio, and `250 RPM` motor rating.

#### Scenario: Looking up 42124 returns stock hardware baseline
- **WHEN** the user selects the `42124` Off-Road Buggy preset.
- **THEN** the preset supplies Port A drive, Port B steering, orientation and longitudinal acceleration alignment, `75.1 mm` tire diameter, `28:36` gear ratio, and `250 RPM` maximum speed.

### Requirement: Default vehicle preset fallback
When no LEGO vehicle preset is specified or an unrecognized set number is requested, the system SHALL return the `42124` Off-Road Buggy preset by default.

#### Scenario: Omitted vehicle preset falls back to 42124
- **WHEN** the caller requests a vehicle preset without specifying a set identifier.
- **THEN** the system returns the `42124` Off-Road Buggy preset.

#### Scenario: Unrecognized vehicle preset falls back to 42124
- **WHEN** the caller requests a vehicle preset with an unrecognized set identifier.
- **THEN** the system returns the `42124` Off-Road Buggy preset.
