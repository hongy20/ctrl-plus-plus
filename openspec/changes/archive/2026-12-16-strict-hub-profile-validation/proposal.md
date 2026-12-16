# Proposal

## Why

Maintaining per-version legacy migrations (converting numeric LED color indices, stripping obsolete tuning and persisted steering fields, and adding field-default migrations such as `batteryType`) adds ongoing complexity to profile storage for small, easily re-seeded browser profiles. Strictly validating stored hub profiles against the current schema and automatically deleting non-conforming entries on load eliminates legacy migration debt and keeps future schema evolution simple.

## What Changes

- **BREAKING** Add strict stored hub profile validation with automatic deletion on any load path (`readStoredProfile()` called by `getOrCreateHubProfile()`, `listRememberedHubs()`, `updateHubParameters()`, `saveHubCalibration()`, `commitHubCalibration()`, `verifyHubCalibrationCommit()`, and `resetHubCalibration()`): any unparseable entry or record whose structure, exact property set (top-level and nested `calibration`), data types, value validity, or stored `hubId` vs. storage key does not match the current `HubProfile` definition is immediately deleted from persistent storage and any in-memory fallback.
- **BREAKING** Remove legacy numeric LED color (`1..10`) migration and obsolete field stripping (`steeringClampRatio`, `defaultBrakeIntensity`, `calibration.{leftLimit,rightLimit,centerPos}`) from `hub-profiles` and `src/core/storage.ts`.
- Update connect and remembered-hubs behaviors so non-conforming entries are deleted before re-seeding on connect, deleted and omitted when listing remembered hubs, and deleted and rejected as hub-not-found on update, calibration save/verification, or reset.
- Reconcile active change `openspec/changes/battery-curves-and-estop-guard` to remove `Legacy profile battery type migration` so profiles missing or holding an invalid `batteryType` follow the same delete-on-load behavior.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `hub-profiles`: Enforce strict current-schema validation with immediate delete-on-load across persistent storage and in-memory fallback, and remove legacy numeric LED color migration and obsolete field stripping.

## Impact

- **Code & Tests:** `src/core/storage.ts`, `src/core/storage.test.ts`, `src/__integration__/driver-lifecycle.test.ts`.
- **Specs & Active Changes:** Updates `openspec/specs/hub-profiles/spec.md` on archive; reconciles `openspec/changes/battery-curves-and-estop-guard/{proposal.md,specs/hub-profiles/spec.md,design.md,tasks.md}`.
