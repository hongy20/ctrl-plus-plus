# Design

## Context

See `proposal.md` for motivation. Currently, all 11 merged specifications under `openspec/specs/` and all 4 in-flight changes (`autonomous-u-turn`, `battery-curves-and-estop-guard`, `imu-heading-hold`, `mobile-cockpit-ui`) mix product behavior with internal implementation artifacts: TypeScript file paths, class and method signatures, LWP protocol opcodes/port hex bytes, tuning-constant export requirements, and repository coding conventions. In addition, `battery-curves-and-estop-guard` currently fails `openspec validate --all --strict` due to omitted scenarios in its `bench-test-ui` `MODIFIED` block, and both `battery-curves-and-estop-guard` and `imu-heading-hold` target requirements in merged specs that are being refactored here.

## Goals / Non-Goals

**Goals:**
- Establish consistent, behavior-first, plain-language requirements across all 11 merged capability specs and all 4 active changes.
- Preserve every implementation constant, formula, API signature, and architectural contract required by active changes inside each change's `design.md` before removing it from `specs/`.
- Add a durable `rules.specs` authoring guardrail in `openspec/config.yaml` so future specifications follow the same behavior-first standard.
- Leave `openspec validate --all --strict` passing with zero errors and zero warnings after archive and post-archive delta alignment.

**Non-Goals:**
- Changing runtime TypeScript/React code, Vitest tests, ESLint config, or CI/CD workflows.
- Altering Ctrl++ vehicle control or safety behavior.
- Implementing EPUB generation and OPDS feed publishing (handled separately in `openspec-ebook-opds`).

## Decisions

1. **Behavior-first content boundary:**
   - *Keep in specs:* Observable product behaviors, error/rejection conditions, state invariants, and user-meaningful thresholds (for example: `10%` low-battery cutoff, `20%` warning threshold, `1.0 m` speed calibration, `0.80 m` to `1.20 m` ruler in `1 cm` steps, `40 cm` straight-roll trim / `20 cm` minimum clear space / up to `3` attempts / `15°` early-veer cutoff, `80%` automated coverage gate, `10` named LED colors, and `42124` stock hardware layout).
   - *Move or drop:* Source file paths (`src/...`, `.github/...`), TypeScript identifiers/method signatures, LWP hex bytes/packet layouts, internal math formulas, constant-export requirements, mock test doubles, and pure coding/repo conventions (`as const` over `enum`, `engines.node` matching, no `wc -l` line caps, ESLint import boundary paths — already enforced by project tooling and `AGENTS.md`).
   - *Alternative considered:* Keeping platform specs (`lwp-transport`, `vehicle-session`, `quality-gates`) technical in an appendix. Rejected so every spec reads uniformly for non-technical readers without coding trivia.

2. **Use `MODIFIED` where titles and scenario titles are already plain-language; use `REMOVED` + `ADDED` where titles or scenario titles contain code jargon:**
   - `openspec validate --strict` rejects any `MODIFIED` requirement that omits a scenario title from the current main spec. Where existing requirement and scenario titles are already plain-language (including `hub-profiles` and `vehicle-driver`'s `Low-battery cutoff protection`), keeping `MODIFIED` preserves links cleanly; where requirement or scenario titles embed code symbols (e.g., `VehicleSession`, `runSpeedCalibration`, `GATT_WRITE_TIMEOUT_MS`), pairing `REMOVED` + `ADDED` avoids validator conflicts and cleans up the headings for e-book navigation.

3. **Preserve technical specifications in active changes' `design.md` before stripping them from specs:**
   - Before rewriting any active change's `specs/`, audit its `design.md` and copy over any constant tables, exact numeric values, voltage curves, Web API details, or session/bench signatures that previously lived only in `specs/`.
   - *Alternative considered:* Dropping technical constants completely without saving them in `design.md`. Rejected because implementing agents rely on exact values when building active changes via `openspec-apply-change`.

4. **Archive-synchronized update order for `battery-curves-and-estop-guard` and main-spec `## Purpose` sections:**
   - Non-conflicting active changes (`autonomous-u-turn`, `mobile-cockpit-ui`, `imu-heading-hold`) only add new capabilities or add a new requirement to `vehicle-calibration`, so their specs can be rewritten and strictly validated prior to archiving `behavior-first-specs`.
   - OpenSpec ignores `## Purpose` in existing-capability delta specs, and `battery-curves-and-estop-guard` modifies requirements being renamed by `behavior-first-specs` (`bench-test-ui` and `vehicle-session`). Therefore, `behavior-first-specs` archives first, followed immediately in the same implementation PR by updating the 11 main-spec `## Purpose` paragraphs and rewriting `battery-curves-and-estop-guard`'s deltas (including restoring all scenarios in `Hardware bench test workspace` to resolve its pre-existing strict-validation error).

5. **Durable `rules.specs` rule in `openspec/config.yaml`:**
   - Add explicit `rules.specs` guidance instructing authors to write requirements strictly around observable behavior, avoid file paths/code identifiers/hex bytes/constant-export lists/coding conventions, and keep requirement descriptions concise (`<= 500` characters).

## Risks / Trade-offs

- **[AI agents implementing active changes lose exact constant names or signatures]** → Mitigation: audit and copy every stripped constant and API signature into each active change's `design.md` before rewriting its delta specs.
- **[Temporary validation red state between archiving `behavior-first-specs` and rewriting `battery-curves-and-estop-guard`]** → Mitigation: execute the archive, main-spec `## Purpose` updates, and `battery-curves-and-estop-guard` rewrite together in the same implementation branch/PR, finishing with `openspec validate --all --strict`.
- **[Future specs regress into code-heavy wording]** → Mitigation: enforce the standard via `rules.specs` in `openspec/config.yaml`, surfaced automatically by `openspec instructions specs`.

## Migration Plan

1. Add `rules.specs` to `openspec/config.yaml`.
2. Audit `design.md` in all 4 active changes and preserve any technical details currently only in their `specs/`.
3. Rewrite specs for `autonomous-u-turn`, `imu-heading-hold`, and `mobile-cockpit-ui` and verify each passes strict validation.
4. Archive `behavior-first-specs` to update `openspec/specs/*`.
5. Update the 11 main-spec `## Purpose` sections and rewrite `battery-curves-and-estop-guard`'s deltas against the archived requirement names.
6. Verify `openspec validate --all --strict && npm run lint && npm test && npm run build`.
