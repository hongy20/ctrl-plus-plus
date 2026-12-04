# Spec Delta

## Purpose

Manages per-hub persistent configuration in browser `localStorage`, combining official vehicle preset defaults, empirical steering and speed calibration values, and user parameter overrides across sessions.

## ADDED Requirements

### Requirement: Per-hub profile creation and retrieval
When `getOrCreateHubProfile(hubId, advertisedName, setId?)` is called, the system SHALL return an existing valid `HubProfile` from storage while updating `lastConnectedAt` and preserving its stored `name`, or create and persist a new profile seeded from `getVehicleProfile(setId)`, `advertisedName`, a random `ledColor` in `1..10`, and uncalibrated defaults (`leftLimit: null`, `rightLimit: null`, `centerPos: null`, `kCal: 1.0`).

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** `getOrCreateHubProfile("hub-1", "Buggy Hub")` is called for an unstored `hubId`
- **THEN** a new `HubProfile` is created and persisted with `setId: "42124"`, `name: "Buggy Hub"`, an integer `ledColor` between `1` and `10`, stock `42124` tuning defaults, and `calibration` `{ leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 }`

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** `getOrCreateHubProfile("hub-1", "Technic Hub")` is called for a hub whose stored `name` is `"My Buggy"`
- **THEN** the returned profile preserves `name: "My Buggy"` and existing calibration/tuning while updating `lastConnectedAt`

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** `localStorage` throws or contains malformed JSON for a `hubId`
- **THEN** the system falls back to in-memory storage or re-seeds a valid profile without crashing

### Requirement: Calibration persistence
When `saveHubCalibration(hubId, patch)` is called, the system SHALL validate finite numeric values (`kCal > 0` if supplied) and merge `leftLimit`, `rightLimit`, `centerPos`, and `kCal` into the persisted `HubProfile`; when all three steering values are non-null, it SHALL require `leftLimit < rightLimit` and `leftLimit <= centerPos <= rightLimit`, throwing without writing if invalid or `hubId` is missing.

#### Scenario: Saving steering and speed calibration merges fields
- **WHEN** `saveHubCalibration("hub-1", { leftLimit: -90, rightLimit: 90, centerPos: 0 })` is followed by `saveHubCalibration("hub-1", { kCal: 1.08 })`
- **THEN** the persisted profile retains both the steering limits/center and `kCal: 1.08`

#### Scenario: Invalid steering calibration range is rejected
- **WHEN** `saveHubCalibration("hub-1", { leftLimit: -90, rightLimit: 90, centerPos: 500 })` or `leftLimit >= rightLimit` is called
- **THEN** the system throws a validation error and leaves the stored calibration unchanged

#### Scenario: Saving calibration for unknown hub rejects
- **WHEN** `saveHubCalibration("missing-hub", { kCal: 1.0 })` is called
- **THEN** the system throws an error indicating the hub was not found

### Requirement: User parameter overrides and preset switching
When `updateHubParameters(hubId, patch)` is called, the system SHALL validate and persist changes to `name` (non-empty trimmed), `ledColor` (integer `1..10`), `setId`, `tireDiameterMm` (a finite number greater than zero), `steeringClampRatio` (`(0, 1]`), and `defaultBrakeIntensity` (`[0, 1]`); if `setId` changes to a different vehicle profile, it SHALL reset stock tuning defaults (unless specified in the same patch) and clear calibration.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** `updateHubParameters("hub-1", { name: "Desert Racer", tireDiameterMm: 81.6, defaultBrakeIntensity: 0.8 })` is called
- **THEN** the updated values are persisted in storage and returned on subsequent reads

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** `updateHubParameters("hub-1", { name: "   ", tireDiameterMm: -10 })` or a patch containing `tireDiameterMm: Infinity` or `steeringClampRatio: 1.5` is applied
- **THEN** the system throws a validation error and leaves the stored profile unchanged

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** `updateHubParameters("hub-1", { setId: "other-set" })` is called with a `setId` differing from the stored `setId`
- **THEN** `tireDiameterMm`, `steeringClampRatio`, and `defaultBrakeIntensity` reset to the selected vehicle's stock defaults and `calibration` resets to `{ leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 }`

### Requirement: Tire diameter changes reset speed correction
When the effective tire diameter changes without a preset switch, the system SHALL reset `kCal` to `1.0` in the same update, preserve steering calibration, and invalidate any active or completed speed calibration run started for the prior diameter so saving that run is rejected until a new run completes for the updated diameter.

#### Scenario: Changing tire diameter clears the previous speed correction
- **WHEN** a hub with a saved non-default `kCal` receives a different `tireDiameterMm` without switching presets
- **THEN** the new diameter and `kCal: 1.0` are persisted together, and the existing steering limits and center are preserved

#### Scenario: Diameter change during speed calibration prevents saving stale correction
- **WHEN** a hub's `tireDiameterMm` is updated after a speed calibration run was started for the previous diameter and a save is attempted for that run
- **THEN** the new diameter and `kCal: 1.0` remain persisted and saving the stale calibration run is rejected

### Requirement: Remembered hubs registry management
The system SHALL provide `listRememberedHubs()` (sorted by `lastConnectedAt` descending, ignoring corrupt entries), `resetHubCalibration(hubId)` (restoring stock vehicle defaults, clearing calibration, preserving `name` and `ledColor`, and invalidating any active or completed speed calibration run even if `tireDiameterMm` is unchanged), and `forgetHub(hubId)` (deleting the hub from storage).

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** multiple hubs exist in storage with distinct `lastConnectedAt` timestamps alongside a corrupt entry
- **THEN** `listRememberedHubs()` returns only valid `HubProfile` objects ordered from newest to oldest `lastConnectedAt`

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** `resetHubCalibration("hub-1")` is called
- **THEN** `tireDiameterMm`, `steeringClampRatio`, and `defaultBrakeIntensity` revert to stock defaults and `calibration` clears, while `name` and `ledColor` remain unchanged

#### Scenario: Reset calibration invalidates pending speed run even when diameter is unchanged
- **WHEN** a speed calibration run completes on stock `tireDiameterMm`, `resetHubCalibration("hub-1")` runs (keeping the same `tireDiameterMm`), and `saveSpeedCal()` is attempted
- **THEN** saving the stale run's `kCal` is rejected until a new speed calibration run completes

#### Scenario: Forget hub removes stored profile
- **WHEN** `forgetHub("hub-1")` is called
- **THEN** the hub no longer appears in `listRememberedHubs()`
