# Tasks

## 1. Repository Reset & Quality Gates

- [x] 1.1 Migrate durable project constraints (including responsibility-based modularity without arbitrary line-count caps, and guidance to add newly discovered edge cases/bugfixes as integration regression test cases when possible) into `openspec/config.yaml` and update `AGENTS.md` to replace legacy `docs/` Mode B rules with OpenSpec workflows (must precede `1.2` so legacy `docs/` checks no longer apply when deleting `docs/`). Verify `openspec doctor` reports no errors.
- [x] 1.2 Remove legacy `src/` files and legacy application test files (`tests/*.test.ts` except `tests/tech-config.test.ts`), add a minimal `src/main.tsx` entry stub so `vite build` succeeds on the rewrite integration branch (do not merge stub alone to `main`), and remove `docs/` (`SPEC.md`, `STATUS.md`, `specs/`, `plans/`). Verify `git status` shows only expected deletions and minimal entry stub.
- [x] 1.3 Update `.github/workflows/ci-cd.yml` to remove the Markdown `wc -l` line-cap step, configure ESLint `no-restricted-imports` layer/UI-boundary rules in `eslint.config.js`, install `@vitest/coverage-v8` via `npm i -D @vitest/coverage-v8`, configure Vitest coverage (`>= 80%` lines, functions, branches, statements across `src/`) and `"test": "vitest run --coverage"` in `package.json`, and update `tests/tech-config.test.ts` to verify CI/CD, ESLint import boundaries, Node engine sync, coverage config, and PWA manifest. Verify `npm run lint && npm test -- --coverage.enabled=false tests/tech-config.test.ts && npm run build` passes.

## 2. Core Contracts, Constants & Vehicle Catalog

- [ ] 2.1 Implement `src/core/contracts.ts` (`DRIVER_STATES`, `HUB_LED_COLORS`, `VehicleProfile`, `HubCalibration`, `HubProfile`, `MotorTelemetry`, `HubAdapter`) and `src/core/constants.ts` exporting all canonical tuning constants, adhering to `as const` union rules. Verify `npm run lint` passes with zero errors.
- [ ] 2.2 Implement `src/core/catalog.ts` (`OFFICIAL_VEHICLE_CATALOG`, `listVehicleProfiles()`, `getVehicleProfile(legoSetId?)`) with the `42124` Off-Road Buggy baseline and fallback behavior, and write unit tests in `tests/catalog.test.ts` verifying catalog immutability, `42124` defaults, and unknown-ID fallback. Verify `npm test -- --coverage.enabled=false tests/catalog.test.ts` passes.

## 3. Per-Hub Profile Storage

- [ ] 3.1 Implement `src/core/storage.ts` (`getOrCreateHubProfile(hubId, hubName, legoSetId?)`, `saveHubCalibration`, `updateHubParameters`, `listRememberedHubs`, `resetHubCalibration`, `forgetHub`) with strict parameter validation, preset-change reset logic, and in-memory fallback for restricted/corrupt `localStorage`. Write unit tests in `tests/storage.test.ts` covering creation, nickname preservation, calibration merge, parameter validation, preset switching, sorting, reset, and deletion. Verify `npm test -- --coverage.enabled=false tests/storage.test.ts` passes.

## 4. LWP v3 Transport & Codec

- [ ] 4.1 Implement `src/lwp/codec.ts` for encoding (`HubProperty`, `PortInputFormatSetup`, `PortValueRequest`, `StartSpeed`, `GoToAbsolutePosition`, `SetHubLed`, `StartPower`) with volatile-only `HubProperty` enforcement, and decoding (`0x01`, `0x04`, `0x45` int8/int16/int32 LE). Write unit tests in `tests/lwp-codec.test.ts` verifying packet byte frames, decoding formats, and rejection of persistent `HubProperty` writes. Verify `npm test -- --coverage.enabled=false tests/lwp-codec.test.ts` passes.
- [ ] 4.2 Implement `src/lwp/adapter.ts` (`WebBleHubAdapter` with serialized GATT write queue, connect rollback, and disconnect handling) and `tests/mock-hub-adapter.ts` (`MockHubAdapter`). Write unit tests in `tests/lwp-adapter.test.ts` covering WebBLE discovery, unsupported browser error, partial connect rollback, FIFO write serialization, and `MockHubAdapter` event simulation. Verify `npm test -- --coverage.enabled=false tests/lwp-adapter.test.ts` passes.

