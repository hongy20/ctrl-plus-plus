# Proposal

## Why

The current `src/` implementation suffers from structural bugs and specification conflicts—including a telemetry watchdog timeout shorter than steering stall detection, mismatched speed calibration targets, ambiguous emergency-stop and disconnect transitions, missing motor physics constants, and unaligned CI coverage and documentation line-cap gates. Starting from a clean slate by wiping `src/` while preserving the existing Vite, React, TypeScript, Tailwind, PWA, and CI/CD setup lets us rebuild a reliable, conflict-free core driver before rebuilding the mobile cockpit UI.

## What Changes

- **BREAKING**: Wipe the legacy `src/` source tree and legacy application unit tests (retaining `package.json`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `index.html`, `public/` PWA icons, and `tests/tech-config.test.ts` updated for the new quality gates).
- Retire the legacy `docs/` specification/plan files (`docs/SPEC.md`, `docs/STATUS.md`, `docs/specs/`, `docs/plans/`), migrate durable project constraints into `openspec/config.yaml`, and update `AGENTS.md` to reference OpenSpec workflows.
- Remove the Markdown `wc -l` line-cap gate from `.github/workflows/ci-cd.yml` and wire `@vitest/coverage-v8` 80% coverage gating into `package.json`, Vitest configuration, and CI.
- Rebuild the core non-UI architecture from scratch with resolved specifications covering official vehicle profiles, per-hub `localStorage` persistence, LEGO Wireless Protocol v3 transport and codec, and the vehicle driver state machine (calibration, speed/steering control, progressive braking, watchdog, low-battery cutoff, and emergency stop).

## Capabilities

### New Capabilities
- `quality-gates`: CI/CD pipeline gates, TypeScript/ESLint conventions, Vitest coverage enforcement, Vite PWA build configuration, and GitHub Pages deployment (without specification line-cap checks).
- `vehicle-catalog`: Read-only static catalog of official LEGO Technic / Powered Up vehicle profiles with hardware port mappings, polarities, tire dimensions, motor RPM ratings, and default control tuning.
- `hub-profiles`: Per-hub persistent `localStorage` profiles combining vehicle preset selection, calibration results, user tuning overrides, and remembered hub management.
- `lwp-transport`: Web Bluetooth GATT adapter, LEGO Wireless Protocol v3 binary packet codec, volatile-only hardware safety invariant, and deterministic mock adapter for testing.
- `vehicle-driver`: Runtime vehicle control state machine, steering and speed mapping, progressive braking, steering auto-homing and two-step speed calibration, telemetry heartbeat watchdog, low-battery cutoff, and emergency stop handling.

### Modified Capabilities
<!-- None: this repository is migrating from legacy docs/ into OpenSpec specs. -->

## Impact

- **Removed / Replaced**: All existing files under `src/`, legacy app tests under `tests/` (except configuration conformance checks), and `docs/`.
- **Modified Configuration**: `.github/workflows/ci-cd.yml`, `package.json`, `vite.config.ts` (or `vitest.config.ts`), `openspec/config.yaml`, and `AGENTS.md`.
- **Dependencies**: Adds `@vitest/coverage-v8` as a devDependency; reuses all existing runtime and build dependencies.
- **Hardware / External**: No physical LEGO Hub firmware modifications; strictly volatile per-session BLE GATT communication.
