# hub-profiles Specification

## Purpose

Manages remembered hub settings across sessions. Combines official LEGO vehicle defaults, speed correction, custom nicknames, LED colors, and tire diameter overrides.

## Requirements

### Requirement: Per-hub profile creation and retrieval
On connect, the system SHALL return a remembered hub's profile with an updated timestamp while keeping nickname, tire diameter, and speed correction. For an unseen hub, it SHALL create a profile using the chosen preset, hub name, random LED color, stock tire diameter, and `1.0` correction. Every connect SHALL require fresh steering calibration.

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** an unseen hub named `Buggy Hub` connects without a vehicle preset.
- **THEN** the system creates a profile with the `42124` Off-Road Buggy preset, name `Buggy Hub`, stock `42124` tire diameter, and `1.0` speed correction. The profile stores no steering limits and picks one color from `pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, or `white`.

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** a hub with stored nickname `My Buggy` reconnects reporting its factory Bluetooth name `Technic Hub`.
- **THEN** the system retains `My Buggy`, its saved tire diameter, and its saved speed correction, and updates last-connected time. The new connection starts uncalibrated for steering until session steering calibration completes.

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** browser storage is unavailable or contains malformed or non-conforming data for a hub.
- **THEN** the system deletes non-conforming entries and creates a fresh profile without failing. When persistent storage is unavailable, the system keeps profiles in tab memory and invalidates active calibrations on reset or deletion.

### Requirement: Persisting hub speed calibration
The system SHALL safely serialize and save a hub's speed correction factor. The system SHALL verify that the factor is a positive finite number, reject stale or invalid updates without changing stored data, and reject unknown hubs.

#### Scenario: Valid speed correction saves to hub profile
- **WHEN** the user saves a speed correction factor of `1.08` for a remembered hub.
- **THEN** the hub's stored profile retains `1.08` across subsequent reads.

#### Scenario: Invalid speed correction is rejected
- **WHEN** the user submits an invalid or non-positive speed correction value.
- **THEN** the system rejects the update and leaves the stored profile unchanged.

#### Scenario: Stale speed calibration save is rejected
- **WHEN** a speed correction update carries an outdated calibration generation after a reset, deletion, preset switch, or tire diameter change.
- **THEN** the system rejects the update and leaves the stored profile unchanged.

#### Scenario: Saving speed calibration for unknown hub rejects
- **WHEN** the user saves speed calibration for a hub missing from stored profiles.
- **THEN** the system rejects the update with a hub-not-found error.

### Requirement: User parameter overrides and preset switching
The system SHALL verify and save updates to a hub's nickname (non-empty after trimming), LED preset color, vehicle preset, and positive tire diameter. Switching vehicle presets SHALL reset tire diameter to the preset default, reset speed correction to `1.0`, and clear session steering and speed calibrations.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** the user saves valid overrides such as nickname `Desert Racer`, LED color `cyan`, and tire diameter `81.6` mm for a remembered hub.
- **THEN** the system saves the updated values and returns them on subsequent reads.

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** an update contains invalid values such as a blank nickname, negative or non-finite tire diameter, or unrecognized LED color.
- **THEN** the system rejects the whole update without making partial changes to the stored profile.

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** the user switches a hub's vehicle preset to a different LEGO set.
- **THEN** tire diameter resets to the selected vehicle's default, speed correction resets to `1.0`, and active session steering and speed calibrations invalidate.

### Requirement: Tire diameter changes reset speed correction
When a hub's tire diameter changes without switching presets, the system SHALL reset speed correction to `1.0` in the same update. It SHALL keep completed session steering calibration and invalidate any pending speed run or active steering trim run from the previous tire size.

#### Scenario: Changing tire diameter clears the previous speed correction
- **WHEN** a connected hub with a saved non-default speed correction and completed current-session steering calibration receives a new tire diameter without switching presets.
- **THEN** the system saves the new diameter and default `1.0` speed correction together. Current-session steering calibration stays ready.

#### Scenario: Diameter change during speed calibration prevents saving stale correction
- **WHEN** a hub's tire diameter changes after a speed calibration run starts and saving that run is attempted.
- **THEN** the new diameter and `1.0` speed correction stay saved, and the system rejects saving the stale run.

#### Scenario: Diameter change during active steering calibration aborts stale trim run
- **WHEN** a hub's tire diameter changes while steering calibration runs.
- **THEN** the active steering calibration run stops without applying limits or marking steering ready.

### Requirement: Remembered hubs registry management
The system SHALL list remembered hubs newest first and forget stored hubs. It SHALL reset speed correction and tire diameter to defaults while keeping name and LED color. Resets, deletions, and preset changes SHALL invalidate session steering and pending speed runs across tabs.

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** storage holds valid hubs with different last-connected times alongside a corrupt or non-conforming entry.
- **THEN** the system deletes the corrupt or non-conforming entry from storage, omits it from the list, and orders valid profiles from newest to oldest connection.

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** the user triggers calibration reset for a remembered hub.
- **THEN** tire diameter returns to the stock vehicle default, speed correction resets to `1.0`, and active session steering calibration clears. Hub nickname and LED color stay unchanged.

#### Scenario: Reset calibration invalidates pending speed run even when diameter is unchanged
- **WHEN** a speed calibration run completes on stock tire diameter, calibration reset runs with diameter unchanged, and saving that run is attempted.
- **THEN** the system rejects saving the stale run until a new speed calibration run completes.

#### Scenario: Forgetting a hub prevents a prior speed run from saving to a recreated profile
- **WHEN** a speed calibration run starts or completes for a hub and the hub is forgotten in any tab. Then a fresh profile is created and saving the old run is attempted.
- **THEN** the system rejects saving the stale run so the recreated profile stays unchanged.

#### Scenario: Profile reset or forget invalidates an active steering calibration run
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration runs.
- **THEN** the stale steering calibration run cannot apply session limits or mark steering ready.

#### Scenario: Forget hub removes stored profile
- **WHEN** the user forgets a hub.
- **THEN** the hub no longer appears in the remembered hubs list.

### Requirement: Strict stored profile validation and automatic deletion
On every profile load, the system SHALL check that the record matches the current schema. It SHALL verify JSON object structure, exact top-level and calibration keys, exact types, valid values, and matching hub ID. If an entry fails, the system SHALL delete it immediately from storage and tab memory without migration.

#### Scenario: Unparseable or non-object stored profile is deleted on load
- **WHEN** storage holds malformed text, an empty string, an array, or a primitive value for a hub key during a profile load.
- **THEN** the system deletes the invalid entry immediately from storage and treats it as absent.

#### Scenario: Stored profile with wrong data types is deleted on load
- **WHEN** storage holds a profile with wrong field types, such as a numeric LED value, text tire diameter, or non-object calibration field, during a profile load.
- **THEN** the system deletes the non-conforming entry immediately from storage without migrating or converting its values, and treats it as absent.

#### Scenario: Stored profile with missing or unexpected properties is deleted on load
- **WHEN** storage holds a profile missing an expected field or carrying extra top-level or calibration fields during a profile load. Such extra fields include steering ratio, braking intensity, or old steering limits.
- **THEN** the system deletes the non-conforming entry immediately from storage without stripping fields or loading partial data, and treats it as absent.

#### Scenario: Stored profile with invalid field values or mismatched hub identifier is deleted on load
- **WHEN** storage holds a profile with invalid values during a profile load. Invalid values include a blank nickname or preset, unknown LED color, non-positive tire diameter or speed correction, non-finite timestamp, or mismatched hub identifier.
- **THEN** the system deletes the invalid entry immediately from storage and treats it as absent.

#### Scenario: Non-conforming profile encountered during update, calibration save, or reset is deleted and rejected
- **WHEN** the caller invokes a parameter update, speed calibration save, calibration commit check, or calibration reset for a hub whose stored entry fails strict validation.
- **THEN** the system deletes the non-conforming entry immediately from storage and rejects the operation with a hub-not-found error.

#### Scenario: Non-conforming profile in in-memory fallback is deleted when persistent storage is unavailable
- **WHEN** persistent browser storage is unavailable and tab memory holds a non-conforming profile entry that fails strict validation during a load.
- **THEN** the system deletes the invalid entry from tab memory without failing and treats it as absent.