## 5. Vehicle Driver, Calibration, Braking & Safety

- [ ] 5.1 Implement `src/driver/telemetry.ts` (LWP packet handling, EMA velocity, idle zeroing, battery & temp extraction) and `src/driver/watchdog.ts` (`WatchdogTimer`, `HeartbeatPoller`, `AbortRegistry`), and add unit tests in `tests/driver-telemetry.test.ts` verifying telemetry velocity smoothing, idle zeroing, and watchdog/poller lifecycle. Verify `npm test -- --coverage.enabled=false tests/driver-telemetry.test.ts` passes.
- [ ] 5.2 Implement `src/driver/calibration.ts` (`runSteeringCalibration` stall detection, `CALIBRATION_STALL_TIMEOUT_MS`, `MIN_STEER_SPAN_DEG`, `centerPos` calculation, and 2-step `startSpeedCalibration` / `saveSpeedCalibration` / `cancelSpeedCalibration`) and `src/driver/braking.ts` (progressive deceleration ramp for `targetSpeedMps = 0` with electrical brake `StartPower(..., 127)` and partial `targetSpeedMps !== 0` slowdown). Write unit tests in `tests/driver-calibration-braking.test.ts` verifying all calibration, timeout, cancel, and braking behaviors. Verify `npm test -- --coverage.enabled=false tests/driver-calibration-braking.test.ts` passes.
- [ ] 5.3 Implement `src/driver/vehicle-driver.ts` integrating the state machine, volatile handshake, `setHubLed(color)`, `isSteeringReady()`, `CALIBRATING` interlock, calibrated steering guard, speed mapping, progressive braking, heartbeat watchdog, `emergencyStop()` (drive electrical brake + steer coast), `resetEmergencyStop()`, low-battery cutoff, and clean disconnect handling. Write unit tests in `tests/vehicle-driver.test.ts` covering every state transition and safety scenario. Verify `npm test -- --coverage.enabled=false tests/vehicle-driver.test.ts` passes.
- [ ] 5.4 Write end-to-end driver integration tests in `tests/integration/driver-lifecycle.test.ts` wiring real `catalog`, `storage`, `lwp/codec`, and `VehicleDriver` against `MockHubAdapter` (covering connect, LED update, `runSteeringCalibration()`, drive/steer/brake, `startSpeedCalibration()` / `saveSpeedCalibration()` / `cancelSpeedCalibration()`, low-battery cutoff, watchdog E-STOP, and clean/unexpected disconnect + reconnect). Verify `npm test -- --coverage.enabled=false tests/integration/driver-lifecycle.test.ts` passes.

## 6. Integration & Quality Gate Verification

- [ ] 6.1 Run full `npm run lint && npm test && npm run build` and verify zero lint/type errors, all tests pass, coverage across `src/` meets or exceeds 80% on lines, functions, branches, and statements, and `dist/` builds cleanly.
- [ ] 6.2 Bench-test on physical `42124` (`TechnicHub 88012`) while actively driving to verify both: (a) out-of-range / abrupt BLE link loss cuts motor outputs within `<= 2000` ms (failing if output persists past `2000` ms per Design Decision #5), and (b) explicit `disconnect()` at driving speed holds electrical brake until the vehicle stops (comparing stopping distance against held-brake stop to confirm GATT closure does not release the brake early).

## Workflow follow-up

- Keep `reset-and-core-driver` on a rewrite integration branch until `mobile-cockpit-ui` lands before merging to `main`, so GitHub Pages never deploys the temporary `src/main.tsx` stub.
- Remove `openspec/specs/.gitkeep` and `openspec/changes/archive/.gitkeep` once `reset-and-core-driver` is archived and both directories contain real files.
