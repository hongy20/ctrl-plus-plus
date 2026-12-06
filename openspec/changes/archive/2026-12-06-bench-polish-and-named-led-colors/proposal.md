# Proposal

## Why

Bench testing on the physical `42124` rig showed some rough edges. The CI workflow still has legacy `TCH-*` requirement IDs in its step names. Debug logging has to be turned on by hand before every repro, so traces from the first moments get lost. Hub LED colors show up as bare integers `1..10`, which don't tell you which color you're picking. And the LED buttons sit inside the Hub connection block.

## What Changes

- Remove all legacy `TCH-*` requirement IDs from `.github/workflows/ci-cd.yml` step names. CI behavior stays the same.
- Turn debug logging on by default in the Bench composition root (`src/main.tsx`). `DebugLogger` itself still defaults to OFF, so later UIs (the mobile cockpit) keep the safe default.
- **BREAKING (internal API)**: `HUB_LED_COLORS` changes from numeric codes `[1..10]` to the LEGO preset color names `['pink', 'purple', 'blue', 'light-blue', 'cyan', 'green', 'yellow', 'orange', 'red', 'white']`. `HubLedColor`, `HubProfile.ledColor`, `session.hub.setLed()`, and `updateHubParameters({ ledColor })` all use these names now. The LWP codec maps each name to its LEGO color byte (`0x01..0x0A`).
- Stored hub profiles that still have a legacy numeric `ledColor` (`1..10`) are migrated to the matching name when read. They are not treated as corrupt and re-seeded, so saved calibration is kept.
- Move the Bench LED controls into their own "Hub LED" block. The buttons are labeled by color name and show a matching swatch.
- Out of scope: the "vehicle visually stopped but displayed speed ≠ 0 after Full Brake" issue. It needs a debug JSON trace from the bench before any spec or fix.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `bench-test-ui`: Debug logging is ON by default. LED controls get their own block, labeled with color names.
- `hub-profiles`: `ledColor` is a named LEGO preset color instead of an integer `1..10`. Legacy numeric values are migrated on read.
- `lwp-transport`: `encodeSetHubLed` accepts a named `HubLedColor` and encodes its LEGO color byte (`0x01..0x0A`).
- `vehicle-session`: `session.hub.setLed(color)` validates a named preset color and sends its LEGO color byte.

## Impact

- Code: `src/core/contracts.ts`, `src/core/storage.ts`, `src/lwp/codec.ts`, `src/session/vehicle-session.ts`, `src/driver/vehicle-driver.ts` (LED on connect), `src/bench/BenchApp.tsx`, `src/main.tsx`, and their co-located tests plus `src/__integration__/driver-lifecycle.test.ts`.
- CI: step names in `.github/workflows/ci-cd.yml` only.
- Sequencing: these deltas modify capabilities introduced by the unarchived `reset-and-core-driver` change. Archive `reset-and-core-driver` before archiving this change.
- The `mobile-cockpit-ui` specs (`hub-setup-views`, `pwa-shell`) still say "LED picker (`1..10`)". Update that wording to named colors before `mobile-cockpit-ui` is applied.
