# hub-profiles Specification

## Purpose

Manages per-hub persistent configuration in browser `localStorage`, combining official vehicle preset defaults, empirical steering and speed calibration values, and user parameter overrides across sessions.

## Requirements

### Requirement: Per-hub profile creation and retrieval
`getOrCreateHubProfile(hubId, hubName, legoSetId?)` SHALL serialize under the per-hub lock (`navigator.locks` across tabs; single-context mutex otherwise) and return an existing `HubProfile` (updating `lastConnectedAt`, preserving `name`, tuning, calibration) or create one from `getVehicleProfile(legoSetId)`, `hubName`, a random named `ledColor` from `HUB_LED_COLORS`, and uncalibrated defaults. Steering requires fresh session homing rather than reusing prior-power-cycle `POS` limits.

#### Scenario: Unknown hub is seeded from default vehicle profile
- **WHEN** `getOrCreateHubProfile("hub-1", "Buggy Hub")` is called for an unstored `hubId`
- **THEN** a new `HubProfile` is created and persisted with `legoSetId: "42124"`, `name: "Buggy Hub"`, a `ledColor` that is one of `pink`, `purple`, `blue`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `red`, `white`, stock `42124` tuning defaults, and `calibration` `{ leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 }`

#### Scenario: Reconnecting hub preserves custom nickname and tuning
- **WHEN** `getOrCreateHubProfile("hub-1", "Technic Hub")` is called for a hub whose stored `name` is `"My Buggy"`
- **THEN** the returned profile preserves `name: "My Buggy"`, tuning, `kCal`, and stored calibration metadata while updating `lastConnectedAt` (requiring fresh session steering homing before steering commands apply)

#### Scenario: Storage unavailable or corrupt falls back gracefully
- **WHEN** `localStorage` throws or contains malformed JSON for a `hubId`
- **THEN** malformed entries re-seed a valid profile without crashing; when `localStorage` is unavailable, profiles are strictly tab-local in-memory only (no cross-tab persistence or cross-tab atomic epoch enforcement), while `BroadcastChannel` (when supported) still provides best-effort invalidation of active calibrations across open tabs (or strictly single-tab epoch tracking if unavailable)

### Requirement: Calibration persistence
When `saveHubCalibration(hubId, patch, expectedEpoch?)` runs, it SHALL serialize under the per-hub lock (`navigator.locks` across tabs; single-context mutex otherwise), reject if `expectedEpoch` differs from current epoch, merge `patch`, and validate finite `kCal > 0` plus steering fields being either all `null` or all finite with `leftLimit < rightLimit` and `leftLimit <= centerPos <= rightLimit`; invalid/missing hubs throw without persisting.

#### Scenario: Saving steering and speed calibration merges fields
- **WHEN** `saveHubCalibration("hub-1", { leftLimit: -90, rightLimit: 90, centerPos: 0 })` is followed by `saveHubCalibration("hub-1", { kCal: 1.08 })`
- **THEN** the persisted profile retains both the steering limits/center and `kCal: 1.08`

#### Scenario: Speed calibration saves on a fresh profile with null steering limits
- **WHEN** `saveHubCalibration("hub-1", { kCal: 1.05 })` is called on a fresh profile whose `leftLimit`, `rightLimit`, and `centerPos` are all `null`
- **THEN** validation succeeds, `kCal: 1.05` is persisted, and the steering limits remain `null`

#### Scenario: Non-finite kCal is rejected
- **WHEN** `saveHubCalibration("hub-1", { kCal: Infinity })` or `{ kCal: NaN }` is called
- **THEN** the system throws a validation error and leaves the stored profile unchanged

#### Scenario: Invalid steering calibration range is rejected
- **WHEN** `saveHubCalibration("hub-1", { leftLimit: -90, rightLimit: 90, centerPos: 500 })` or a partial patch `{ leftLimit: 100 }` against stored `(-90, 90, 0)` is called
- **THEN** the system throws a validation error and leaves the stored calibration unchanged

