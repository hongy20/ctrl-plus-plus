# Design

## Context

`Ctrl++` is a 100% client-side TypeScript/React PWA controlling stock LEGO Powered Up / Control+ BLE hubs via Web Bluetooth (`navigator.bluetooth`). The existing `src/` tree has reliability defects and spec contradictions; we are wiping `src/` and legacy application tests while keeping the Vite + TypeScript + Tailwind + PWA + GitHub Pages infrastructure. See `proposal.md` for the motivation and capability breakdown.

## Glossary

- **BLE**: Bluetooth Low Energy wireless link between the browser and the LEGO Hub.
- **GATT**: Generic Attribute Profile — BLE's standard connection and data read/write channel (e.g., "GATT write" = sending a BLE packet to the Hub; `gattserverdisconnected` is the browser's BLE disconnect event).
- **LWP**: LEGO Wireless Protocol v3 binary message format used by Powered Up / Control+ hubs.
- **POS**: Hub Mode `0x02` relative motor encoder angle in degrees, which resets to `0` whenever the hub powers off.
- **Steering Homing / Calibration**: Sweeping steering left/right to physical stops each BLE session to find center and mark `isSteeringReady()` true.
- **`kCal`**: Empirical speed correction multiplier measured from the 1 m floor run to compensate for tire squash and floor slip.

## Goals / Non-Goals

**Goals:**
- Replace the tangled legacy `src/` implementation with clean, modular TypeScript layers (`core/`, `lwp/`, `driver/`) with no circular dependencies and cohesive, responsibility-based modules enforced via ESLint layer import boundaries (without arbitrary line-count caps).
- Resolve every hardware/protocol conflict discovered during the spec audit before any UI code is written.
- Enforce >= 80% test coverage via `@vitest/coverage-v8` while removing arbitrary documentation line-count caps.

**Non-Goals:**
- Rebuilding React UI components, views, or mobile touch/tilt handlers (covered by the follow-up `mobile-cockpit-ui` change).
- Supporting non-LEGO BLE protocols, backend servers, or persistent hub firmware writes.

## Architecture & Module Layout

```text
src/
├── core/
│   ├── contracts.ts      # DriverState, HubLedColor, VehicleProfile, HubProfile, HubAdapter
│   ├── constants.ts      # Canonical tuning constants exported by name
│   ├── catalog.ts        # Read-only official LEGO vehicle catalog (42124 baseline)
│   └── storage.ts        # localStorage CRUD + validation + in-memory fallback
├── lwp/
│   ├── codec.ts          # Pure LWP v3 packet encoders/decoders + volatile-only guard
│   └── adapter.ts        # WebBleHubAdapter (serialized GATT writes, rollback)
└── driver/
    ├── telemetry.ts      # LWP packet dispatch, port velocity/EMA, battery/temp state
    ├── watchdog.ts       # WatchdogTimer, HeartbeatPoller, AbortRegistry
    ├── calibration.ts    # Steering stall auto-homing & 2-step 1m speed cal (+ cancel)
    ├── braking.ts        # Progressive deceleration ramp & electrical brake transitions
    └── vehicle-driver.ts # State machine coordinator & public API
```

## Decisions

1. **Heartbeat Polling vs. Delta-Driven LWP Watchdog**
   - *Decision*: Poll the active port via `PortValueRequest` (`0x21`) at `WATCHDOG_POLL_HZ` (`5` Hz / 200 ms) with `WATCHDOG_TIMEOUT_MS = 1000`, instead of relying on delta-only `0x45` notifications with a 200 ms timeout.
   - *Rationale*: LEGO LWP `0x45` notifications stop firing when a motor stalls against a mechanical steering stop (`STALL_HOLD_MS = 250`). A 200 ms timeout guarantees false `EMERGENCY_STOP` during normal steering calibration and suffers from Android WebBLE jitter.
   - *Alternative*: Disable the watchdog during calibration—rejected because a stalled/disconnected BLE link during motor drive still needs bounded supervision.

