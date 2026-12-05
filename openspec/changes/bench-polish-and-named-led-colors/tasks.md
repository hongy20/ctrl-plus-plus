# Tasks

## 1. CI Workflow Cleanup

- [ ] 1.1 Remove every parenthesized `TCH-*` suffix from step names in `.github/workflows/ci-cd.yml` without changing step logic; verify `git grep -n "TCH-" -- .github/workflows/ci-cd.yml` returns no matches.

## 2. Named LED Colors

- [ ] 2.1 Change `HUB_LED_COLORS` in `src/core/contracts.ts` to the LWP-ordered name tuple and add `HUB_LED_COLOR_CODES` (`satisfies Record<HubLedColor, number>`) to `src/lwp/codec.ts` with `encodeSetHubLed(color: HubLedColor)`; update `src/lwp/codec.test.ts` to keep identical byte frames (e.g. `'blue'` → `0x03`) and assert `HUB_LED_COLORS.indexOf(c) + 1 === HUB_LED_COLOR_CODES[c]` for every color.
- [ ] 2.2 Update `src/core/storage.ts` name validation, random seeding, and legacy integer `1..10` → name migration on read; extend `src/core/storage.test.ts` for seeded names, rejected unknown/numeric patches, legacy `ledColor: 9` → `"red"` with calibration preserved, and `0`/`11` treated as corrupt.
- [ ] 2.3 Update `src/session/vehicle-session.ts` `setLed` validation/error message and `src/driver/vehicle-driver.ts` connect-time LED send for named colors; update `src/session/vehicle-session.test.ts` (`setLed('cyan')` sends byte `0x05`, `'magenta'`/`5` reject) and `src/__integration__/driver-lifecycle.test.ts` LED assertions.

## 3. Bench UI

- [ ] 3.1 Enable debug logging by default in `src/main.tsx` (`new DebugLogger({ enabled: true })`), keeping `DebugLogger`'s own default OFF; update `src/bench/BenchApp.test.tsx` to cover a bench session that starts with the toggle checked and connect entries captured, plus unchecking disables capture.
- [ ] 3.2 Move LED controls in `src/bench/BenchApp.tsx` into a dedicated `2. Hub LED` section with Title Case name labels and color swatches (renumber later sections); update `src/bench/BenchApp.test.tsx` to click e.g. `Cyan` and assert `ledColor: "cyan"`.

## 4. Verification

- [ ] 4.1 Run `npm run lint && npm test && npm run build`; verify zero lint/type errors, all tests pass, and coverage stays ≥ 80%.
- [ ] 4.2 Bench-check on physical `42124`: debug log is ON at page load, each named LED button lights the Hub in the matching color, and a previously stored hub reconnects with its calibration intact.

## Workflow follow-up

- Archive `reset-and-core-driver` before archiving this change (these deltas modify capabilities it introduces).
- Update `mobile-cockpit-ui` specs (`hub-setup-views` LED picker `1..10`, `pwa-shell` swatch) to named colors before that change is applied.
- Separately: capture a Bench debug JSON trace reproducing "stopped after Full Brake but displayed speed ≠ 0" and open an investigation.
