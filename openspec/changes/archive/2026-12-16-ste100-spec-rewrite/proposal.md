# Proposal

## Why

Existing specifications still contain long multi-clause sentences, passive voice, stacked noun clusters, inconsistent terms (such as `BLE` vs `Bluetooth` and `centre` vs `center`), and informal phrasing. Standardizing all merged and active-change specifications on `ASD-STE100 Simplified Technical English` style makes requirements unambiguous and easy to read on e-ink devices.

## What Changes

- Add an ASD-STE100 authoring rule to `openspec/config.yaml` under `rules.specs`.
- Rewrite all 12 merged capability specifications (requirements, scenarios, and `## Purpose` summaries) into ASD-STE100 style while preserving every requirement name, scenario, and behavioral threshold.
- Rewrite all 10 delta specifications across the 4 active changes (`autonomous-u-turn`, `battery-curves-and-estop-guard`, `imu-heading-hold`, `mobile-cockpit-ui`) into ASD-STE100 style.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `bench-test-ui`: Rewrite bench workspace, debug logging, and overlay feedback specs in ASD-STE100 style.
- `calibration-ui-controls`: Rewrite speed calibration ruler requirements and scenarios in ASD-STE100 style.
- `drive-stall-detection`: Rewrite stall detection, fresh telemetry, protective stop, and blocked reporting in ASD-STE100 style.
- `hub-imu-telemetry`: Rewrite continuous heading tracking and readout behavior in ASD-STE100 style.
- `hub-profiles`: Rewrite profile lifecycle, speed calibration persistence, parameter overrides, tire changes, registry management, and strict validation in ASD-STE100 style.
- `lwp-transport`: Rewrite Bluetooth pairing, delivery order, emergency-stop priority, timeouts, link-loss cutoff, and session-only safety in ASD-STE100 style.
- `openspec-ebook-opds`: Rewrite e-book compilation, reading order, change sections, OPDS feed, publishing, and reader setup in ASD-STE100 style.
- `quality-gates`: Rewrite lint, coverage, production publishing, preview deployment, and web app packaging in ASD-STE100 style.
- `vehicle-calibration`: Rewrite steering homing, 1-meter speed calibration, exclusive control, straight-roll trim, saving, and distance readout in ASD-STE100 style.
- `vehicle-catalog`: Rewrite vehicle catalog presets, 42124 baseline, and fallback behavior in ASD-STE100 style.
- `vehicle-driver`: Rewrite operating states, connection setup, steering, driving speed, progressive braking, watchdog, emergency stop, resume, low-battery cutoff, and disconnect behavior in ASD-STE100 style.
- `vehicle-session`: Rewrite control availability, Hub LED control, diagnostic recording, and calibration coordination in ASD-STE100 style.

## Impact

- **Documentation & OpenSpec Config Only:** Affects `openspec/config.yaml`, `openspec/specs/*/spec.md`, and `openspec/changes/{autonomous-u-turn,battery-curves-and-estop-guard,imu-heading-hold,mobile-cockpit-ui}/specs/*/spec.md`.
- **Runtime Code & Tests:** Zero runtime source-code or test behavior changes.
