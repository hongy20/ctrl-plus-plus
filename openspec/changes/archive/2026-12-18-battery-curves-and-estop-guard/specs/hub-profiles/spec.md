# Spec Delta

## MODIFIED Requirements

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