2. **Emergency Stop Actuation: Electrical Brake Drive + Coast Steer**
   - *Decision*: `emergencyStop()` sends `StartPower(drivePort, 127)` (LWP unregulated electrical **BRAKE**, motor leads shorted—not active `StartSpeed(0)` `HOLD POSITION`) on drive and `StartPower(steerPort, 0)` (coast/float) on steering.
   - *Rationale*: `StartPower(0)` on drive lets a fast car roll freely into obstacles, while `StartPower(127)` on steering locks gears against mechanical stops, and `StartSpeed(0)` PID position hold fights external pushes on a stopped car. Splitting electrical brake on drive (`127`) and coast on steer (`0`) stops the car fast without gear strain.

3. **Explicit Uncalibrated & Session-Calibrated Steering Guard**
   - *Decision*: `setSteering(angleNorm)` rejects unless `isSteeringReady()` is `true` in the active connection session and `leftLimit`, `rightLimit`, and `centerPos` are non-null (`isSteeringReady()` resets to `false` on every `connect()`/`disconnect()` and on `resetHubCalibration()` / preset change), rather than silently guessing `[-100, +100]` or trusting `POS` coordinates across hub power cycles.
   - *Rationale*: LEGO Control+ `POS` (Mode `0x02`, used by `GoToAbsolutePosition`) starts from `0` at whatever angle the steering motor rests when the hub powers on, and assembly gear meshing shifts limits; trusting prior-power-cycle `POS` limits can drive the rack into hard stops. Session homing takes ~1 second and guarantees exact physical alignment.

