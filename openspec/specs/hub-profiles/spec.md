# hub-profiles Specification

## Purpose

Manages remembered hub settings across sessions. Combines official LEGO vehicle defaults, speed correction, custom nicknames, LED colors, and tire diameter overrides.

## Requirements

### Requirement: Per-hub profile creation and retrieval
On connect, the system SHALL return a remembered hub's profile with an updated timestamp while keeping nickname, battery chemistry, tire diameter, and distance correction. For an unseen hub, it SHALL create a profile using the chosen preset, hub name, random LED color, `alkaline` chemistry, stock tire diameter, and `1.0` correction. Every connect SHALL require fresh steering calibration.

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** an unseen hub named `Buggy Hub` connects without a vehicle preset.
- **THEN** the system creates a profile with the `42124` Off-Road Buggy preset, name `Buggy Hub`, `alkaline` chemistry, stock `42124` tire diameter, and `1.0` distance correction. The profile stores no steering limits and picks one color from `pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, or `white`.

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** a hub with stored nickname `My Buggy` and chemistry `nimh` reconnects reporting its factory Bluetooth name `Technic Hub`.
- **THEN** the system retains `My Buggy`, `nimh`, its saved tire diameter, and its saved distance correction, and updates last-connected time. The new connection starts uncalibrated for steering until session steering calibration completes.

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** browser storage is unavailable or contains malformed or non-conforming data for a hub (including missing or unsupported battery chemistry).
- **THEN** the system deletes non-conforming entries and creates a fresh profile without failing. When persistent storage is unavailable, the system keeps profiles in tab memory and invalidates active calibrations on reset or deletion.

#### Scenario: Stored profile missing or having invalid battery chemistry is deleted and re-seeded
- **WHEN** connecting to a hub whose stored profile omits battery chemistry or stores an unsupported value such as `lipo`.
- **THEN** the system deletes the non-conforming entry from storage and creates a fresh profile with default `alkaline` chemistry.

### Requirement: User parameter overrides and preset switching
The system SHALL verify and save updates to a hub's nickname (non-empty after trimming), LED preset color, `alkaline` or `nimh` battery chemistry, vehicle preset, and positive tire diameter. Switching vehicle presets SHALL reset tire diameter to the preset default, reset distance correction to `1.0`, and clear session steering and distance calibrations while keeping battery chemistry.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** the user saves valid overrides such as nickname `Desert Racer`, battery chemistry `nimh`, LED color `cyan`, and tire diameter `81.6` mm for a remembered hub.
- **THEN** the system saves the updated values and returns them on subsequent reads.

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** an update contains invalid values such as a blank nickname, negative or non-finite tire diameter, unrecognized LED color, or unsupported battery chemistry such as `lipo`.
- **THEN** the system rejects the whole update without making partial changes to the stored profile.

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** the user switches a hub's vehicle preset to a different LEGO set.
- **THEN** tire diameter resets to the selected vehicle's default, distance correction resets to `1.0`, and active session steering and distance calibrations invalidate. Battery chemistry stays unchanged unless overridden.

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
- **WHEN** storage holds a profile with invalid values during a profile load. Invalid values include a blank nickname or preset, unknown LED color, non-positive tire diameter or distance correction, non-finite timestamp, or mismatched hub identifier.
- **THEN** the system deletes the invalid entry immediately from storage and treats it as absent.

#### Scenario: Non-conforming profile encountered during update, calibration save, or reset is deleted and rejected
- **WHEN** the caller invokes a parameter update, distance calibration save, calibration commit check, or calibration reset for a hub whose stored entry fails strict validation.
- **THEN** the system deletes the non-conforming entry immediately from storage and rejects the operation with a hub-not-found error.

#### Scenario: Non-conforming profile in in-memory fallback is deleted when persistent storage is unavailable
- **WHEN** persistent browser storage is unavailable and tab memory holds a non-conforming profile entry that fails strict validation during a load.
- **THEN** the system deletes the invalid entry from tab memory without failing and treats it as absent.

### Requirement: Persisting hub distance calibration
The system SHALL safely serialize and save a hub's distance correction factor. The system SHALL verify that the factor is a positive finite number, reject stale or invalid updates without changing stored data, and reject unknown hubs.

#### Scenario: Valid distance correction saves to hub profile
- **WHEN** the user saves a distance correction factor of `1.08` for a remembered hub.
- **THEN** the hub's stored profile retains `1.08` across subsequent reads.

#### Scenario: Invalid distance correction is rejected
- **WHEN** the user submits an invalid or non-positive distance correction value.
- **THEN** the system rejects the update and leaves the stored profile unchanged.

#### Scenario: Stale distance calibration save is rejected
- **WHEN** a distance correction update carries an outdated calibration generation after a reset, deletion, preset switch, or tire diameter change.
- **THEN** the system rejects the update and leaves the stored profile unchanged.

#### Scenario: Saving distance calibration for unknown hub rejects
- **WHEN** the user saves distance calibration for a hub missing from stored profiles.
- **THEN** the system rejects the update with a hub-not-found error.

### Requirement: Tire diameter changes reset distance correction
When a hub's tire diameter changes without switching presets, the system SHALL reset distance correction to `1.0` in the same update. It SHALL keep completed session steering calibration and invalidate any pending distance run or active steering trim run from the previous tire size.

#### Scenario: Changing tire diameter clears the previous distance correction
- **WHEN** a connected hub with a saved non-default distance correction and completed current-session steering calibration receives a new tire diameter without switching presets.
- **THEN** the system saves the new diameter and default `1.0` distance correction together. Current-session steering calibration stays ready.

#### Scenario: Diameter change during distance calibration prevents saving stale correction
- **WHEN** a hub's tire diameter changes after a distance calibration run starts and saving that run is attempted.
- **THEN** the new diameter and `1.0` distance correction stay saved, and the system rejects saving the stale run.

#### Scenario: Diameter change during active steering calibration aborts stale trim run
- **WHEN** a hub's tire diameter changes while steering calibration runs.
- **THEN** the active steering calibration run stops without applying limits or marking steering ready.

### Requirement: Remembered hubs list, reset, and forget
The system SHALL list remembered hubs newest first and forget stored hubs. It SHALL reset distance correction and tire diameter to defaults while keeping name, LED color, and battery chemistry. Resets, deletions, and preset changes SHALL invalidate session steering and pending distance runs across tabs.

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** storage holds valid hubs with different last-connected times alongside a corrupt or non-conforming entry.
- **THEN** the system deletes the corrupt or non-conforming entry from storage, omits it from the list, and orders valid profiles from newest to oldest connection.

#### Scenario: Stored profile missing or having invalid battery chemistry is deleted when listing remembered hubs
- **WHEN** storage holds a valid profile alongside profiles omitting battery chemistry or storing an unsupported value such as `lipo`.
- **THEN** the system deletes the non-conforming entries from storage and omits them from the remembered hubs list.

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** the user triggers calibration reset for a remembered hub.
- **THEN** tire diameter returns to the stock vehicle default, distance correction resets to `1.0`, and active session steering calibration clears. Hub nickname, LED color, and battery chemistry stay unchanged.

#### Scenario: Reset calibration invalidates pending distance run even when diameter is unchanged
- **WHEN** a distance calibration run completes on stock tire diameter, calibration reset runs with diameter unchanged, and saving that run is attempted.
- **THEN** the system rejects saving the stale run until a new distance calibration run completes.

#### Scenario: Forgetting a hub prevents a prior distance run from saving to a recreated profile
- **WHEN** a distance calibration run starts or completes for a hub and the hub is forgotten in any tab. Then a fresh profile is created and saving the old run is attempted.
- **THEN** the system rejects saving the stale run so the recreated profile stays unchanged.

#### Scenario: Profile reset or forget invalidates an active steering calibration run
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration runs.
- **THEN** the stale steering calibration run cannot apply session limits or mark steering ready.

#### Scenario: Forget hub removes stored profile
- **WHEN** the user forgets a hub.
- **THEN** the hub no longer appears in the remembered hubs list.
