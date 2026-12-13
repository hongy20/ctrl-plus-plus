# Proposal

## Why

The compiled OpenSpec e-book currently strips `Requirement:` and `Scenario:` labels in Part I (while keeping `**Scenario: ...**` in active-change deltas), flattening visual hierarchy on monochrome e-ink screens. Meanwhile, reviewing `lwp-transport`, `vehicle-catalog`, `quality-gates`, and `openspec-ebook-opds` against the scenario-coverage rule in `openspec/config.yaml` surfaced several requirement branches and exceptions lacking dedicated scenarios, along with minor wording mismatches.

## What Changes

- Preserve explicit `Requirement:` and `Scenario:` labels on compiled e-book headings across Part I and active-change sections while keeping redundant top-level specification, purpose, and requirements wrapper headings omitted.
- Complete scenario coverage and clarify requirement wording across `lwp-transport`, `vehicle-catalog`, `quality-gates`, and `openspec-ebook-opds`:
  - `lwp-transport`: align the link-loss requirement statement with non-timeout ordinary command failures.
  - `vehicle-catalog`: split the combined fallback scenario into distinct omitted-identifier and unrecognized-identifier catalog scenarios.
  - `quality-gates`: add explicit scenarios for main-branch lint/type failures, clean lint passes, failing unit/integration tests, passing test/coverage runs, open-PR production build checks, failed-check publish blocks, failed-check PR preview skips, and clean cleanup when no preview exists.
  - `openspec-ebook-opds`: specify explicit `Requirement:` and `Scenario:` labels in compiled e-book output, add a scenario for omitting empty intermediate active-change parts and renumbering remaining parts sequentially, and add scenarios for idempotent release rebuilds and ignoring non-documentation pushes on `main`.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `lwp-transport`: Align requirement phrasing with non-timeout ordinary failure behavior.
- `vehicle-catalog`: Split omitted and unrecognized vehicle preset fallback into distinct scenarios.
- `quality-gates`: Cover passing checks, main-branch failures, failing test blocks, open-PR build checks, failed-check preview skips, and missing-preview cleanup.
- `openspec-ebook-opds`: Require explicit `Requirement:` and `Scenario:` labels in the compiled e-book and cover empty-part renumbering, idempotent release rebuilds, and non-doc push filtering.

## Impact

- **Specs:** Delta specs for `lwp-transport`, `vehicle-catalog`, `quality-gates`, and `openspec-ebook-opds`.
- **Code & Tests:** Generator and unit-test updates limited to `scripts/opds/assemble.ts` and `scripts/opds/assemble.test.ts` (plus auditing existing unit tests for `lwp-transport`, `vehicle-catalog`, and `openspec-ebook-opds`; no `src/` runtime changes and no unit tests for build/CI configuration files).
