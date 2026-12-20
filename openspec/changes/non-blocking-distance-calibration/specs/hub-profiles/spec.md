# Spec Delta

## MODIFIED Requirements

### Requirement: Tire diameter changes reset distance correction
When a hub's tire diameter changes without switching presets, the system SHALL reset distance correction to `1.0` in the same update. It SHALL keep completed session steering calibration and invalidate any active steering or distance calibration run from the previous tire size.

#### Scenario: Changing tire diameter clears the previous distance correction
- **WHEN** a connected hub with a saved non-default distance correction and completed current-session steering calibration receives a new tire diameter without switching presets.
- **THEN** the system saves the new diameter and default `1.0` distance correction together. Current-session steering calibration stays ready.

#### Scenario: Diameter change during distance calibration prevents saving stale correction
- **WHEN** a hub's tire diameter changes while a distance calibration run is active.
- **THEN** the new diameter and `1.0` distance correction stay saved, and the active run aborts without overwriting distance correction.

#### Scenario: Diameter change during active steering calibration aborts stale trim run
- **WHEN** a hub's tire diameter changes while steering calibration runs.
- **THEN** the active steering calibration run stops without applying limits or marking steering ready.

### Requirement: Remembered hubs list, reset, and forget
The system SHALL list remembered hubs newest first and forget stored hubs. It SHALL reset distance correction and tire diameter to defaults while keeping name, LED color, and battery chemistry. Resets, deletions, and preset changes SHALL invalidate session steering and active calibration runs across tabs.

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
- **WHEN** a distance calibration run is active on stock tire diameter and calibration reset runs with diameter unchanged.
- **THEN** the active distance calibration run aborts without applying a stale completion.

#### Scenario: Forgetting a hub prevents a prior distance run from saving to a recreated profile
- **WHEN** a distance calibration run is active for a hub and the hub is forgotten in any tab, then a fresh profile is created.
- **THEN** the stale run cannot commit to or overwrite the recreated profile.

#### Scenario: Profile reset or forget invalidates an active steering calibration run
- **WHEN** calibration reset, hub deletion, or a vehicle preset change occurs while steering calibration runs.
- **THEN** the stale steering calibration run cannot apply session limits or mark steering ready.

#### Scenario: Forget hub removes stored profile
- **WHEN** the user forgets a hub.
- **THEN** the hub no longer appears in the remembered hubs list.
