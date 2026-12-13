# Design

## Context

See `proposal.md` for motivation. Currently:
- `scripts/opds/assemble.ts` strips `Requirement:` and `Scenario:` prefixes inside `formatMergedSpecBody()` (lines 129–139), while `formatDeltaSpecBody()` strips `Requirement:` from `#### ${badge} ...` (lines 176–188) and keeps `**Scenario: ...**` (line 192).
- `scripts/opds/build.ts` invokes Pandoc with `--toc --toc-depth=2 --split-level=2`, so only level-1 (`# Part ...`) and level-2 (`## <chapter>`) headings appear in the EPUB Table of Contents; level-3 and level-4 headings never pollute the TOC.
- The runtime and CI behavior behind the newly added scenarios across `lwp-transport`, `vehicle-catalog`, `quality-gates`, and `openspec-ebook-opds` is already implemented in `src/lwp/adapter.ts`, `src/core/catalog.ts`, `.github/workflows/ci-cd.yml`, `.github/workflows/publish-opds.yml`, and `scripts/opds/assemble.ts`.

## Goals / Non-Goals

**Goals:**
- Preserve explicit `Requirement:` and `Scenario:` labels in compiled e-book output across both Part I merged specs and Part II+ delta specs while still stripping redundant `# ... Specification`, `## Purpose`, and `## Requirements` wrapper headings.
- Keep `scripts/opds/assemble.test.ts` and runtime/generator unit tests aligned with every added scenario without adding unit tests for build or CI config files (`openspec/config.yaml`).

**Non-Goals:**
- Re-introducing `## Purpose` or `## Requirements` wrapper headings in the compiled e-book.
- Modifying `scripts/opds/epub.css`, `scripts/opds/opds-feed.ts`, `.github/workflows/*.yml`, `src/lwp/adapter.ts`, or `src/core/catalog.ts` runtime behavior (only aligning spec coverage and e-book Markdown formatting).

## Decisions

1. **Preserve `Requirement:` and `Scenario:` labels in `scripts/opds/assemble.ts`:**
   - In `formatMergedSpecBody(markdown)`: continue omitting `# ...`, `## Purpose`, and `## Requirements`, and emit:
     - `### Requirement: ${reqMatch[1].trim()}` for `^###\s+Requirement:\s*(.+)$`
     - `#### Scenario: ${scenMatch[1].trim()}` for `^####\s+Scenario:\s*(.+)$`
   - In `formatDeltaSpecBody(markdown)`: emit `#### ${badge} Requirement: ${reqMatch[1].trim()}` alongside the existing `**Scenario: ${scenMatch[1].trim()}**`.
   - *Rationale:* Readers see consistent `Requirement:` and `Scenario:` cues across both Part I and Part II+ without needing CSS hacks or crowding the two-level TOC (`--toc-depth=2`).
   - *Alternative considered:* Styling `h3`/`h4` with CSS `::before` pseudo-elements in `scripts/opds/epub.css`. Rejected because some e-reader engines strip or mis-wrap generated `content:` prefixes, whereas plain Markdown headings work reliably across Pandoc and KOReader.

2. **Test coverage alignment (`scripts/opds/assemble.test.ts`, `src/lwp/adapter.test.ts`, `src/core/catalog.test.ts`):**
   - Update `scripts/opds/assemble.test.ts` assertions so `assembleBook()` tests assert `### Requirement: ...`, `#### Scenario: ...`, and `#### [ADDS|MODIFIES|REMOVES] Requirement: ...` (replacing the old `not.toContain('### Requirement:')` / `not.toContain('#### Scenario:')` checks).
   - Verify whether `src/lwp/adapter.test.ts` explicitly tests non-timeout ordinary write failure keeping the BLE connection open (`Non-timeout failure on an ordinary command keeps Bluetooth connected`); add a targeted unit test if missing during apply.
   - Verify `src/core/catalog.test.ts` covers omitted and unrecognized `legoSetId` inputs separately (already covered in `falls back to 42124 when legoSetId is omitted or unknown`).
   - Per `openspec/config.yaml`, workflow files (`.github/workflows/ci-cd.yml`, `.github/workflows/publish-opds.yml`) are verified via inspection rather than unit-tested.

## Risks / Trade-offs

- **[Slightly longer requirement/scenario headings on narrow 6-inch screens]** → `scripts/opds/epub.css` already applies `overflow-wrap: break-word` on `h3`/`h4` and keeps `break-after: avoid`, so headings wrap cleanly onto a second line without orphan breaks.
