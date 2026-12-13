# Proposal

## Why

LEGO hub motor relative positions reset on power-off and mechanical linkages can shift between runs, so fresh steering calibration is already required on every connection and stored steering limits and center are never reused across reconnects. Persisting them in remembered hub profiles stores dead data, adds unnecessary merge/validation logic, and creates confusing overlap with obsolete steering-limit fields.

## What Changes

- Keep steering calibration limits and center purely in current-session driver memory (`VehicleDriver`) instead of persisting them in remembered hub profiles.
- Narrow persisted hub calibration in `HubProfile` to speed correction (`kCal`) while ignoring and stripping legacy persisted steering limits/center alongside obsolete steering-limit ratio and default-braking-intensity fields when reading stored profiles.
- Preserve same-tab and cross-tab stale-run invalidation via scoped calibration epochs: calibration reset, forgetting a hub, and switching vehicle presets clear session steering calibration and abort in-flight calibration runs, whereas changing tire diameter alone resets speed correction and invalidates speed runs (plus any in-flight steering trim run) while preserving an already-completed session steering calibration.
- Update `hub-profiles`, `vehicle-calibration`, and `vehicle-driver` specifications and reconcile the active `battery-curves-and-estop-guard` change.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `hub-profiles`: Persist only speed correction in hub profiles, strip legacy persisted steering limits/center alongside obsolete tuning fields on read, and use scoped invalidation across reset, deletion, preset switch, and tire diameter changes.
- `vehicle-calibration`: Apply calibrated steering limits and center for the current session without persisting them to stored hub profiles.
- `vehicle-driver`: Clarify that reconnected hubs start uncalibrated for steering in session memory without relying on previously saved steering limits.

## Impact

- **Code & Tests:** `src/core/contracts.ts`, `src/core/storage.ts`, `src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`, unit tests (`src/core/storage.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`), and integration tests (`src/__integration__/driver-lifecycle.test.ts`).
- **Specs & Active Changes:** Updates `openspec/specs/{hub-profiles,vehicle-calibration,vehicle-driver}/spec.md` on archive and reconciles `openspec/changes/battery-curves-and-estop-guard/specs/hub-profiles/spec.md` and `design.md`.
