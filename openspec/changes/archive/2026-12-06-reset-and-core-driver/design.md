# Design

## Context

`Ctrl++` is a 100% client-side TypeScript/React PWA controlling stock LEGO Powered Up / Control+ BLE hubs via Web Bluetooth (`navigator.bluetooth`). The legacy `src/` tree had reliability defects and spec contradictions; we wipe legacy `src/`, `tests/`, and `docs/` while keeping the Vite + TypeScript + Tailwind + PWA + GitHub Pages infrastructure, and provide a minimal functional `BenchApp` UI so physical `42124` hardware testing and PR merge to `main` can happen before `mobile-cockpit-ui`.

## Glossary

- **BLE**: Bluetooth Low Energy wireless link between the browser and the LEGO Hub.
- **GATT**: Generic Attribute Profile — BLE's standard connection and data read/write channel (e.g., "GATT write" = sending a BLE packet to the Hub; `gattserverdisconnected` is the browser's BLE disconnect event).
- **LWP**: LEGO Wireless Protocol v3 binary message format used by Powered Up / Control+ hubs.
- **POS**: Hub Mode `0x02` relative motor encoder angle in degrees, which resets to `0` whenever the hub powers off.
- **Steering Homing / Calibration**: Sweeping steering left/right to physical stops each BLE session to find center and mark `isSteeringReady()` true.
- **`kCal`**: Empirical speed correction multiplier measured from the 1 m floor run to compensate for tire squash and floor slip.

## Goals / Non-Goals

**Goals:**
- Build clean, modular TypeScript layers (`core/`, `lwp/`, `driver/`, `session/`, `bench/`) with cohesive, responsibility-based modules enforced via ESLint layer import boundaries (no arbitrary line-count caps).
- Resolve every hardware/protocol conflict discovered during the spec audit and expose a clean `VehicleSession` UI facade backed by a declarative `DRIVER_STATES` capability matrix and toggleable `DebugLogger`.
- Co-locate unit tests beside source modules (`src/**/*.test.{ts,tsx}`) and house cross-module integration tests in `src/__integration__/` (with mocks/replay helpers in `src/__testing__/`), enforcing `>= 80%` Vitest coverage across production code.

**Non-Goals:**
- Building the full two-thumb / Tilt mobile cockpit HUD (`mobile-cockpit-ui` replaces `src/bench/BenchApp.tsx` in the follow-up change).
- Supporting non-LEGO BLE protocols, backend servers, or persistent hub firmware writes.

## Architecture & Module Layout

```text
src/
├── core/
│   ├── contracts.ts        # DriverState, HubLedColor, VehicleProfile, HubProfile, HubAdapter
│   ├── constants.ts        # Canonical tuning constants exported by name
│   ├── catalog.ts          # Read-only official LEGO vehicle catalog (42124 baseline)
│   ├── storage.ts          # localStorage CRUD + validation + in-memory fallback + epoch lock
│   └── debug-logger.ts     # OFF-by-default TX/RX/cmd/state/err ring buffer & JSON trace export
├── lwp/
│   ├── codec.ts            # Pure LWP v3 packet encoders/decoders + volatile-only guard
│   └── adapter.ts          # WebBleHubAdapter (serialized GATT writes, rollback)
├── driver/
│   ├── state-machine.ts    # Declarative DRIVER_STATES action & transition matrix
│   ├── telemetry.ts        # LWP packet dispatch, port velocity/EMA, battery/temp state
│   ├── watchdog.ts         # WatchdogTimer, HeartbeatPoller, AbortRegistry
│   ├── calibration.ts      # Steering stall auto-homing & 2-step 1m speed cal (+ cancel)
│   ├── braking.ts          # Progressive deceleration ramp & electrical brake transitions
│   └── vehicle-driver.ts   # Runtime motor/safety coordinator (hardware control only)
├── session/
│   └── vehicle-session.ts  # UI-facing facade: hub, calibration, drive, debugLog, getCapabilities()
├── bench/
│   └── BenchApp.tsx        # Minimal functional hardware bench UI (replaced by mobile-cockpit-ui)
├── __testing__/            # MockHubAdapter & DebugTrace JSON replay helpers (excluded from coverage)
├── __integration__/        # End-to-end integration & trace-replay regression suites
├── index.css               # Tailwind CSS entry
└── main.tsx                # Composition root wiring WebBleHubAdapter + DebugLogger -> VehicleSession
```

## Decisions