#### Scenario: Saving calibration for unknown hub rejects
- **WHEN** `saveHubCalibration("missing-hub", { kCal: 1.0 })` is called
- **THEN** the system throws an error indicating the hub was not found

### Requirement: User parameter overrides and preset switching
When `updateHubParameters(hubId, patch)` is called, the system SHALL validate and persist changes to `name` (non-empty trimmed), `ledColor` (one of the named `HUB_LED_COLORS`), `legoSetId`, `tireDiameterMm` (a finite number greater than zero), `steeringClampRatio` (`(0, 1]`), and `defaultBrakeIntensity` (`[0, 1]`); if `legoSetId` changes to a different vehicle profile, it SHALL reset stock tuning defaults (unless specified in the same patch) and clear calibration.

#### Scenario: Valid parameter overrides are persisted
- **WHEN** `updateHubParameters("hub-1", { name: "Desert Racer", tireDiameterMm: 81.6, defaultBrakeIntensity: 0.8 })` is called
- **THEN** the updated values are persisted in storage and returned on subsequent reads

#### Scenario: Invalid parameters are rejected without partial write
- **WHEN** `updateHubParameters("hub-1", { name: "   ", tireDiameterMm: -10 })` or a patch containing `tireDiameterMm: Infinity`, `steeringClampRatio: 1.5`, or an unknown `ledColor` such as `"magenta"` or `5` is applied
- **THEN** the system throws a validation error and leaves the stored profile unchanged

#### Scenario: Changing vehicle preset resets stock tuning and calibration
- **WHEN** `updateHubParameters("hub-1", { legoSetId: "other-set" })` is called with a `legoSetId` differing from the stored `legoSetId`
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
The system SHALL provide `listRememberedHubs()` (newest `lastConnectedAt` first), `resetHubCalibration(hubId)` (stock defaults, clear calibration, keep `name`/`ledColor`), and `forgetHub(hubId)`. Reset, forget, and preset/diameter updates SHALL rotate a `crypto.randomUUID()` epoch under the per-hub lock and broadcast it via `BroadcastChannel` (best-effort across tabs without `localStorage`, or single-tab if both are unavailable).

#### Scenario: Remembered hubs list is sorted most-recent first
- **WHEN** multiple hubs exist in storage with distinct `lastConnectedAt` timestamps alongside a corrupt entry
- **THEN** `listRememberedHubs()` returns only valid `HubProfile` objects ordered from newest to oldest `lastConnectedAt`

#### Scenario: Reset calibration preserves identity and clears tuning
- **WHEN** `resetHubCalibration("hub-1")` is called
- **THEN** `tireDiameterMm`, `steeringClampRatio`, and `defaultBrakeIntensity` revert to stock defaults and `calibration` clears, while `name` and `ledColor` remain unchanged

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

### Requirement: Legacy numeric LED color migration
When a stored profile is read, a legacy integer `ledColor` in `1..10` SHALL be mapped to its LEGO preset name in LWP order (`1` pink, `2` purple, `3` blue, `4` light-blue, `5` cyan, `6` green, `7` yellow, `8` orange, `9` red, `10` white). A color name in `HUB_LED_COLORS` SHALL be accepted as a valid stored `ledColor` without conversion. For both forms, the rest of the profile, including calibration, is preserved. Any `ledColor` outside these two forms makes the profile invalid.

#### Scenario: Legacy numeric profile keeps its calibration
- **WHEN** storage holds a profile for `"hub-1"` with `ledColor: 9`, `kCal: 1.08`, and valid steering limits, and `getOrCreateHubProfile("hub-1", "Technic Hub")` is called
- **THEN** the returned and persisted profile has `ledColor: "red"`, `kCal: 1.08`, and the original steering limits

#### Scenario: Out-of-range legacy value is treated as corrupt
- **WHEN** storage holds a profile with `ledColor: 0` or `ledColor: 11`
- **THEN** the profile is treated as malformed and excluded from `listRememberedHubs()`
