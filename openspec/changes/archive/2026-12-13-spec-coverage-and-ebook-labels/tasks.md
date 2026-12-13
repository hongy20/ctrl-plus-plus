# Tasks

## 1. E-Book Heading Labels

- [x] 1.1 Update `formatMergedSpecBody()` and `formatDeltaSpecBody()` in `scripts/opds/assemble.ts` to preserve `Requirement:` and `Scenario:` labels (`### Requirement: ...`, `#### Scenario: ...`, and `#### [ADDS|MODIFIES|REMOVES] Requirement: ...`) while continuing to omit top-level `#`, `## Purpose`, and `## Requirements` wrapper headings, and verify `scripts/opds/assemble.test.ts` passes with updated assertions covering Part I labels, delta labels, and omitted intermediate parts.

## 2. Spec Scenario Coverage Audit & Verification

- [x] 2.1 Audit `src/lwp/adapter.test.ts` and `src/core/catalog.test.ts` against every scenario in `lwp-transport` and `vehicle-catalog` (adding a unit test in `src/lwp/adapter.test.ts` confirming an ordinary non-timeout send rejection keeps Bluetooth connected for subsequent queued commands, and ensuring omitted vs. unrecognized set IDs are both exercised in `src/core/catalog.test.ts`), verifying `npm test` passes.
- [x] 2.2 Run `openspec validate --all --strict && npm run lint && npm test && npm run build` (plus `node scripts/opds/build.ts` if `pandoc` is installed) and confirm zero validation, lint, test, or build errors.

## Workflow follow-up

- Archive `spec-coverage-and-ebook-labels` (`openspec-archive-change`) after implementation and verification so the updated specs merge into `openspec/specs/`.
