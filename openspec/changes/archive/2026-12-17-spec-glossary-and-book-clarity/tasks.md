# Tasks

## 1. Shared Glossary & E-Book Order

- [x] 1.1 Create `openspec/glossary.md` defining core command, state, safety, calibration, sensor, and profile terms in clear simplified English and verify `openspec validate --all --strict` stays clean.
- [x] 1.2 Reorder `scripts/opds/book-order.json` so `vehicle-calibration`, `calibration-ui-controls`, `vehicle-session`, and `vehicle-driver` appear immediately after `lwp-transport`, and verify JSON formatting and entry count.

## 2. E-Book Assembler & Verification

- [x] 2.1 Update `scripts/opds/assemble.ts` (`AssembleBookOptions`, `assembleBook`, `loadOpenSpecInputs`) to load and include `openspec/glossary.md` as `# Glossary {#glossary}` between `# Introduction` and `# Part I: Current Behavior`, demoting `##` headings to `###`, and verify `npm run lint` passes.
- [x] 2.2 Add unit tests in `scripts/opds/assemble.test.ts` covering glossary inclusion, missing/empty glossary omission, `loadOpenSpecInputs` glossary loading, and the updated `book-order.json` sequence, and verify `npm test` passes.
- [x] 2.3 Verify full checks (`openspec validate --all --strict && npm run lint && npm test && npm run build`) and inspect assembled book headings in Node without leaving temporary files.

## Workflow follow-up

- Sync the delta specs to `openspec/specs/` and archive `spec-glossary-and-book-clarity`.
