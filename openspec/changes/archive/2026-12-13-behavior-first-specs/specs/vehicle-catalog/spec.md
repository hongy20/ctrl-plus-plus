# Spec Delta

## REMOVED Requirements

### Requirement: Static official vehicle catalog lookup
**Reason**: Refactored requirement title and wording to omit internal function names and TypeScript field identifiers.
**Migration**: Replaced by `Built-in LEGO vehicle presets` below.

### Requirement: Baseline 42124 Off-Road Buggy profile
**Reason**: Refactored requirement title and wording to express vehicle hardware defaults in plain physical terms rather than code literals.
**Migration**: Replaced by `Default 42124 Off-Road Buggy preset` below.

### Requirement: Default vehicle profile fallback
**Reason**: Refactored requirement title and wording to omit internal function and parameter names.
**Migration**: Replaced by `Fallback to default vehicle preset` below.

## ADDED Requirements

### Requirement: Built-in LEGO vehicle presets
The system SHALL provide a read-only catalog of official LEGO vehicle presets, each specifying display name, hub type, drive and steering motor port and direction assignments, stock tire diameter, drive gear ratio, motor maximum RPM, default steering limit, and default braking intensity.

#### Scenario: Catalog provides complete official vehicle presets
- **WHEN** the vehicle catalog is queried
- **THEN** it returns a non-empty read-only list of official LEGO vehicle presets with all hardware layout and default driving parameters populated

### Requirement: Default 42124 Off-Road Buggy preset
The catalog SHALL include the stock LEGO Technic `42124` Off-Road Buggy preset configured for the 4-port Technic Hub with its Port A drive motor, Port B steering motor, orientation sensor alignment, `75.1 mm` stock tire diameter, `28:36` gear ratio, `250 RPM` motor rating, `75%` default steering limit, and `60%` default braking intensity.

#### Scenario: Looking up 42124 returns stock hardware baseline
- **WHEN** the `42124` Off-Road Buggy preset is selected
- **THEN** it supplies the Port A drive and Port B steering layout, `75.1 mm` tire diameter, `28:36` gear ratio, `250 RPM` max motor speed, `75%` steering limit, and `60%` braking intensity

### Requirement: Fallback to default vehicle preset
When no LEGO vehicle preset is specified or an unrecognized set number is requested, the system SHALL default to the `42124` Off-Road Buggy preset.

#### Scenario: Unknown or omitted set falls back to 42124
- **WHEN** a hub connects with no vehicle preset selected or with an unknown set identifier
- **THEN** the system selects the `42124` Off-Road Buggy preset
