# Design

## Context

See `proposal.md` for motivation. This repository maintains 12 merged specifications under `openspec/specs/` and 10 delta specifications across 4 active unarchived changes (`autonomous-u-turn`, `battery-curves-and-estop-guard`, `imu-heading-hold`, `mobile-cockpit-ui`). All specs were already refactored to behavior-first plain language (`2026-12-13-behavior-first-specs`) and strict OpenSpec validation (`<= 500` character requirement text, `>= 50` character `## Purpose`), and compile cleanly into an EPUB3 e-book via `scripts/opds/assemble.ts`.

## Goals / Non-Goals

**Goals:**
- Enforce `ASD-STE100 Simplified Technical English` authoring guidelines across all future specs via `openspec/config.yaml` (`rules.specs`).
- Standardize all 12 merged specs (including `## Purpose` summaries) and all 10 active-change delta specs on ASD-STE100 style without changing requirement headings, scenario coverage, or behavioral thresholds.
- Keep `openspec validate --all --strict` and the EPUB assembler (`scripts/opds/assemble.ts`) green with zero runtime code changes.

**Non-Goals:**
- Changing `context` or rewriting non-spec OpenSpec artifacts (`proposal.md`, `design.md`, `tasks.md`), code comments, or UI copy.
- Integrating an external licensed ASD-STE100 dictionary tool; compliance relies on the configured authoring rule and automated structural/style audits (sentence length, voice/idiom checks, term consistency, requirement cap).
- Altering any existing `### Requirement:` heading names, scenario counts, or behavioral requirements.

## Decisions

### 1. Authoring guardrail in `openspec/config.yaml` (`rules.specs`)
- **Choice:** Add a quoted string rule under `rules.specs` (rather than `context`) so only specification files follow ASD-STE100 constraints while technical design docs remain free to describe algorithms, formulas, and code contracts:
  `"Write specs in ASD-STE100 Simplified Technical English style: use active voice, short single-idea sentences (<=25 words descriptive, <=20 procedural), simple present tense, consistent domain Technical Names, and <=3-word noun clusters, while keeping OpenSpec \`SHALL\` and \`WHEN\`/\`THEN\` keywords."`
- **Rationale:** Quoting the scalar prevents YAML from parsing `: ` as a mapping entry and ensures `openspec instructions specs --json` surfaces the rule cleanly.

### 2. Project Technical Names and STE100 style conventions
- **Approved Technical Names & UI literals:** Preserve domain Technical Names (`hub`, `vehicle`, `emergency stop`, `telemetry watchdog`, `heading hold`, `steering calibration`, `speed correction`, `tire diameter`, `bench workspace`, `OPDS`, `EPUB3`, `KOReader`) and exact UI/test string literals (`E-STOP`, `Resume`, `Steering Cal: --`, `Blocked: drive stalled`, `Heading Hold`, `Tweak / Calibrate`, `Start 1m Speed Cal`, `Save Speed Cal`, `Copy Trace`).
- **Standardized terminology & US spelling:** Replace inconsistent abbreviations and British spellings with single canonical forms:
  - `Bluetooth` (instead of mixing `BLE` and `Bluetooth`)
  - `center` / `centered` / `centers` (instead of `centre` / `centred` / `centres`)
  - `shows` (for UI/readout visibility instead of mixing `renders`, `displays`, `exposes`)
  - `reports` (for error surfacing instead of `throws`)
  - `cancels` / `canceled` (consistent US spelling)
  - Remove informal idioms (`jumps to the front`, `cuts ahead`, `fires`, `snaps back`, `wins over`, `crawling`, `nudges`).
- **Sentence & cluster discipline:**
  - Active voice with explicit subjects (`the system`, `the user`, `the operator`, `the workspace`, `the app`, `the vehicle`).
  - Short single-idea sentences (`<= 25` words descriptive, `<= 20` words procedural), using periods instead of semicolons (`;`) or em-dashes (`—`).
  - Noun clusters limited to `<= 3` nouns using prepositional phrases (`of`, `for`, `with`).
  - Preserve OpenSpec structure (`SHALL`/`MUST`, `- **WHEN**`/`- **THEN**`, `<= 500` character requirement text, `>= 50` character `## Purpose`).

### 3. Sync & archive strategy across merged and active specs
- **Choice:** Rewrite the 12 merged specs via `ste100-spec-rewrite/specs/<cap>/spec.md` (`## MODIFIED Requirements`), update all 10 active-change delta specs directly during `openspec-apply-change`, audit all 22 spec files programmatically for length/term/parity compliance, then sync and archive `ste100-spec-rewrite` into `openspec/specs/` while rewriting each merged `## Purpose` block into ASD-STE100 during archive.
- **Alternatives considered:**
  - *Directly editing `openspec/specs/*` without a change:* Rejected because project rules require OpenSpec spec changes to flow through a proposal and sync/archive workflow.
  - *Rewriting only merged specs:* Rejected because active change delta specs (`battery-curves-and-estop-guard`, `imu-heading-hold`, `autonomous-u-turn`, `mobile-cockpit-ui`) would drift in style and conflict when synced later (`battery-curves-and-estop-guard` modifies existing requirements in `bench-test-ui`, `hub-profiles`, `vehicle-driver`, and `vehicle-session`).

## Risks / Trade-offs

- **[Requirement or scenario drift during prose rewrite]** → *Mitigation:* Preserve every `### Requirement:` heading verbatim and run an automated Node.js parity check confirming exact requirement count, requirement heading match, and scenario count match against pre-rewrite baselines.
- **[Shared requirement mismatch in `battery-curves-and-estop-guard`]** → *Mitigation:* Rewrite `battery-curves-and-estop-guard` delta specs together with the merged specs so shared requirement headings and unchanged scenarios match verbatim.
- **[E-book assembler regressions]** → *Mitigation:* Keep `### Requirement:`, `#### Scenario:`, `## Purpose`, and status tags untouched, and run full `npm test` (which includes `scripts/opds/assemble.test.ts`).
