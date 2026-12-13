# Spec Delta

## REMOVED Requirements

### Requirement: Persisting hub calibration
**Reason**: Steering limits and center are valid only for the active hub connection and are never reused after reconnecting, so persisting them in hub profiles created dead stored data and redundant validation.
**Migration**: Replaced by `Persisting hub speed calibration` below; steering limits and center are held only in current-session memory.

### Requirement: Ignoring obsolete steering and braking profile fields
**Reason**: Expanded to strip legacy persisted steering calibration limit and center fields alongside obsolete steering-limit ratio and default-braking-intensity fields, avoiding ambiguous wording.
**Migration**: Replaced by `Ignoring obsolete profile fields` below.

## ADDED Requirements

### Requirement: Persisting hub speed calibration
The system SHALL safely serialize and save a hub's speed correction factor, validate that it is a valid positive number, reject stale or invalid updates without modifying stored data, and reject unknown hubs.

#### Scenario: Valid speed correction saves to hub profile
- **WHEN** a speed correction factor of `1.08` is saved for a remembered hub
- **THEN** the hub's stored profile retains `1.08` across subsequent reads

#### Scenario: Invalid speed correction is rejected
- **WHEN** an invalid or non-positive speed correction value is submitted for saving
- **THEN** the system rejects the update and leaves the stored profile unchanged

#### Scenario: Stale speed calibration save is rejected
- **WHEN** a speed correction update carries an outdated calibration generation after a reset, deletion, preset switch, or tire diameter change
- **THEN** the system rejects the update and leaves the stored profile unchanged

#### Scenario: Saving speed calibration for unknown hub rejects
- **WHEN** speed calibration is saved for a hub that does not exist in stored profiles
- **THEN** the system rejects the update with a hub-not-found error

### Requirement: Ignoring obsolete profile fields
When reading a stored hub profile that contains obsolete steering-limit ratio, default-braking-intensity, or legacy persisted steering calibration limit and center fields from an earlier version, the system SHALL ignore and strip those fields while preserving the hub's identity, tire diameter, and speed correction.

#### Scenario: Legacy stored profile with obsolete tuning and steering fields loads cleanly
- **WHEN** stored data holds an otherwise valid hub profile containing obsolete steering-limit ratio, default-braking-intensity, and persisted steering limit and center fields alongside speed correction `1.08`
- **THEN** reading the profile succeeds, omits all obsolete tuning and steering fields, and preserves hub identity, tire diameter, and speed correction `1.08`

#### Scenario: Legacy stored profile with malformed obsolete steering fields still loads cleanly
- **WHEN** stored data holds an otherwise valid hub profile whose legacy persisted steering limit and center fields contain invalid or out-of-range values alongside speed correction `1.08`
- **THEN** reading the profile succeeds, strips the obsolete steering fields, and preserves hub identity, tire diameter, and speed correction `1.08`

## MODIFIED Requirements

### Requirement: Per-hub profile creation and retrieval
When connecting to a hub, the system SHALL safely return its remembered profile (updating last-connected time while keeping custom nickname, tire diameter, and speed correction) or seed a new profile using the chosen vehicle preset, hub name, a random named preset LED color, stock tire diameter, and default speed correction `1.0`; fresh session steering calibration is still required on every connection.

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** a previously unseen hub named `Buggy Hub` connects without an explicit vehicle preset
- **THEN** a new profile is created with the `42124` Off-Road Buggy preset, name `Buggy Hub`, one of the 10 named preset LED colors (`pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, or `white`), stock `42124` tire diameter, and default speed correction `1.0` without persisted steering limits

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** a hub whose stored nickname is `My Buggy` reconnects reporting its factory Bluetooth name `Technic Hub`
- **THEN** the profile retains `My Buggy`, its saved tire diameter, and its saved speed correction while updating last-connected time, and the new connection starts uncalibrated for steering until fresh session steering calibration completes

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** browser storage is unavailable or contains malformed data for a hub
- **THEN** malformed entries re-seed cleanly without crashing, and when persistent storage is unavailable profiles stay safely in memory for the current tab while still invalidating active calibrations on reset or deletion

### Requirement: User parameter overrides and preset switching
The system SHALL validate and save updates to a hub's nickname (non-empty after trimming), LED preset color, vehicle preset, and tire diameter (positive number). Switching to a different vehicle preset SHALL reset stock tire diameter to the selected preset, reset speed correction to `1.0`, and invalidate active session steering and speed calibrations.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** valid overrides such as nickname `Desert Racer`, LED color `cyan`, and tire diameter `81.6` mm are saved for a remembered hub
- **THEN** the updated values are saved and returned on subsequent profile reads

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** an update contains invalid values such as a blank nickname, negative or non-finite tire diameter, or an unrecognized LED color
- **THEN** the system rejects the entire update without making partial changes to the stored profile

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** a hub's vehicle preset is switched to a different LEGO set
- **THEN** tire diameter resets to the selected vehicle's stock default, speed correction resets to `1.0`, and active session steering and speed calibrations invalidate

### Requirement: Tire diameter changes reset speed correction
When a hub's tire diameter changes without switching vehicle presets, the system SHALL reset the speed correction factor to `1.0` in the same update, preserve any already-completed current-session steering calibration, and invalidate any active or completed speed calibration run (and any in-flight steering trim run) started for the previous tire size.

#### Scenario: Changing tire diameter clears the previous speed correction
- **WHEN** a connected hub with a saved non-default speed correction and completed current-session steering calibration receives a different tire diameter without switching vehicle presets
- **THEN** the new diameter and default `1.0` speed correction are saved together while current-session steering calibration remains ready

#### Scenario: Diameter change during speed calibration prevents saving stale correction
- **WHEN** a hub's tire diameter changes after a speed calibration run starts for the previous diameter and saving that run is attempted
- **THEN** the new diameter and `1.0` speed correction remain saved and saving the stale run is rejected

#### Scenario: Diameter change during active steering calibration aborts stale trim run
- **WHEN** a hub's tire diameter changes while steering calibration is running
- **THEN** the in-flight steering calibration run aborts without applying limits or marking steering ready

### Requirement: Remembered hubs registry management
The system SHALL list remembered hubs sorted from most recently connected to oldest, reset speed correction and tire diameter back to stock vehicle defaults while keeping hub name and LED color, and forget stored hubs; resets, deletions, and preset changes SHALL invalidate active session steering and pending speed calibrations across the session and open tabs.

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** storage holds multiple valid hubs with different last-connected times alongside a corrupt entry
- **THEN** the remembered hubs list omits the corrupt entry and orders valid profiles from newest to oldest connection

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** calibration reset is triggered for a remembered hub
- **THEN** tire diameter reverts to the stock vehicle default, speed correction resets to `1.0`, and any active session steering calibration clears, while hub nickname and LED color remain unchanged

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

### Requirement: Legacy numeric LED color migration
When reading a stored hub profile, a legacy numeric LED value from `1` to `10` SHALL convert to its matching LEGO color name (`pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, `white`) while keeping speed correction and other fields; any value outside `1..10` or the 10 named colors SHALL make the profile invalid.

#### Scenario: Legacy numeric profile keeps its calibration
- **WHEN** stored data holds a profile with legacy LED value `9` and speed correction `1.08`
- **THEN** reading the profile migrates the LED color to `red` while preserving `1.08` and all other profile fields

#### Scenario: Out-of-range legacy value is treated as corrupt
- **WHEN** stored data holds a profile with LED value `0` or `11`
- **THEN** the profile is treated as malformed and excluded from the remembered hubs list
