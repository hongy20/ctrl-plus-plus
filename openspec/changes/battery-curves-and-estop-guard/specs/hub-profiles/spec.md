# Spec Delta

## MODIFIED Requirements

### Requirement: Per-hub profile creation and retrieval
On connect, the system SHALL return a remembered profile with an updated timestamp while keeping nickname, battery chemistry, tire diameter, and speed correction. For an unseen hub, it SHALL create a profile with the chosen preset, hub name, random LED color, and `alkaline` chemistry. It SHALL set stock tire diameter and `1.0` correction.

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** an unseen hub named `Buggy Hub` connects without a vehicle preset.
- **THEN** the system creates a profile with the `42124` Off-Road Buggy preset, name `Buggy Hub`, `alkaline` chemistry, stock `42124` tire diameter, and `1.0` correction. It saves no steering limits and picks one color from `pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, or `white`.

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** a hub with stored nickname `My Buggy` and chemistry `nimh` reconnects reporting factory Bluetooth name `Technic Hub`.
- **THEN** the system retains `My Buggy`, `nimh`, its saved tire diameter, and its saved speed correction, and updates last-connected time. The new connection starts uncalibrated for steering until session steering calibration completes.

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** browser storage is unavailable or holds malformed or non-conforming data (including missing or unsupported battery chemistry).
- **THEN** the system deletes non-conforming entries and creates a fresh profile without failing. When persistent storage is unavailable, the system keeps profiles in tab memory and invalidates active calibrations on reset or deletion.

#### Scenario: Stored profile missing or having invalid battery chemistry is deleted and re-seeded
- **WHEN** connecting to a hub whose stored profile omits battery chemistry or stores an unsupported value such as `lipo`.
- **THEN** the system deletes the non-conforming entry from storage and creates a fresh profile with default `alkaline` chemistry.

### Requirement: User parameter overrides and preset switching
The system SHALL verify and save updates to a hub's nickname (non-empty after trimming), LED preset color, and `alkaline` or `nimh` chemistry. It SHALL also save vehicle preset and positive tire diameter. Switching presets SHALL reset tire diameter and speed correction to defaults and clear session calibrations while keeping chemistry.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** the user saves valid overrides such as nickname `Desert Racer`, battery chemistry `nimh`, LED color `cyan`, and tire diameter `81.6` mm for a remembered hub.
- **THEN** the system saves the updated values and returns them on subsequent reads. Session steering calibration stays ready when the vehicle preset stays unchanged.

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** an update contains invalid values such as a blank nickname, negative or non-finite tire diameter, unrecognized LED color, or unsupported chemistry such as `lipo`.
- **THEN** the system rejects the whole update without making partial changes to the stored profile.

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** the user switches a hub's vehicle preset to a different LEGO set.
- **THEN** tire diameter resets to the selected vehicle's default, speed correction resets to `1.0`, and active session steering and speed calibrations invalidate. Battery chemistry stays unchanged unless overridden.

### Requirement: Remembered hubs registry management
The system SHALL list remembered hubs newest first, reset tuning to defaults while keeping name, LED color, and battery chemistry, and forget hubs. Resets, deletions, and preset changes SHALL invalidate session steering and pending speed runs across tabs.

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** storage holds valid hubs with different last-connected times alongside a corrupt or non-conforming entry.
- **THEN** the system deletes the corrupt or non-conforming entry from storage, omits it from the list, and orders valid profiles from newest to oldest connection.

#### Scenario: Stored profile missing or having invalid battery chemistry is deleted when listing remembered hubs
- **WHEN** storage holds a valid profile alongside profiles omitting battery chemistry or storing an unsupported value such as `lipo`.
- **THEN** the system deletes the non-conforming entries from storage and omits them from the remembered hubs list.

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** the user triggers calibration reset for a remembered hub.
- **THEN** tire diameter returns to the stock vehicle default, speed correction resets to `1.0`, and active session steering calibration clears. Hub nickname, LED color, and battery chemistry stay unchanged.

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
