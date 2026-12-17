# Design

## Context

See `proposal.md` for motivation. Today:
- `openspec/` holds 12 merged specs under `openspec/specs/` and active changes under `openspec/changes/`.
- `.github/workflows/publish-opds.yml` triggers on changes under `openspec/**`, `scripts/opds/**`, and the workflow file itself.
- `scripts/opds/assemble.ts` collects `openspec/specs/*/spec.md`, unarchived `openspec/changes/*/`, and `scripts/opds/book-order.json`, then passes the assembled Markdown to `pandoc --from=markdown --to=epub3 --toc --toc-depth=2 --split-level=2` in `scripts/opds/build.ts`.
- `openspec validate --all --strict` validates `specs/` and `changes/`, ignoring top-level documentation files such as `openspec/glossary.md`.

## Goals / Non-Goals

**Goals:**
- Store a single shared glossary at `openspec/glossary.md` in plain, easy-to-read English covering recurring domain terms across all specs.
- Render `openspec/glossary.md` in the compiled EPUB3 e-book as `# Glossary {#glossary}` directly after `# Introduction {#introduction}` and before `# Part I: Current Behavior {#part-current}`, listed ahead of Part I in the Introduction bullets.
- Clarify the `1000 ms` telemetry watchdog lifecycle directly where `lwp-transport` first introduces it (`Command send timeout`), while keeping requirement text within OpenSpec's `500`-character check.
- Reorder `scripts/opds/book-order.json` so `vehicle-calibration`, `calibration-ui-controls`, `vehicle-session`, and `vehicle-driver` immediately follow `lwp-transport`.

**Non-Goals:**
- Modifying any runtime behavior, constants, or UI code under `src/`.
- Adding inline hyperlinks across every spec file back to the glossary (e-book readers can jump straight to `# Glossary` from the TOC and Introduction).
- Requiring `openspec/glossary.md` to exist for `assembleBook` unit tests that do not test glossary rendering.

## Decisions

### 1. Glossary location and EPUB integration (`openspec/glossary.md` + `scripts/opds/assemble.ts`)
- **Choice:** Place the glossary at `openspec/glossary.md` and read it optionally in `loadOpenSpecInputs(repoRoot)` (`glossaryMarkdown?: string`), passing it into `assembleBook(options)`.
- **Formatting & Pandoc TOC alignment:** Because `scripts/opds/build.ts` invokes Pandoc with `--toc-depth=2 --split-level=2`, any `##` headings inside `openspec/glossary.md` would split into separate EPUB chapter pages and level-2 TOC items. Therefore `formatGlossaryBody(markdown)` will:
  1. Strip HTML comments.
  2. Strip any level-1 `# ...` heading line (so `# Glossary {#glossary}` is emitted once by `assembleBook`).
  3. Demote `## ` subheadings (group headers like `Bluetooth & Commands`, `Operating States & Safety`, `Calibration, Sensors & Profiles`) to `### ` so the entire Glossary stays one clean chapter and one top-level TOC entry.
  4. Collapse 3+ consecutive newlines and trim; if empty, omit the `# Glossary {#glossary}` section and the Introduction `- **Glossary:** ...` bullet.
- **Rationale:** Putting the file under `openspec/glossary.md` keeps it close to specs, makes `openspec/config.yaml` references direct, automatically triggers `.github/workflows/publish-opds.yml` (`openspec/**`), and keeps `openspec validate --all --strict` clean.
- **Alternatives considered:**
  - *Adding a `glossary` merged spec under `openspec/specs/`*: Rejected because OpenSpec specs require `SHALL`/`WHEN`/`THEN` behavioral requirements rather than plain term definitions.
  - *Putting the glossary at the end as an appendix*: Rejected because readers hit domain terms (`ordinary command`, `emergency stop command`, `telemetry watchdog`) starting in Chapter 1 (`lwp-transport`).

### 2. Clarifying the `1000 ms` telemetry watchdog in `lwp-transport`
- **Choice:** Prepend two concise sentences to `Command send timeout` in `openspec/specs/lwp-transport/spec.md` explaining when the `1000 ms` telemetry watchdog turns on (`Driving` or `Calibrating`), what resets it (fresh active-motor feedback), what silence triggers (emergency stop), and when it turns off (`Ready`, `Emergency Stop`, or `Disconnected`), while keeping the full requirement under `500` characters and detailing the monitored ports in `openspec/glossary.md`.
- **Rationale:** Keeps `lwp-transport` self-contained on first read without duplicating `vehicle-driver`'s full watchdog requirement or violating OpenSpec's length guidance.

### 3. Reordering Part I chapters in `scripts/opds/book-order.json`
- **Choice:** Arrange `scripts/opds/book-order.json` as:
  1. `lwp-transport` — Bluetooth Hub Connection
  2. `vehicle-calibration` — Steering & Speed Calibration
  3. `calibration-ui-controls` — Calibration Distance Ruler
  4. `vehicle-session` — Session Controls & Logging
  5. `vehicle-driver` — Driving, Braking & Safety
  6. `vehicle-catalog` — Vehicle Presets
  7. `hub-profiles` — Remembered Hub Profiles
  8. `hub-imu-telemetry` — Heading Telemetry
  9. `drive-stall-detection` — Drive Stall Protection
  10. `bench-test-ui` — Hardware Bench Workspace
  11. `quality-gates` — Quality Gates & Delivery
  12. `openspec-ebook-opds` — Specification E-Book & OPDS Feed
- **Rationale:** Groups core transport, calibration, session, and driving capabilities up front in logical reader progression before catalog/profile/telemetry details and workspace/tooling specs.

## Risks / Trade-offs

- **[Requirement text length warning in `openspec validate`]** → *Mitigation:* Keep the updated `Command send timeout` requirement text under `500` characters (`~449` characters) and verify with `openspec validate --all --strict`.
- **[Unexpected `##` splitting in EPUB3]** → *Mitigation:* Demote `## ` to `### ` in `formatGlossaryBody()` and assert heading hierarchy and absence of duplicate `# Glossary` headings in `scripts/opds/assemble.test.ts`.
- **[Pandoc unavailable locally]** → *Mitigation:* Verify generated Markdown structure via `assembleBook` + `loadOpenSpecInputs` directly in Node and test suites (`assemble.test.ts`, `opds-feed.test.ts`), while `.github/workflows/publish-opds.yml` runs full Pandoc EPUB compilation in CI.
