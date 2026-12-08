# Spec Delta

## MODIFIED Requirements

### Requirement: Per-hub profile creation and retrieval
`getOrCreateHubProfile(hubId, hubName, legoSetId?)` SHALL serialize under the per-hub lock (`navigator.locks` across tabs; single-context mutex otherwise) and return an existing `HubProfile` (updating `lastConnectedAt`, preserving `name`, `batteryType`, tuning, calibration) or seed a new one from `getVehicleProfile(legoSetId)`, `hubName`, a random `ledColor` in `HUB_LED_COLORS`, `batteryType: 'alkaline'`, and uncalibrated defaults. Steering requires fresh session homing.

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** `getOrCreateHubProfile("hub-1", "Buggy Hub")` is called for an unstored `hubId`
- **THEN** a new `HubProfile` is created and persisted with `legoSetId: "42124"`, `name: "Buggy Hub"`, `batteryType: "alkaline"`, a `ledColor` that is one of `pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, `white`, stock `42124` tuning defaults, and `calibration` `{ leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 }`

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** `getOrCreateHubProfile("hub-1", "Technic Hub")` is called for a hub whose stored `name` is `"My Buggy"` and `batteryType` is `"nimh"`
- **THEN** the returned profile preserves `name: "My Buggy"`, `batteryType: "nimh"`, tuning, `kCal`, and stored calibration metadata while updating `lastConnectedAt` (requiring fresh session steering homing before steering commands apply)

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** `localStorage` throws or contains malformed JSON for a `hubId`
- **THEN** malformed entries re-seed a valid profile without crashing; when `localStorage` is unavailable, profiles are strictly tab-local in-memory only (no cross-tab persistence or cross-tab atomic epoch enforcement), while `BroadcastChannel` (when supported) still provides best-effort invalidation of active calibrations across open tabs (or strictly single-tab epoch tracking if unavailable)

### Requirement: User parameter overrides and preset switching
`updateHubParameters(hubId, patch)` SHALL validate and persist `name` (non-empty trimmed), `ledColor` (`HUB_LED_COLORS`), `batteryType` (`BATTERY_TYPES`), `legoSetId`, `tireDiameterMm` (finite `> 0`), `steeringClampRatio` (`(0, 1]`), and `defaultBrakeIntensity` (`[0, 1]`). Switching `legoSetId` SHALL reset stock tuning defaults (unless patched) and clear calibration while keeping `batteryType` unless overridden.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** `updateHubParameters("hub-1", { name: "Desert Racer", batteryType: "nimh", tireDiameterMm: 81.6, defaultBrakeIntensity: 0.8 })` is called
- **THEN** the updated values are persisted in storage and returned on subsequent reads without resetting steering calibration when `legoSetId` is unchanged

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** `updateHubParameters("hub-1", { name: "   ", tireDiameterMm: -10 })` or a patch containing `tireDiameterMm: Infinity`, `steeringClampRatio: 1.5`, an unknown `ledColor` such as `"magenta"` or `5`, or an unknown `batteryType` such as `"lipo"` is applied
- **THEN** the system throws a validation error and leaves the stored profile unchanged

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** `updateHubParameters("hub-1", { legoSetId: "other-set" })` is called with a `legoSetId` differing from the stored `legoSetId`
- **THEN** `tireDiameterMm`, `steeringClampRatio`, and `defaultBrakeIntensity` reset to the selected vehicle's stock defaults, `calibration` resets to `{ leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 }`, and `batteryType` is preserved unless specified in the patch

### Requirement: Remembered hubs registry management
The system SHALL provide `listRememberedHubs()` (newest `lastConnectedAt` first), `resetHubCalibration(hubId)` (stock defaults, clear calibration, keep `name`/`ledColor`/`batteryType`), and `forgetHub(hubId)`. Reset, forget, and preset/diameter updates SHALL rotate a `crypto.randomUUID()` epoch under the per-hub lock and broadcast it via `BroadcastChannel` (best-effort across tabs without `localStorage`, or single-tab if both are unavailable).

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** multiple hubs exist in storage with distinct `lastConnectedAt` timestamps alongside a corrupt entry
- **THEN** `listRememberedHubs()` returns only valid `HubProfile` objects ordered from newest to oldest `lastConnectedAt`

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** `resetHubCalibration("hub-1")` is called
- **THEN** `tireDiameterMm`, `steeringClampRatio`, and `defaultBrakeIntensity` revert to stock defaults and `calibration` clears, while `name`, `ledColor`, and `batteryType` remain unchanged

#### Scenario: Reset calibration invalidates pending speed run even when diameter is unchanged
- **WHEN** a speed calibration run completes on stock `tireDiameterMm`, `resetHubCalibration("hub-1")` runs (keeping the same `tireDiameterMm`), and `saveSpeedCalibration()` is attempted
- **THEN** saving the stale run's `kCal` is rejected until a new speed calibration run completes

#### Scenario: Forgetting a hub prevents a prior speed run from saving to a recreated profile
- **WHEN** a speed calibration run starts or completes for `"hub-1"`, `forgetHub("hub-1")` deletes the profile (even from another tab), a new profile is created under `"hub-1"`, and `saveSpeedCalibration()` is attempted for that old run
- **THEN** saving the stale run's `kCal` is rejected because the persisted calibration epoch advanced on deletion

#### Scenario: Profile reset or forget invalidates an active steering calibration run
- **WHEN** `resetHubCalibration("hub-1")`, `forgetHub("hub-1")`, or a preset change occurs while steering calibration is running
- **THEN** the calibration epoch advances so the stale steering run cannot persist old limits or mark steering as ready (`isSteeringReady()`)

#### Scenario: Forget hub removes stored profile
- **WHEN** `forgetHub("hub-1")` is called
- **THEN** the hub no longer appears in `listRememberedHubs()`

## ADDED Requirements

### Requirement: Legacy profile battery type migration
When a stored profile is read without a `batteryType` field, the system SHALL default `batteryType` to `'alkaline'` while preserving calibration and all other fields. If `batteryType` is present with a value outside `BATTERY_TYPES`, the stored profile SHALL be treated as malformed.

#### Scenario: Stored profile missing batteryType migrates to alkaline
- **WHEN** storage holds an otherwise valid profile for `"hub-1"` with no `batteryType` field and `kCal: 1.08`, and `getOrCreateHubProfile("hub-1", "Technic Hub")` is called
- **THEN** the returned and persisted profile has `batteryType: "alkaline"` and retains `kCal: 1.08` and its calibration

#### Scenario: Stored profile with invalid batteryType is treated as corrupt
- **WHEN** storage holds a profile with `batteryType: "lipo"`
- **THEN** the profile is treated as malformed and excluded from `listRememberedHubs()`