4. **Derived Speed Calibration Target & Physics Model**
   - *Decision*: Parameterize `driveGearRatio` (`28 / 12` for `42124`) and `motorMaxRpm` (`380` RPM for `42124`) on `VehicleProfile`, computing `targetDeg = Math.round((SPEED_CAL_TARGET_METERS / circumferenceM) * 360 * driveGearRatio)` (`~3734°` on `42124`'s `71.6` mm wheels) and `maxSpeedMps = ((motorMaxRpm / 60) / driveGearRatio) * circumferenceM * kCal` (with `kCal` absorbing tire squash and floor slip).
   - *Rationale*: Incorporating drivetrain reduction ensures the calibration run physically travels `~1.0` m on the floor across geared LEGO sets and aligns speed telemetry with real wheel speed.

5. **Clean Disconnect Transition to `DISCONNECTED`**
   - *Decision*: Explicit `disconnect()` while connected latches the disconnecting interlock, sends drive electrical brake (`127`) + steer coast (`0`) (bounded by `GATT_WRITE_TIMEOUT_MS`, ignoring link errors), and when moving (`|speed| >= HOLD_BRAKE_SPEED_MPS`) and the brake write succeeds, holds GATT open under the interlock until speed drops below `HOLD_BRAKE_SPEED_MPS` (capped at `WATCHDOG_TIMEOUT_MS` or link loss) before closing GATT and entering `DISCONNECTED`; unexpected `gattserverdisconnected` transitions directly to `DISCONNECTED` (setting `unexpectedDisconnect` when triggered mid-drive/calibration) instead of trapping the driver in `EMERGENCY_STOP` while disconnected.
   - *Rationale*: Holding GATT open until stopped prevents `TechnicHub 88012` from prematurely releasing electrical brake into a free coast on immediate GATT closure, whereas on unexpected link loss the browser cannot transmit any command anyway and `TechnicHub 88012` LWP v3 firmware cuts motor outputs on link-loss timeout. Landing in `DISCONNECTED` allows immediate reconnection with an alert; physical bench testing on `42124` (`TechnicHub 88012`) during implementation MUST verify both: (a) out-of-range BLE link loss stops all motor outputs within `<= 2000` ms (failing if output persists past `2000` ms), applying the same `<= 2000` ms criterion to any future hub model added to `vehicle-catalog`, and (b) explicit `disconnect()` at driving speed stops the vehicle actively with stopping distance matching held electrical braking (not early coasting).

6. **Low-Battery Cutoff Latch**
   - *Decision*: Battery `< LOW_BATTERY_CUTOFF_PCT` (`10%`) enters `EMERGENCY_STOP` and blocks `resetEmergencyStop()` until battery recovers `>= 10%` or the hub disconnects.

7. **Calibration Reset Epoch Tracking & Atomic Locking**
   - *Decision*: `storage.ts` maintains a per-hub calibration epoch token (`crypto.randomUUID()`) persisted in `localStorage` (`ctrlpp:epoch:<hubId>`, synced via `storage` event listener and `BroadcastChannel('ctrlpp:hub-epochs')` with single-tab in-memory fallback) that rotates on `resetHubCalibration()`, `forgetHub()`, and preset/diameter changes. Every hub profile read-modify-write and mutation (`getOrCreateHubProfile()`, `saveHubCalibration()`, `resetHubCalibration()`, `forgetHub()`, `updateHubParameters()`) plus `VehicleDriver`'s epoch-validation + save/homing commit serialize per hub via `navigator.locks.request('ctrlpp:hub:' + hubId, ...)` in browser sessions (where WebBLE + `navigator.locks` are always present).
   - *Rationale*: Cross-tab atomic epoch validation and persistence apply **only when `localStorage` and `navigator.locks` are both available** (unique random tokens in shared storage checked under `navigator.locks` serialize reconnect updates, resets, epoch checks, saves, and homing). When `localStorage` is unavailable, profiles are strictly tab-local in-memory only (no shared cross-tab state exists to enforce atomic epoch checks across tabs); `BroadcastChannel('ctrlpp:hub-epochs')` provides best-effort invalidation of active calibrations across open tabs rather than atomic cross-tab save rejection (and if `BroadcastChannel` is also unavailable, epoch tracking is strictly single-tab). When `navigator.locks` is unavailable (e.g., `jsdom` unit tests or non-WebBLE environments), operations serialize through an in-process per-hub async mutex scoped strictly to single-context execution—never pretending synchronous JS provides cross-tab `localStorage` atomicity.

8. **ESLint Layer & UI ↔ Driver Import Boundaries**
   - *Decision*: Enforce `no-restricted-imports` in `eslint.config.js` so UI files (`src/App.tsx`, `src/components/**`, `src/hooks/**`, `src/lifecycle/**`) only interact with vehicle hardware via `VehicleDriver` (`src/driver/vehicle-driver`), with `src/main.tsx` as the sole composition root wiring `WebBleHubAdapter` into `VehicleDriver`, and lower layers (`core/`, `lwp/`, `driver/`) unable to import upward.

## Risks / Trade-offs

- **Android Chrome WebBLE write contention** → Mitigated by strict promise-chained write serialization in `WebBleHubAdapter.send()`.
- **Steering calibration hanging if motor unplugged or detached** → Mitigated by `CALIBRATION_STALL_TIMEOUT_MS = 5000` and `MIN_STEER_SPAN_DEG = 20` validation.
- **Wiping `src/` temporarily leaves `index.html` without an entry script until `mobile-cockpit-ui` is applied** → Mitigated by keeping a minimal temporary `src/main.tsx` placeholder so `npm run lint`, `npm test`, and `npm run build` pass in Change 1, AND landing Change 1 + Change 2 onto a shared rewrite integration branch before merging to `main` (never merging Change 1's stub alone to `main`, preventing GitHub Pages from deploying the placeholder stub over the live app).

## Migration / Reset Notes

- Change 1 deletes legacy `src/` and app tests, removes `docs/`, updates `.github/workflows/ci-cd.yml` and `openspec/config.yaml`, and keeps a minimal `src/main.tsx` stub for local/PR verification. Do **not** merge Change 1 to `main` by itself; combine it with `mobile-cockpit-ui` on an integration branch (or gate `deploy` in `ci-cd.yml`) so GitHub Pages deploys only the full replacement cockpit UI.
