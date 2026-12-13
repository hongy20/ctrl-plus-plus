# vehicle-catalog Specification

## Purpose

Provides a built-in, read-only catalog of official LEGO vehicle presets with motor layouts, orientation sensor alignment, wheel dimensions, gear ratios, and speed ratings.

## Requirements

### Requirement: Built-in LEGO vehicle presets
The system SHALL provide a read-only catalog of official LEGO vehicle presets, each specifying display name, hub type, drive and steering motor port and direction assignments, orientation sensor alignment, stock tire diameter, drive gear ratio, and motor maximum RPM.

#### Scenario: Catalog provides complete official vehicle presets
- **WHEN** the vehicle catalog is queried
- **THEN** it returns a non-empty read-only list of official LEGO vehicle presets with all stock hardware layout and mechanical parameters populated

### Requirement: Default 42124 Off-Road Buggy preset
The catalog SHALL include the stock LEGO Technic `42124` Off-Road Buggy preset configured for the 4-port Technic Hub with its Port A drive motor, Port B steering motor, orientation sensor alignment, `75.1 mm` stock tire diameter, `28:36` gear ratio, and `250 RPM` motor rating.

#### Scenario: Looking up 42124 returns stock hardware baseline
- **WHEN** the `42124` Off-Road Buggy preset is selected
- **THEN** it supplies the Port A drive and Port B steering layout, orientation sensor alignment, `75.1 mm` tire diameter, `28:36` gear ratio, and `250 RPM` max motor speed

### Requirement: Default vehicle preset fallback
When no LEGO vehicle preset is specified or an unrecognized set number is requested, the system SHALL default to the `42124` Off-Road Buggy preset.

#### Scenario: Omitted vehicle preset falls back to 42124
- **WHEN** a vehicle preset is requested with no set identifier specified
- **THEN** the system returns the `42124` Off-Road Buggy preset

#### Scenario: Unrecognized vehicle preset falls back to 42124
- **WHEN** a vehicle preset is requested with an unrecognized set identifier
- **THEN** the system returns the `42124` Off-Road Buggy preset
