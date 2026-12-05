# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Legacy numeric LED color migration
When a stored profile is read, a legacy integer `ledColor` in `1..10` SHALL be mapped to its LEGO preset name in LWP order (`1` pink, `2` purple, `3` blue, `4` light-blue, `5` cyan, `6` green, `7` yellow, `8` orange, `9` red, `10` white). A color name in `HUB_LED_COLORS` SHALL be accepted as a valid stored `ledColor` without conversion. For both forms, the rest of the profile, including calibration, is preserved. Any `ledColor` outside these two forms makes the profile invalid.

#### Scenario: Legacy numeric profile keeps its calibration
- **WHEN** storage holds a profile for `"hub-1"` with `ledColor: 9`, `kCal: 1.08`, and valid steering limits, and `getOrCreateHubProfile("hub-1", "Technic Hub")` is called
- **THEN** the returned and persisted profile has `ledColor: "red"`, `kCal: 1.08`, and the original steering limits

#### Scenario: Out-of-range legacy value is treated as corrupt
- **WHEN** storage holds a profile with `ledColor: 0` or `ledColor: 11`
- **THEN** the profile is treated as malformed and excluded from `listRememberedHubs()`
