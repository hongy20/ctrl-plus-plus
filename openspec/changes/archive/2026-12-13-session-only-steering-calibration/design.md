# Design

## Context

See `proposal.md` for motivation. Currently:
- `HubCalibration` in `src/core/contracts.ts` stores `{ leftLimit, rightLimit, centerPos, kCal }` inside `localStorage` via `src/core/storage.ts`.
- `VehicleDriver` (`src/driver/vehicle-driver.ts`) resets `this.steeringReady = false` and `this.lastSteeringCalResult = null` on every `connect()` (lines 295–296) and never restores `leftLimit`/`rightLimit`/`centerPos` from prior connections, yet `runSteeringCalibrationFlow()` (`src/driver/calibration.ts`) still writes them into `localStorage` via `commitHubCalibration()`.
- Active change `openspec/changes/battery-curves-and-estop-guard` also modifies `hub-profiles` (adding `batteryType`) and references stored steering calibration in its delta spec/design.

## Goals / Non-Goals

**Goals:**
- Keep `SteeringCalibrationLimits` (`leftLimit`, `rightLimit`, `centerPos`) purely in `VehicleDriver` session memory and remove steering fields from `HubCalibration` and `localStorage`.
- Strip any legacy persisted `leftLimit`/`rightLimit`/`centerPos` fields (alongside obsolete `steeringClampRatio`/`defaultBrakeIntensity`) cleanly on profile read, even if those legacy steering fields held invalid values.
- Distinguish full calibration invalidation (`resetHubCalibration`, `forgetHub`, vehicle preset change) from speed-only invalidation (`tireDiameterMm` change) across both same-tab and cross-tab calibration epoch listeners so changing tire diameter keeps completed session steering ready while still aborting in-flight steering or speed runs.

**Non-Goals:**
- Changing the steering homing algorithm, straight-roll trim math, or `100%` steering span mapping.
- Changing how `kCal` is persisted or how `SpeedCalibrationSession` validates speed runs.

## Decisions

1. **Contracts (`src/core/contracts.ts`):**
   - Narrow `HubCalibration` to `{ kCal: number }` (keeping `HubCalibrationPatch = Partial<HubCalibration>`).
   - Export `SteeringCalibrationLimits`:
     ```ts
     export interface SteeringCalibrationLimits {
       leftLimit: number;
       rightLimit: number;
       centerPos: number;
     }
     ```
   - Update `SteeringCalibrationResult` to return `{ leftLimit: number; rightLimit: number; mode: SteeringCalibrationMode; rawCenterPos: number; finalCenterPos: number; measuredYawDeltaDeg: number | null; attempts: number }` (removing `profile: HubProfile` since steering calibration no longer mutates or returns `HubProfile`).

2. **Storage schema, legacy stripping, and scoped epochs (`src/core/storage.ts`):**
   - Simplify `validateCalibration(cal)` to verify only `isFinitePositive(cal.kCal)`.
   - Update `cloneProfile(profile)` to construct `calibration: { kCal: profile.calibration.kCal }` explicitly (never spreading unknown keys inside `calibration`), and update `getOrCreateHubProfile()`, `updateHubParameters()`, and `resetHubCalibration()` to seed/reset `calibration: { kCal: 1.0 }`.
   - Any legacy stored JSON containing `steeringClampRatio`, `defaultBrakeIntensity`, or `calibration.{leftLimit, rightLimit, centerPos}` (valid or malformed) passes `isValidHubProfile()` as long as `kCal` and required identity fields are valid, and `cloneProfile()` strips all obsolete fields.
   - Add `export type CalibrationEpochScope = 'full' | 'speed';` encoded in stored epoch tokens as `${scope}:${uuid}`:
     - `rotateHubCalibrationEpoch(hubId, 'full')` on `resetHubCalibration()`, `forgetHub()`, and `legoSetId` preset switches in `updateHubParameters()`.
     - `rotateHubCalibrationEpoch(hubId, 'speed')` when only `tireDiameterMm` changes (`!presetChanged && diameterChanged`) in `updateHubParameters()`.
     - `parseEpochScope(token)` returns `'speed'` if `token.startsWith('speed:')`, otherwise `'full'` (treating legacy bare UUIDs as `'full'`).
     - Pass `(hubId, epoch, scope)` to `onHubCalibrationEpochChange` listeners (including `BroadcastChannel` messages and `storage` events), remaining backwards-compatible with 2-parameter listeners.
   - Export `hasStoredHubProfile(hubId)` (or expose `verifySessionCalibrationCommit(hubId, expectedEpoch, fn)` wrapping `withHubLock`) so `runSteeringCalibrationFlow()` can atomically check `getHubCalibrationEpoch(hubId) === expectedEpoch`, profile existence, and `beforeCommit()` under `withHubLock` without performing any profile write.

