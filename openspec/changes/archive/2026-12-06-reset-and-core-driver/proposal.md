# Proposal

## Why

The legacy `src/` implementation suffered from structural bugs and specification conflicts—including a telemetry watchdog timeout shorter than steering stall detection, mismatched speed calibration targets, ambiguous emergency-stop and disconnect transitions, missing motor physics constants, and unaligned CI coverage and documentation line-cap gates. Starting from a clean slate while preserving the Vite, React, TypeScript, Tailwind, PWA, and CI/CD setup lets us rebuild a reliable, conflict-free core driver, session facade, and hardware bench test UI ready to validate on physical `42124` hardware and merge to `main` before building the full mobile cockpit HUD.

## What Changes

- **BREAKING**: Wipe the legacy `src/` source tree, legacy `tests/` folder (moving co-located unit tests beside modules and integration tests to `src/__integration__/`), and legacy `docs/`, migrating durable constraints into `openspec/config.yaml` and `AGENTS.md`.
- Remove the Markdown `wc -l` line-cap gate from `.github/workflows/ci-cd.yml` and wire `@vitest/coverage-v8` 80% coverage gating plus strict ESLint `no-restricted-imports` layer boundaries (`UI → session/core`).
- Rebuild the core stack from scratch with resolved specifications covering official vehicle profiles, per-hub `localStorage` persistence, toggleable structured debug logging with JSON trace replay, LWP v3 transport and codec, a declarative `DRIVER_STATES` state machine, calibration, `VehicleDriver`, the UI-facing `VehicleSession` facade, and a minimal physical-hub Bench Test UI (`src/bench/BenchApp.tsx`).

## Capabilities

### New Capabilities
- `quality-gates`: CI/CD pipeline gates, ESLint layer import boundaries (`UI → session/core`), Vitest co-located & integration test coverage enforcement, Vite PWA build configuration, and GitHub Pages deployment.
- `vehicle-catalog`: Read-only static catalog of official LEGO Technic / Powered Up vehicle profiles with hardware port mappings, polarities, tire dimensions, motor RPM ratings, and default control tuning.
- `hub-profiles`: Per-hub persistent `localStorage` profiles combining vehicle preset selection, calibration results, user tuning overrides, and remembered hub management.
- `lwp-transport`: Web Bluetooth GATT adapter, LEGO Wireless Protocol v3 binary packet codec, volatile-only hardware safety invariant, and deterministic mock adapter for testing.
- `vehicle-calibration`: Steering auto-homing (`runSteeringCalibration()`), two-step 1m speed calibration (`startSpeedCalibration()`, `saveSpeedCalibration()`, `cancelSpeedCalibration()`), calibration epoch invalidation, and actuator interlocks.
- `vehicle-driver`: Declarative `DRIVER_STATES` state machine, handshake, speed and steering control, progressive braking, heartbeat watchdog, low-battery cutoff, emergency stop, and clean disconnect handling.
- `vehicle-session`: UI-facing `VehicleSession` facade (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`, `session.getCapabilities()`) and toggleable `DebugLogger` with JSON trace export/replay.
- `bench-test-ui`: Minimal functional hardware bench test UI (`src/bench/BenchApp.tsx`) for verifying Connect/LED, calibration, driving, E-STOP, and debug trace export on physical `42124` hardware before `mobile-cockpit-ui`.

### Modified Capabilities
<!-- None: this repository is migrating from legacy docs/ into OpenSpec specs. -->

## Impact

- **Removed / Replaced**: Legacy `src/` files, `tests/` folder, and `docs/`.
- **Added / Modified**: `.github/workflows/ci-cd.yml`, `eslint.config.js`, `vitest.config.ts`, `tsconfig.json`, `package.json`, `openspec/config.yaml`, `AGENTS.md`, `src/core/`, `src/lwp/`, `src/driver/`, `src/session/`, `src/bench/`, `src/__testing__/`, and `src/__integration__/`.
- **Dependencies**: Adds `@vitest/coverage-v8` as a devDependency.
- **Hardware / External**: No physical LEGO Hub firmware modifications; strictly volatile per-session BLE GATT communication.
