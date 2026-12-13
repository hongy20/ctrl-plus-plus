# Spec Delta

## MODIFIED Requirements

### Requirement: Per-hub profile creation and retrieval
When connecting to a hub, the system SHALL safely return its remembered profile (updating last-connected time while keeping custom nickname, battery chemistry, tire diameter, and speed correction) or seed a new profile using the chosen vehicle preset, hub name, a random named preset LED color, `alkaline` battery chemistry, stock tire diameter, and default speed correction `1.0`; fresh session steering calibration is still required on every connection.

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** a previously unseen hub named `Buggy Hub` connects without an explicit vehicle preset
- **THEN** a new profile is created with the `42124` Off-Road Buggy preset, name `Buggy Hub`, `alkaline` battery chemistry, one of the 10 named preset LED colors (`pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, or `white`), stock `42124` tire diameter, and default speed correction `1.0` without persisted steering limits

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** a hub whose stored nickname is `My Buggy` and battery chemistry is `nimh` reconnects reporting its factory Bluetooth name `Technic Hub`
- **THEN** the profile retains `My Buggy`, `nimh`, its saved tire diameter, and its saved speed correction while updating last-connected time, and the new connection starts uncalibrated for steering until fresh session steering calibration completes

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** browser storage is unavailable or contains malformed data for a hub
- **THEN** malformed entries re-seed cleanly without crashing, and when persistent storage is unavailable profiles stay safely in memory for the current tab while still invalidating active calibrations on reset or deletion

### Requirement: User parameter overrides and preset switching
The system SHALL validate and save updates to a hub's nickname (non-empty after trimming), LED preset color, battery chemistry (`alkaline` or `nimh`), vehicle preset, and tire diameter (positive number). Switching vehicle presets SHALL reset stock tire diameter to the selected preset, reset speed correction to `1.0`, and invalidate active session steering and speed calibrations while keeping battery chemistry unless changed.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** valid overrides such as nickname `Desert Racer`, battery chemistry `nimh`, LED color `cyan`, and tire diameter `81.6` mm are saved for a remembered hub
- **THEN** the updated values are saved and returned on subsequent reads without clearing active session steering calibration when the vehicle preset is unchanged

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** an update contains invalid values such as a blank nickname, negative or non-finite tire diameter, an unrecognized LED color, or an unsupported battery chemistry such as `lipo`
- **THEN** the system rejects the entire update without making partial changes to the stored profile

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** a hub's vehicle preset is switched to a different LEGO set
- **THEN** tire diameter resets to the selected vehicle's stock default, speed correction resets to `1.0`, active session steering and speed calibrations invalidate, and battery chemistry stays preserved unless explicitly overridden

### Requirement: Remembered hubs registry management
The system SHALL list remembered hubs sorted from most recently connected to oldest, reset speed correction and tire diameter back to stock vehicle defaults while keeping hub name, LED color, and battery chemistry, and forget stored hubs; resets, deletions, and preset changes SHALL invalidate active session steering and pending speed calibrations across the session and open tabs.

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** storage holds multiple valid hubs with different last-connected times alongside a corrupt entry
- **THEN** the remembered hubs list omits the corrupt entry and orders valid profiles from newest to oldest connection

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** calibration reset is triggered for a remembered hub
- **THEN** tire diameter reverts to the stock vehicle default, speed correction resets to `1.0`, and any active session steering calibration clears, while hub nickname, LED color, and battery chemistry remain unchanged

#### Scenario: Reset calibration invalidates pending speed run even when diameter is unchanged
- **WHEN** a speed calibration run completes on stock tire diameter, calibration reset runs (leaving diameter unchanged), and saving that speed run is attempted
- **THEN** saving the stale run is rejected until a new speed calibration run completes

#### Scenario: Forgetting a hub prevents a prior speed run from saving to a recreated profile
- **WHEN** a speed calibration run starts or completes for a hub, the hub is forgotten (even from another tab), a fresh profile is created for that hub, and saving the old run is attempted
- **THEN** saving the stale run is rejected so the recreated profile is not overwritten

#### Scenario: Profile reset or forget invalidates an active steering calibration run
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration is running
- **THEN** the stale steering calibration run cannot apply session limits or mark steering ready

#### Scenario: Forget hub removes stored profile
- **WHEN** a hub is forgotten
- **THEN** it no longer appears in the remembered hubs list

## ADDED Requirements

### Requirement: Legacy profile battery type migration
When reading a stored hub profile that omits a battery chemistry field, the system SHALL default it to `alkaline` while preserving speed correction and all other fields; if an unrecognized battery chemistry value is present, the profile SHALL be treated as malformed.

#### Scenario: Stored profile missing battery type migrates to alkaline
- **WHEN** stored data holds an otherwise valid profile with no battery chemistry field and speed correction `1.08`
- **THEN** reading the profile populates `alkaline` battery chemistry while keeping `1.08` and all other profile fields intact

#### Scenario: Stored profile with invalid battery type is treated as corrupt
- **WHEN** stored data holds a profile whose battery chemistry is `lipo`
- **THEN** the profile is treated as malformed and excluded from the remembered hubs list
