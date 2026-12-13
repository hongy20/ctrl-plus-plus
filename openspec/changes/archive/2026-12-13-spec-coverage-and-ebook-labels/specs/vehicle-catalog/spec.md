# Spec Delta

## REMOVED Requirements

### Requirement: Fallback to default vehicle preset
**Reason**: Split the single combined fallback scenario into separate omitted-identifier and unrecognized-identifier scenarios to ensure full scenario coverage per requirement branch.
**Migration**: Replaced by `Default vehicle preset fallback` below.

## ADDED Requirements

### Requirement: Default vehicle preset fallback
When no LEGO vehicle preset is specified or an unrecognized set number is requested, the system SHALL default to the `42124` Off-Road Buggy preset.

#### Scenario: Omitted vehicle preset falls back to 42124
- **WHEN** a vehicle preset is requested with no set identifier specified
- **THEN** the system returns the `42124` Off-Road Buggy preset

#### Scenario: Unrecognized vehicle preset falls back to 42124
- **WHEN** a vehicle preset is requested with an unrecognized set identifier
- **THEN** the system returns the `42124` Off-Road Buggy preset
