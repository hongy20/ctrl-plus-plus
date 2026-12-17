# Proposal

## Why

Several terms across Ctrl++ specifications—such as `ordinary command` vs `emergency stop command`, `motor command` vs `non-motor command`, `session-only command`, and `telemetry watchdog`—have no shared glossary, forcing readers to infer their meaning across separate specs. In addition, the `lwp-transport` specification references the `1000 ms` telemetry watchdog before the reader encounters its lifecycle in `vehicle-driver`, and placing calibration, session, and driving chapters immediately after `lwp-transport` creates a more natural core reading progression in the compiled e-book.

## What Changes

- Add a shared simplified-English specification glossary (`openspec/glossary.md`) defining recurring command, safety, state, calibration, sensor, and profile terms.
- Include the shared glossary in the compiled OpenSpec EPUB3 e-book as a top-level `# Glossary` chapter right after Introduction and before Part I (listed ahead of Part I in the Introduction).
- Add a concise explanation of the `1000 ms` telemetry watchdog (what it is, when it turns on and resets, and when it turns off) to the `Command send timeout` requirement in `lwp-transport`.
- Reorder Part I chapters in the e-book manifest so `vehicle-calibration`, `calibration-ui-controls`, `vehicle-session`, and `vehicle-driver` appear immediately after `lwp-transport`, and update the curated-order specification to match.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `lwp-transport`: Document how the `1000 ms` telemetry watchdog turns on, resets, triggers emergency stop, and turns off within `Command send timeout`.
- `openspec-ebook-opds`: Update the curated Part I reading order and include the shared OpenSpec glossary chapter between Introduction and Part I when present.

## Impact

- **Documentation & E-Book Tooling:** Adds `openspec/glossary.md`; updates `openspec/specs/lwp-transport/spec.md`, `openspec/specs/openspec-ebook-opds/spec.md`, `scripts/opds/book-order.json`, `scripts/opds/assemble.ts`, and `scripts/opds/assemble.test.ts`.
- **Runtime Application Code:** Zero changes to `src/` application runtime or UI code.