3. **Session-only steering calibration (`src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`):**
   - Update `SteeringCalibrationContext.onCommitted` to `(limits: SteeringCalibrationLimits) => void`.
   - In `runSteeringCalibrationFlow()`:
     - Validate `leftLimit < rightLimit` and `rightLimit - leftLimit >= MIN_STEER_SPAN_DEG`.
     - Any epoch rotation (`'full'` or `'speed'`) during an active `runSteeringCalibrationFlow()` still aborts the in-flight run (`triggerAbort`), because changing tire diameter invalidates roll-trim distance.
     - Atomically verify `expectedEpoch`, profile existence, `ctx.beforeCommit?.()`, and invoke `ctx.onCommitted({ leftLimit, rightLimit, centerPos })` inside `withHubLock(ctx.hubId, ...)`, without writing to `localStorage`.
   - In `VehicleDriver`:
     - Replace `private steeringReady = false;` with `private sessionSteering: SteeringCalibrationLimits | null = null;` and implement `isSteeringReady()` as `this.sessionSteering !== null`.
     - `setSteering()` and `startSpeedCalibration()` read bounds/center directly from `this.sessionSteering`.
     - `getLastSteeringCalibrationResult()` returns a shallow copy of `this.lastSteeringCalResult` without nested `profile`.
     - Reset `this.sessionSteering = null` and `this.lastSteeringCalResult = null` on `connect()`, `handleUnexpectedDisconnect()`, `scope === 'full'` epoch change, and in `refreshHubProfile()` if the profile no longer exists or `legoSetId` changed.
     - On `scope === 'speed'` epoch change: refresh `this.hubProfile`, abort `this.speedCal`, and abort an in-flight `CALIBRATING` run (`wasCalibrating`), while preserving an already-completed `this.sessionSteering` and `this.lastSteeringCalResult`.

4. **Reconciling `openspec/specs/` and active change `battery-curves-and-estop-guard`:**
   - During apply/sync, update `openspec/specs/hub-profiles/spec.md` `## Purpose` to remove `"steering and"` (`...official LEGO vehicle defaults, speed calibration results...`).
   - Reconcile `openspec/changes/battery-curves-and-estop-guard/specs/hub-profiles/spec.md` and `design.md` so its `hub-profiles` delta aligns with session-only steering calibration and `HubCalibration = { kCal }`.

## Risks / Trade-offs

- **[Callers inspecting `SteeringCalibrationResult.profile`]** → `BenchApp` and `VehicleSession` read only `mode`, `rawCenterPos`, `finalCenterPos`, `measuredYawDeltaDeg`, and `attempts`; updating `SteeringCalibrationResult` affects only unit/integration tests and cleanly reflects that steering calibration no longer modifies `HubProfile`.
- **[Old browser `localStorage` entries holding `leftLimit`/`rightLimit`/`centerPos`]** → `cloneProfile()` strips them automatically on read while keeping `kCal`, `tireDiameterMm`, `ledColor`, `legoSetId`, and `name` intact.
