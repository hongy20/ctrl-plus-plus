# Design

## Context

See `proposal.md` for motivation and `specs/hub-profiles/spec.md` for behavioral requirements.

In `src/core/storage.ts`, `readStoredProfile(hubId)` currently:
- Migrates legacy integer `ledColor` values (`1..10`) to named preset strings via `normalizeStoredLedColor()`.
- Ignores unrecognized top-level or nested `calibration` properties (stripping them in `cloneProfile()` instead of rejecting the entry).
- Treats empty strings stored under `ctrlpp:hub:<id>` as absent (`if (!raw) return null;`) rather than corrupt entries to purge.
- Does not verify that `parsed.hubId === hubId` against the storage key being loaded.
- Returns `null` on invalid records without calling `removeRaw()`, leaving malformed or stale entries behind in `localStorage` or `memoryProfiles`.

Key project constraints:
- `eslint.config.js` enforces `no-restricted-syntax`, disallowing TypeScript `enum` declarations and explicit type annotations on `as const` variable declarations, and forbids `src/core/*` from importing higher layers.
- Active change `openspec/changes/battery-curves-and-estop-guard` adds `batteryType` to `HubProfile` and currently carries a `Legacy profile battery type migration` delta that must be reconciled to use strict validation and delete-on-load instead.

## Goals / Non-Goals

**Goals:**
- Enforce compile-time-checked exact-key strict validation of `HubProfile` and `HubCalibration` so any schema evolution (such as adding `batteryType`) forces the validator to stay in sync.
- Immediately delete unparseable or non-conforming entries from both `localStorage` and `memoryProfiles` on every profile load path.
- Remove `normalizeStoredLedColor()` and obsolete-field acceptance (`steeringClampRatio`, `defaultBrakeIntensity`, `calibration.{leftLimit,rightLimit,centerPos}`).
- Safely invalidate any pre-existing calibration epoch when `getOrCreateHubProfile()` deletes and re-seeds a previously stored invalid entry, without creating orphan epoch keys during passive listing.
- Reconcile `openspec/changes/battery-curves-and-estop-guard` planning artifacts with delete-on-load semantics.

**Non-Goals:**
- Changing the current `HubProfile` fields or contracts in this change.
- Restricting `legoSetId` to only currently known built-in catalog IDs; `legoSetId` continues to require a non-empty trimmed string, consistent with `vehicle-catalog` fallback to `42124` and existing `updateHubParameters()` tests.
- Altering session-only steering calibration or scoped `CalibrationEpochScope` (`'full'` vs. `'speed'`) invalidation behavior.

## Decisions

### 1. Compile-time-exhaustive key maps in `src/core/storage.ts`
- **Choice:** Define key lookup records typed against the contracts:
  ```ts
  const HUB_PROFILE_KEYS: Record<keyof HubProfile, true> = {
    hubId: true,
    name: true,
    legoSetId: true,
    ledColor: true,
    tireDiameterMm: true,
    calibration: true,
    lastConnectedAt: true,
  };

  const HUB_CALIBRATION_KEYS: Record<keyof HubCalibration, true> = {
    kCal: true,
  };
  ```
  Paired with helpers:
  - `isPlainObject(value: unknown): value is Record<string, unknown>`: `value !== null && typeof value === 'object' && !Array.isArray(value)`.
  - `hasExactKeys(obj: Record<string, unknown>, allowed: Record<string, true>): boolean`: checks `Object.keys(obj).length === Object.keys(allowed).length` and that every key satisfies `Object.prototype.hasOwnProperty.call(allowed, key)`.
- **Rationale:** Typing the records as `Record<keyof HubProfile, true>` and `Record<keyof HubCalibration, true>` (without `as const` so `eslint.config.js` `no-restricted-syntax` is satisfied) guarantees TypeScript compilation fails whenever a field is added to or removed from `HubProfile` or `HubCalibration` without updating strict storage validation. Using `Object.prototype.hasOwnProperty.call` also avoids prototype-pollution traps such as `__proto__` or `constructor`.
- **Alternatives considered:**
  - *Runtime schema library (e.g., Zod):* Rejected to avoid adding a runtime dependency for two small interfaces already enforced at compile time by TypeScript.
  - *Manual field checks without exact-key verification:* Rejected because extra/obsolete properties would silently pass through as before.

### 2. Strict `isValidHubProfile(value, expectedHubId)` and removal of `normalizeStoredLedColor()`
- **Choice:** Remove `normalizeStoredLedColor()` and enforce all structural, key, type, value, and identity checks inside `isValidHubProfile(value: unknown, expectedHubId: string): value is HubProfile`:
  - `isPlainObject(value)` and `hasExactKeys(value, HUB_PROFILE_KEYS)`.
  - `typeof value.hubId === 'string' && value.hubId === expectedHubId && value.hubId.trim().length > 0`.
  - `typeof value.name === 'string' && value.name.trim().length > 0`.
  - `typeof value.legoSetId === 'string' && value.legoSetId.trim().length > 0`.
  - `isHubLedColor(value.ledColor)` (strictly one of the 10 named strings in `HUB_LED_COLORS`; integers `1..10` fail).
  - `isFinitePositive(value.tireDiameterMm)`.
  - `typeof value.lastConnectedAt === 'number' && Number.isFinite(value.lastConnectedAt)`.
  - `isPlainObject(value.calibration) && hasExactKeys(value.calibration, HUB_CALIBRATION_KEYS) && isFinitePositive(value.calibration.kCal)`.