1. **Heartbeat Polling vs. Delta-Driven LWP Watchdog**
   - *Decision*: Poll the active port via `PortValueRequest` (`0x21`) at `WATCHDOG_POLL_HZ` (`5` Hz / 200 ms) with `WATCHDOG_TIMEOUT_MS = 1000`, instead of relying on delta-only `0x45` notifications with a 200 ms timeout.
   - *Rationale*: LEGO LWP `0x45` notifications stop firing when a motor stalls against a mechanical steering stop (`STALL_HOLD_MS = 250`). A 200 ms timeout guarantees false `EMERGENCY_STOP` during normal steering calibration.

2. **Emergency Stop Actuation: Electrical Brake Drive + Coast Steer**
   - *Decision*: `emergencyStop()` sends `StartPower(drivePort, 127)` (LWP unregulated electrical **BRAKE**) on drive and `StartPower(steerPort, 0)` (coast/float) on steering.
   - *Rationale*: Stops the car fast without locking steering gears against mechanical stops.

3. **Explicit Uncalibrated & Session-Calibrated Steering Guard**
   - *Decision*: `setSteering(angleNorm)` rejects unless `isSteeringReady()` is `true` in the active connection session and `leftLimit`, `rightLimit`, and `centerPos` are non-null.
   - *Rationale*: LEGO Control+ `POS` starts from `0` at whatever angle the steering motor rests when the hub powers on; session calibration guarantees exact physical alignment.

4. **Derived Speed Calibration Target & Physics Model**
   - *Decision*: Parameterize `driveGearRatio` (`28 / 12` for `42124`) and `motorMaxRpm` (`380` RPM for `42124`) on `VehicleProfile`, computing `targetDeg` and `maxSpeedMps` with `kCal` absorbing tire squash and floor slip.

5. **Clean Disconnect Transition to `DISCONNECTED`**
   - *Decision*: Explicit `disconnect()` sends emergency drive brake (`127`) + steer coast (`0`) and holds GATT open while moving until `|speed| < HOLD_BRAKE_SPEED_MPS` (capped at `WATCHDOG_TIMEOUT_MS`), whereas unexpected `gattserverdisconnected` transitions directly to `DISCONNECTED` with `unexpectedDisconnect`.
   - *Rationale*: Prevents `TechnicHub 88012` from prematurely releasing electrical brake on immediate GATT closure. Bench testing MUST verify out-of-range link loss stops motor output within `<= 2000` ms and explicit `disconnect()` holds electrical braking.

6. **Low-Battery Cutoff Latch**
   - *Decision*: Battery `< LOW_BATTERY_CUTOFF_PCT` (`10%`) enters `EMERGENCY_STOP` and blocks `resetEmergencyStop()` until battery recovers `>= 10%` or the hub disconnects.

7. **Calibration Reset Epoch Tracking & Atomic Locking**
   - *Decision*: `storage.ts` maintains a per-hub calibration epoch token (`crypto.randomUUID()`) serialized under `navigator.locks` (with in-process fallback) and rotated on `resetHubCalibration()`, `forgetHub()`, and preset/diameter changes.

8. **Declarative `DRIVER_STATES` Machine, `VehicleSession` Facade & ESLint Boundaries**
   - *Decision*: Define `ALLOWED_ACTIONS` and `VALID_TRANSITIONS` declaratively in `src/driver/state-machine.ts`; wrap `HubAdapter`, `VehicleDriver`, and `DebugLogger` inside `VehicleSession` (`src/session/vehicle-session.ts`) exposing `session.hub` (including `setLed`), `session.calibration`, `session.drive`, `session.debugLog`, and `session.getCapabilities()`. Enforce `no-restricted-imports` in `eslint.config.js` so UI files (`src/App.tsx`, `src/components/**`, `src/hooks/**`, `src/lifecycle/**`, `src/bench/**`) can import ONLY `src/session/*` and `src/core/*`, with `src/main.tsx` as the sole composition root.

9. **Toggleable `DebugLogger` & Co-Located / Integration Tests**
   - *Decision*: `DebugLogger` defaults to `enabled = false` (no-op overhead in normal driving). When enabled, a `LoggingHubAdapter` inside `VehicleSession` records TX/RX hex frames alongside driver commands, state transitions, and errors into a bounded ring buffer exportable as JSON and replayable into `MockHubAdapter` via `src/__testing__/trace-replay.ts`. Unit tests live beside source modules (`src/**/*.test.{ts,tsx}`) and integration tests live in `src/__integration__/`.

## Migration / Reset Notes

- `reset-and-core-driver` includes `BenchApp` (`src/bench/BenchApp.tsx`) mounted in `src/main.tsx`, so it is a complete, hardware-testable application that can be verified on physical `42124` hardware and merged to `main` cleanly before `mobile-cockpit-ui` builds the full mobile cockpit HUD.
