# Design

## Context

- `HUB_LED_COLORS` (`src/core/contracts.ts`) is currently `[1..10] as const`. Its values are written raw into `encodeSetHubLed(color)` (`src/lwp/codec.ts`) and persisted as `HubProfile.ledColor` in `localStorage`.
- LWP v3 Hub RGB LED (port `0x32`, Mode 0) uses LEGO preset color indices: `0` off, `1` pink, `2` purple, `3` blue, `4` light blue, `5` cyan, `6` green, `7` yellow, `8` orange, `9` red, `10` white (Mode 1 = raw RGB, not used). `0` stays excluded so a connected Hub is always visibly lit.
- ESLint layer rules: `core/` cannot import `lwp/`; `lwp/`, `driver/`, and `session/` may import `core/`; `bench/` may import only `session/` and `core/`.
- `src/main.tsx` builds `new DebugLogger({ enabled: false })`. The `vehicle-session` spec requires `DebugLogger`'s own default to stay disabled.

## Goals / Non-Goals

**Goals:**
- Use names as the single canonical LED color representation across the core, storage, session, and UI layers. Numeric LEGO codes only exist at the wire boundary (and in the legacy storage migration).

**Non-Goals:**
- No RGB (Mode 1) support and no `off` option.
- No change to `DebugLogger`'s constructor default.
- No investigation or fix of the post-brake speed readout. That waits for a bench trace.

## Decisions

1. **Name tuple in core, byte map in codec.**
   `contracts.ts`: `HUB_LED_COLORS = ['pink', 'purple', 'blue', 'light-blue', 'cyan', 'green', 'yellow', 'orange', 'red', 'white'] as const`. The tuple is deliberately ordered by LWP code.
   `codec.ts`: `HUB_LED_COLOR_CODES = { pink: 0x01, …, white: 0x0a } as const satisfies Record<HubLedColor, number>`. `encodeSetHubLed(color: HubLedColor)` looks up the byte.
   *Why*: the wire byte is protocol knowledge and belongs in `lwp/`. `satisfies` makes the compiler enforce that the map is complete.
   *Alternative*: a name→code object in `core` (option 2, numeric storage). Rejected because the user asked for meaningful values everywhere, not just in labels.
   This changes the `encodeSetHubLed` signature from `number` to `HubLedColor`. Before archiving this change, update the “Encode and decode motor and property packets” scenario in `openspec/specs/lwp-transport/spec.md` and the codec tests to use `encodeSetHubLed('blue')` instead of `encodeSetHubLed(3)`. The expected bytes are unchanged.

2. **Legacy migration in storage read path.** `readStoredProfile` normalizes `ledColor`: an integer `1..10` becomes `HUB_LED_COLORS[n - 1]`, and a string must be in the tuple. Anything else is invalid, which keeps the existing re-seed/exclude behavior. Migrated profiles are rewritten on their next write (`getOrCreateHubProfile` always writes `lastConnectedAt`).
   *Why*: core cannot import the codec map. Tuple order already encodes LWP order, and a unit test pins `HUB_LED_COLORS.indexOf(c) + 1 === HUB_LED_COLOR_CODES[c]` for every color.

3. **Validation via tuple membership.** `isHubLedColor` and `session.hub.setLed` switch from integer range checks to `typeof === 'string' && HUB_LED_COLORS.includes(...)`. Error messages list the allowed names.

4. **Bench debug ON at the composition root only.** `main.tsx` passes `{ enabled: true }`. `BenchApp` has no logic of its own, so the toggle just reflects `isEnabled()`. Tests construct the logger explicitly to cover both states.

5. **Bench LED block.** New section `2. Hub LED` between Hub and Calibration (later sections renumber). Section 1 becomes `1. Hub`. Each button shows a small swatch (static Tailwind class map keyed by `HubLedColor`, local to `BenchApp`) plus a Title Case label, e.g. `Light Blue`. The active color stays highlighted.

6. **CI step names.** Drop the parenthesized `TCH-*` suffixes and keep descriptive names. No step logic changes.

## Risks / Trade-offs

- [Swatch hues won't exactly match the physical LED] → Swatches are only approximate cues; the text label is the authoritative identifier.
- [`light-blue` vs `cyan` are hard to tell apart on the hub] → Accept. Names follow LEGO's documented palette.
- [Other in-flight change `mobile-cockpit-ui` specs still say `1..10`] → Covered by a follow-up bullet. Reconcile before that change is applied.

## Migration Plan

Migration happens automatically on read (Decision 2). No manual step. Rolling back to a build with numeric colors would treat named profiles as corrupt and re-seed them. That's acceptable for a bench-only, pre-release app.
