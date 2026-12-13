# Proposal

## Why

Current specifications under `openspec/specs/` and active changes contain dense implementation details—including file paths, TypeScript identifiers, protocol hex bytes, mathematical formulas, tuning-constant export mandates, and coding style conventions—making them difficult to read for non-technical readers or anyone focused on product behavior rather than implementation. Refactoring the specifications to focus purely on observable behavior makes them accessible to all readers and ready for clean e-book publishing.

## What Changes

- Refactor all 11 merged capability specifications into behavior-first, plain-language requirements focused on observable system behavior and user-meaningful thresholds, removing pure implementation requirements (constant export lists, binary codec layouts, mock test adapters, and coding/repository conventions such as `as const`/`enum`, `engines.node`, `wc -l` line caps, and ESLint import-boundary paths).
- Add a durable `rules.specs` behavior-first authoring rule to `openspec/config.yaml` so future specifications remain free of implementation detail.
- Rewrite the delta specifications of all 4 active changes (`battery-curves-and-estop-guard`, `imu-heading-hold`, `autonomous-u-turn`, `mobile-cockpit-ui`) into behavior-first language—preserving any spec-only technical constants or API signatures in each change's `design.md` first, reconciling `battery-curves-and-estop-guard` against the refactored main-spec requirement names, and fixing its pre-existing omitted-scenario validation error in `bench-test-ui`.
- Rewrite the `## Purpose` sections of the 11 main specifications into plain behavior-first language during archive and sync.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `bench-test-ui`: Rewrite hardware bench test workspace requirements and feedback scenarios around observable UI behavior without code or layer identifiers.
- `calibration-ui-controls`: Remove constant-export requirement and rewrite the interactive speed calibration ruler around visible controls and user interactions.
- `drive-stall-detection`: Rewrite stall detection, telemetry freshness, protective stop, and blocked reporting around observable vehicle and UI behavior.
- `hub-imu-telemetry`: Remove constant-export and binary packet decoding requirements; rewrite heading tracking and readout behavior in plain language.
- `hub-profiles`: Rewrite per-hub profile lifecycle, calibration persistence, parameter overrides, tire-size resets, remembered hubs, and LED migration without storage or locking internals.
- `lwp-transport`: Remove binary codec and mock adapter requirements; rewrite Bluetooth lifecycle, ordered delivery, emergency-stop priority, timeout recovery, and volatile-only safety in behavioral terms.
- `quality-gates`: Remove pure coding and repo convention requirements (`as const`/enum, `engines.node`, `wc -l` caps, ESLint paths); rewrite quality checks, automated publishing, PR previews, and web app packaging in behavioral terms.
- `vehicle-calibration`: Remove constant-export requirements; rewrite steering homing, straight-roll trim, 1-meter speed run, calibration interlock, saving, and distance readout around observable behavior.
- `vehicle-catalog`: Rewrite built-in LEGO vehicle presets, the default 42124 Off-Road Buggy baseline, and fallback behavior without internal field or identifier names.
- `vehicle-driver`: Remove constant-export requirement; rewrite operating states, connection initialization, steering, speed, progressive braking, motion monitoring, emergency stop, low-battery cutoff, and safe disconnect in plain behavioral terms.
- `vehicle-session`: Rewrite state-based control availability, volatile Hub LED color control, opt-in diagnostic session recording, and guided calibration coordination without facade method or class names.

## Impact

- **Documentation & OpenSpec Workflow Only:** Affects `openspec/config.yaml`, `openspec/specs/*/spec.md`, and `openspec/changes/{autonomous-u-turn,battery-curves-and-estop-guard,imu-heading-hold,mobile-cockpit-ui}/{design.md,specs/**}`.
- **Runtime Code & Tests:** Zero runtime source-code or test-behavior changes.