- **Alternatives considered:**
  - *Validating `legoSetId` against `OFFICIAL_VEHICLE_CATALOG`:* Rejected; `vehicle-catalog` intentionally falls back unknown set IDs to `42124`, and existing `updateHubParameters()` tests persist custom/placeholder set IDs like `'other-set'`.

### 3. Immediate deletion in `readStoredProfile(hubId)`
- **Choice:** In `readStoredProfile(hubId)`:
  - Compute `const key = `${PROFILE_KEY_PREFIX}${hubId}`;` and read `const raw = readRaw(key, memoryProfiles);`.
  - Use `if (raw === null) return null;` (instead of `if (!raw)`) so an empty string `""` stored under a hub key is treated as invalid JSON and purged rather than skipped.
  - Inside `try { const parsed: unknown = JSON.parse(raw); ... }`, if `isValidHubProfile(parsed, hubId)` is true, return `cloneProfile(parsed)`. Otherwise (or in `catch`), call `removeRaw(key, memoryProfiles)` and return `null`.
  - Note: Check `removeRaw()` behavior when `localStorage` is throwing—`removeRaw()` currently tries `storage.removeItem(key)` and falls through to `memoryMap.delete(key)` in `catch` (and also deletes from `memoryMap` on success), ensuring both `localStorage` and `memoryProfiles` are cleaned up when persistent storage is available or unavailable.
- **Rationale:** Every profile lookup in `src/core/storage.ts` (`getOrCreateHubProfile()`, `listRememberedHubs()`, `applyCalibrationCommit()`, `verifyHubCalibrationCommit()`, `updateHubParameters()`, and `resetHubCalibration()`) delegates to `readStoredProfile()`, so placing deletion there guarantees consistent delete-on-load behavior across all code paths without duplicate logic.

### 4. Calibration epoch handling on purge without re-entrancy or orphan keys
- **Choice:**
  - Do **not** call `rotateHubCalibrationEpoch()` inside `readStoredProfile()` or `listRememberedHubs()`. Calling it there would cause re-entrant listener execution (`VehicleDriver`'s `onHubCalibrationEpochChange` handler calls `listRememberedHubs()`) and would pollute storage with `ctrlpp:epoch:*` keys for arbitrary corrupt keys (e.g., `ctrlpp:hub:hub-broken`) that never had an active session or epoch.
  - Instead, in `getOrCreateHubProfile(hubId, hubName, legoSetId)`:
    1. Check `const profileKey = `${PROFILE_KEY_PREFIX}${normalizedId}`;` and `const hadStoredEntry = readRaw(profileKey, memoryProfiles) !== null;` before calling `readStoredProfile(normalizedId)`.
    2. If `existing` is found, update `lastConnectedAt`, ensure an epoch exists (`getHubCalibrationEpoch(normalizedId)`), persist, and return.
    3. If `existing` is `null` (unseen or purged): check `const hadExistingEpoch = readRaw(`${EPOCH_KEY_PREFIX}${normalizedId}`, memoryEpochs) !== null;`, write the newly seeded profile, and if `hadStoredEntry && hadExistingEpoch` call `rotateHubCalibrationEpoch(normalizedId, 'full')` (otherwise call `getHubCalibrationEpoch(normalizedId)`).
- **Rationale:** If an active session or another tab previously held an epoch for a hub whose profile later became corrupted, re-seeding on connect rotates that `'full'` epoch to invalidate stale runs; if no epoch existed (e.g., a stray legacy entry before first connect), a fresh initial epoch is created normally without extra broadcasts.
- **Alternatives considered:**
  - *Rotating the epoch inside `readStoredProfile()` on any deletion:* Rejected due to re-entrancy inside `VehicleDriver` epoch callbacks and creation of orphan `ctrlpp:epoch:*` keys during `listRememberedHubs()`.

### 5. Reconciling active change `battery-curves-and-estop-guard`
- **Choice:** Remove `Legacy profile battery type migration` from `openspec/changes/battery-curves-and-estop-guard/{proposal.md,specs/hub-profiles/spec.md,design.md,tasks.md}` and update its `hub-profiles` scenarios and tasks so profiles missing `batteryType` or storing an unsupported `batteryType` are deleted on load and re-seeded cleanly under strict validation.

## Risks / Trade-offs

- **[Existing browser `localStorage` entries using older formats are reset]** → Any user with legacy numeric `ledColor`, obsolete tuning/steering fields, or (once `battery-curves-and-estop-guard` lands) missing `batteryType` loses that hub's saved nickname, LED color, tire diameter, and `kCal` on first load and gets a freshly seeded default profile. *Mitigation:* Accepted intentionally per user decision; `HubProfile` is lightweight browser-local configuration that re-seeds automatically on connect without data-integrity risk.
- **[Existing legacy-migration unit and integration tests fail by design]** → Tests in `src/core/storage.test.ts` and `src/__integration__/driver-lifecycle.test.ts` that expect legacy LED `9 → 'red'` migration or stripping of `steeringClampRatio`/`leftLimit` must be updated in this change's tasks to assert deletion and re-seeding instead.
- **[Active change `battery-curves-and-estop-guard` overlap]** → Reconciled upfront in this change's planning phase; whichever change merges second only needs `HUB_PROFILE_KEYS` and `isValidHubProfile()` to include `batteryType`.
