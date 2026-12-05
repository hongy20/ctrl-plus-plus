# Tasks

## 1. Repository Reset & Quality Gates

- [x] 1.1 Migrate only non-discoverable durable constraints into `openspec/config.yaml` and update `AGENTS.md` for OpenSpec workflows (`src/__integration__/` regression tests, UI ↔ `VehicleSession` ESLint boundaries). Verify `openspec doctor` reports no errors.
- [x] 1.2 Remove legacy `src/` files, legacy `tests/` files, and legacy `docs/`. Verify `git status` reflects expected cleanup.
- [x] 1.3 Update `.github/workflows/ci-cd.yml` to remove the Markdown `wc -l` line-cap step, configure ESLint `no-restricted-imports` (`UI → session/core`) in `eslint.config.js`, install `@vitest/coverage-v8`, configure Vitest coverage (`>= 80%` across `src/` excluding tests/`__testing__`/`__integration__`), and drop `tests/tech-config.test.ts`. Verify `npm run lint && npm test && npm run build` passes.

## 2. Core Contracts, Constants, Catalog & Debug Logger

- [x] 2.1 Implement `src/core/contracts.ts` (`DRIVER_STATES`, `HUB_LED_COLORS`, `VehicleProfile`, `HubCalibration`, `HubProfile`, `MotorTelemetry`, `HubAdapter`) and `src/core/constants.ts` exporting all canonical tuning constants, adhering to `as const` union rules.
- [x] 2.2 Implement `src/core/catalog.ts` (`OFFICIAL_VEHICLE_CATALOG`, `listVehicleProfiles()`, `getVehicleProfile(legoSetId?)`) and co-located tests in `src/core/catalog.test.ts`.
- [x] 2.3 Implement `src/core/debug-logger.ts` (`DebugLogger` OFF by default, bounded TX/RX/cmd/state/err ring buffer, `exportTrace` / `exportTraceJson`, `formatBytesHex` / `parseBytesHex`) and co-located tests in `src/core/debug-logger.test.ts`.

## 3. Per-Hub Profile Storage

- [x] 3.1 Implement `src/core/storage.ts` (`getOrCreateHubProfile(hubId, hubName, legoSetId?)`, `saveHubCalibration`, `commitHubCalibration`, `updateHubParameters`, `listRememberedHubs`, `resetHubCalibration`, `forgetHub`) and co-located tests in `src/core/storage.test.ts`.

## 4. LWP v3 Transport & Codec

- [x] 4.1 Implement `src/lwp/codec.ts` with volatile-only `HubProperty` enforcement, motor/LED encoders, and `0x01`/`0x04`/`0x45` decoders, plus co-located tests in `src/lwp/codec.test.ts`.
- [x] 4.2 Implement `src/lwp/adapter.ts` (`WebBleHubAdapter`) and `src/__testing__/mock-hub-adapter.ts` (`MockHubAdapter`), plus co-located tests in `src/lwp/adapter.test.ts`.

## 5. State Machine, Vehicle Driver, Session Facade & Integration Tests

- [x] 5.1 Implement `src/driver/state-machine.ts` (`DRIVER_ACTIONS`, `ALLOWED_ACTIONS`, `VALID_TRANSITIONS`, `canPerformAction`, `canTransition`, `assertActionAllowed`) and co-located tests in `src/driver/state-machine.test.ts`.
- [x] 5.2 Implement `src/driver/telemetry.ts` and `src/driver/watchdog.ts`, plus co-located tests in `src/driver/telemetry.test.ts`.
- [x] 5.3 Implement `src/driver/calibration.ts` and `src/driver/braking.ts`, plus co-located tests in `src/driver/calibration-braking.test.ts`.
- [x] 5.4 Implement `src/driver/vehicle-driver.ts` (wired with `state-machine.ts`, hardware actuation/safety only — no LED control) and co-located tests in `src/driver/vehicle-driver.test.ts`.
- [x] 5.5 Implement `src/session/vehicle-session.ts` (`session.hub`, `session.calibration`, `session.drive`, `session.debugLog`, `session.getCapabilities()`, `LoggingHubAdapter` wrapper), co-located tests in `src/session/vehicle-session.test.ts`, and `src/__testing__/trace-replay.ts`.
- [x] 5.6 Write end-to-end integration tests in `src/__integration__/driver-lifecycle.test.ts` wiring real `catalog`, `storage`, `lwp/codec`, `DebugLogger`, `VehicleDriver`, and `VehicleSession` against `MockHubAdapter` (including JSON trace record + `replayRxTrace` regression test).

## 6. Hardware Bench UI, Quality Gate Verification & Physical Rig Test

- [x] 6.1 Implement `src/bench/BenchApp.tsx`, `src/index.css`, and `src/main.tsx` composition root (`WebBleHubAdapter` + `DebugLogger` → `VehicleSession`), plus component tests in `src/bench/BenchApp.test.tsx`.
- [x] 6.2 Run full `npm run lint && npm test && npm run build` and verify zero lint/type errors (including tightened UI → `session`/`core` ESLint boundaries), all tests pass, coverage across `src/` meets or exceeds 80%, and `dist/` builds cleanly.
- [ ] 6.3 Bench-test via `BenchApp` on physical `42124` (`TechnicHub 88012`) to verify connection, LED, steering/speed calibration, driving, progressive brake, debug JSON trace export, out-of-range BLE link loss cutting motor outputs within `<= 2000` ms, and explicit `disconnect()` holding electrical brake until stopped.

## Workflow follow-up

- Once verified and reviewed, `reset-and-core-driver` (with `BenchApp`) can merge directly to `main`; `mobile-cockpit-ui` will replace `BenchApp` in a subsequent PR.
- Remove `openspec/specs/.gitkeep` and `openspec/changes/archive/.gitkeep` once `reset-and-core-driver` is archived and both directories contain real files.
