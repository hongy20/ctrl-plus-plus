# Tasks

## 1. Strict Storage Validation & Delete-on-Load

- [x] 1.1 Update `src/core/storage.ts`: remove `normalizeStoredLedColor()`, add `HUB_PROFILE_KEYS`, `HUB_CALIBRATION_KEYS`, `isPlainObject()`, and `hasExactKeys()`, enforce strict exact-key/type/value/`hubId`-match validation in `isValidHubProfile()`, check `raw === null` (not `!raw`) and call `removeRaw(key, memoryProfiles)` on any unparseable or non-conforming entry in `readStoredProfile()`, and rotate an existing `'full'` calibration epoch in `getOrCreateHubProfile()` when a previously stored invalid entry is purged and re-seeded. Verify with `npm run lint`.
- [x] 1.2 Update `src/core/storage.test.ts`: replace legacy migration/obsolete-stripping tests with unit tests covering all strict-validation and delete-on-load scenarios (malformed JSON, empty string, non-object JSON, legacy numeric `ledColor`, wrong types, missing required fields, extra/obsolete top-level and nested `calibration` fields, invalid values, `hubId`/key mismatch, delete-and-omit in `listRememberedHubs()`, delete-and-reseed + pre-existing epoch invalidation in `getOrCreateHubProfile()`, delete-and-reject as not-found in `updateHubParameters()`/`saveHubCalibration()`/`commitHubCalibration()`/`verifyHubCalibrationCommit()`/`resetHubCalibration()`, and in-memory fallback deletion when `localStorage` throws). Verify with `npx vitest run src/core/storage.test.ts`.

## 2. Integration Regressions & Full Verification

- [x] 2.1 Update `src/__integration__/driver-lifecycle.test.ts`: replace the legacy-LED migration and obsolete-field stripping assertions with regression scenarios verifying that connecting to a hub with a legacy or non-conforming stored profile deletes the old entry and seeds a clean default profile (sending a valid named preset LED command, `kCal: 1.0`, uncalibrated steering) while keeping scoped tire-diameter vs. session-steering calibration lifecycle checks intact. Verify with `openspec validate --all --strict && npm run lint && npm test && npm run build`.

## Workflow follow-up

- Review the proposal and run `openspec-apply-change` for `strict-hub-profile-validation`.
- Once implemented and verified, archive `strict-hub-profile-validation` with `openspec-archive-change` so the updated `hub-profiles` spec merges into `openspec/specs/hub-profiles/spec.md`.
