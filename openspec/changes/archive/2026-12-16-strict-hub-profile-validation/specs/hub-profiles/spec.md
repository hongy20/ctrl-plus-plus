# Spec Delta

## REMOVED Requirements

### Requirement: Legacy numeric LED color migration
**Reason**: Maintaining per-version migration logic adds ongoing storage complexity for small browser profiles; non-conforming entries are deleted on load and re-seeded cleanly instead.
**Migration**: Replaced by `Strict stored profile validation and automatic deletion` below; any stored profile holding a numeric LED color is deleted on load.

### Requirement: Ignoring obsolete profile fields
**Reason**: Stripping obsolete tuning and legacy persisted steering fields per version adds migration complexity; stored profiles with extra or obsolete properties are deleted on load instead.
**Migration**: Replaced by `Strict stored profile validation and automatic deletion` below; any stored profile holding unexpected or obsolete fields is deleted on load.

## ADDED Requirements

### Requirement: Strict stored profile validation and automatic deletion
Whenever the system loads a previously stored hub profile, it SHALL validate it strictly against the current definition—valid JSON object structure, exact expected top-level and calibration properties, exact types, valid values, and matching hub identifier—and SHALL immediately delete any unparseable or non-conforming entry from persistent storage and any in-memory fallback without migrating or partially loading it.

#### Scenario: Unparseable or non-object stored profile is deleted on load
- **WHEN** storage contains malformed text, an empty string, an array, or a primitive value for a hub key and a profile load runs
- **THEN** the invalid entry is deleted immediately from storage and treated as absent

#### Scenario: Stored profile with wrong data types is deleted on load
- **WHEN** storage contains a profile whose field types do not match the current definition—such as a legacy numeric LED value instead of a preset color name, a text tire diameter, or a non-object calibration field—and a profile load runs
- **THEN** the non-conforming entry is deleted immediately from storage without migrating or coercing its values and is treated as absent

#### Scenario: Stored profile with missing or unexpected properties is deleted on load
- **WHEN** storage contains a profile that omits any expected field or includes extra or obsolete top-level or nested calibration properties (such as steering-limit ratio, default braking intensity, or legacy persisted steering limit and center fields) and a profile load runs
- **THEN** the non-conforming entry is deleted immediately from storage without stripping fields or loading partial data and is treated as absent

#### Scenario: Stored profile with invalid field values or mismatched hub identifier is deleted on load
- **WHEN** storage contains a profile with invalid field values—such as a blank nickname or preset identifier, an unrecognized LED color name, a zero, negative, or non-finite tire diameter or speed correction factor, a non-finite last-connected timestamp, or a stored hub identifier that does not match its storage key—and a profile load runs
- **THEN** the invalid entry is deleted immediately from storage and treated as absent

#### Scenario: Non-conforming profile encountered during update, calibration save, or reset is deleted and rejected
- **WHEN** a parameter update, speed calibration save, calibration commit verification, or calibration reset is invoked for a hub whose stored entry fails strict validation
- **THEN** the non-conforming entry is deleted immediately from storage and the operation rejects with a hub-not-found error

#### Scenario: Non-conforming profile in in-memory fallback is deleted when persistent storage is unavailable
- **WHEN** persistent browser storage is unavailable and the tab's in-memory fallback holds a non-conforming profile entry that fails strict validation during a load
- **THEN** the invalid entry is deleted cleanly from the in-memory fallback without crashing and is treated as absent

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
- **WHEN** browser storage is unavailable or contains malformed or non-conforming data for a hub
- **THEN** non-conforming entries are deleted and re-seeded cleanly without crashing, and when persistent storage is unavailable profiles stay safely in memory for the current tab while still invalidating active calibrations on reset or deletion

### Requirement: Remembered hubs registry management
The system SHALL list remembered hubs sorted from most recently connected to oldest, reset speed correction and tire diameter back to stock vehicle defaults while keeping hub name and LED color, and forget stored hubs; resets, deletions, and preset changes SHALL invalidate active session steering and pending speed calibrations across the session and open tabs.

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** storage holds multiple valid hubs with different last-connected times alongside a corrupt or non-conforming entry
- **THEN** the remembered hubs list deletes the corrupt or non-conforming entry from storage, omits it from the returned list, and orders valid profiles from newest to oldest connection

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
