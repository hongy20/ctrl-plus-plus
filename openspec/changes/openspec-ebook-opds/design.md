# Design

## Context

See `proposal.md` for motivation. Repository constraints and existing infrastructure:
- GitHub Pages currently serves `https://hongy20.github.io/ctrl-plus-plus/` from the `gh-pages` branch root (`build_type: legacy`, HTTPS enforced).
- `.github/workflows/ci-cd.yml` publishes `./dist` to `gh-pages` root on pushes to `main`, wiping top-level directories except `.git` and `pr-preview/`.
- `vite.config.ts` enables `vite-plugin-pwa` with `workbox.navigateFallbackDenylist` currently matching only `/^\/ctrl-plus-plus\/pr-preview\//`.
- `package.json` specifies `engines.node >= 26.0.0` (Node v26 supports native TypeScript stripping via `node scripts/opds/build.ts` with zero extra runtime packages), and `tsconfig.json` uses `"allowImportingTsExtensions": true`, `"noEmit": true`, and strict typechecking.
- `pandoc` (`3.1.x` on Ubuntu runners) is available via `apt-get` and generates clean EPUB3 directly from Markdown + CSS without requiring npm Pandoc wrappers or Chromium/LaTeX.

## Goals / Non-Goals

**Goals:**
- Compile all merged specs (`openspec/specs/*/spec.md`) and active changes (`openspec/changes/*/`, excluding `archive/`) into one reflowable EPUB3 tailored for a 6-inch monochrome e-ink screen.
- Expose a static OPDS 1.2 Atom 1.0 catalog and the EPUB under `/opds/` on `gh-pages` so KOReader can discover, download, and recognize new builds automatically.
- Keep `ci-cd.yml` (`deploy-pages`), `pr-preview/`, and PWA navigation fallback isolated from `/opds/`.
- Add zero new npm dependencies and enforce linting, typechecking, and unit tests on the generator modules.

**Non-Goals:**
- Generating per-capability separate EPUB downloads or an HTML documentation website.
- Embedding `design.md` or raw `tasks.md` checklists into the e-book (they are implementation-heavy and undercut behavior-first readability).
- Server-side runtime, Kindle scripts, or third-party cloud storage (Dropbox/WebDAV).

## Architecture

```text
openspec/specs/*/spec.md + openspec/changes/* (excluding archive/)
        |
        v  scripts/opds/assemble.ts (Markdown + YAML metadata)
        v  pandoc 3.x (--to epub3 --toc --toc-depth=2 --split-level=2 --css=epub.css)
dist-opds/ctrl-plus-plus-specs.epub
        +
dist-opds/catalog.xml  <-- scripts/opds/opds-feed.ts (git log -1 timestamp on openspec/)
        |
        v  .github/workflows/publish-opds.yml (gh-pages/opds/ atomic push)
https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml  <-- KOReader over Wi-Fi
```

## Decisions

1. **Module layout under `scripts/opds/` (Node v26 native TypeScript + zero new npm deps)**
   - **`scripts/opds/book-order.json`**: Ordered array of `{ id, title }` entries defining the Part I curated reading sequence:
     1. `lwp-transport` ("Bluetooth Hub Connection")
     2. `vehicle-catalog` ("Vehicle Presets")
     3. `hub-profiles` ("Remembered Hub Profiles")
     4. `hub-imu-telemetry` ("Heading Telemetry")
     5. `vehicle-calibration` ("Steering & Speed Calibration")
     6. `vehicle-driver` ("Driving, Braking & Safety")
     7. `drive-stall-detection` ("Drive Stall Protection")
     8. `vehicle-session` ("Session Controls & Logging")
     9. `bench-test-ui` ("Hardware Bench Workspace")
     10. `calibration-ui-controls` ("Calibration Distance Ruler")
     11. `quality-gates` ("Quality Gates & Delivery")
     Any newly added merged spec not listed in `book-order.json` falls back to a Title-Cased slug and appends alphabetically at the end of Part I so builds never fail.
   - **`scripts/opds/assemble.ts`**: Pure, testable TypeScript module accepting filesystem paths/inputs and returning assembled Markdown + metadata counts (`specCount`, `changeCount`):
     - **Front matter / Intro:** Explains the two-part structure ("Current Behavior" vs. "Proposed Changes — Not Yet Built"), build date, and short commit SHA.
     - **Part I (`# Part I: Current Behavior`):** Emits each merged spec as a level-2 chapter with explicit anchor `{#spec-<id>}`, strips redundant `Requirement: ` / `Scenario: ` label boilerplate while promoting requirements to `###` and scenarios to `####`, keeping TOC depth clean at 2 levels (`--toc-depth=2`).
     - **Part II (`# Part II: Proposed Changes (Not Yet Built)`):** Scans `openspec/changes/*` excluding `archive/`. For each active change, emits `## [PROPOSED] <Human Title> {#change-<id>}` followed by a `<div class="proposed-notice">` callout box (`Proposed — not yet implemented · X/Y tasks complete`), extracts `## Why` and `## What Changes` from `proposal.md`, skips `design.md` and raw `tasks.md` checklists, and renders each delta spec with `[ADDS]`, `[MODIFIES]`, and `[REMOVES]` headings—linking modified capabilities back to `[Part I](#spec-<cap-id>)`. When zero active changes exist, emits a short notice instead of an empty section.
   - **`scripts/opds/opds-feed.ts`**: Pure TypeScript generator producing OPDS 1.2 / Atom 1.0 XML (`xmlns="http://www.w3.org/2005/Atom"`, `xmlns:dc="http://purl.org/dc/terms/"`):
     - Proper XML character escaping (`&`, `<`, `>`, `"`, `'`).
     - Absolute HTTPS URLs: `https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml` (`rel="self"` and `rel="start"` with `type="application/atom+xml;profile=opds-catalog;kind=acquisition"`) and `https://hongy20.github.io/ctrl-plus-plus/opds/ctrl-plus-plus-specs.epub` (`rel="http://opds-spec.org/acquisition"` with `type="application/epub+zip"`).
     - Stable EPUB filename (`ctrl-plus-plus-specs.epub`) so KOReader replaces older local copies cleanly.
     - `<updated>` timestamp derived from `git log -1 --format=%cI -- openspec` (ISO-8601 UTC) so KOReader recognizes genuine doc updates rather than spurious workflow reruns.
     - `<summary>` listing build date, short commit SHA, Part I spec count, and Part II active change count.
   - **`scripts/opds/epub.css`**: E-ink monochrome stylesheet using solid borders and left rules (no reliance on color) for `.proposed-notice` callouts and delta badges, `overflow-wrap: break-word` and `white-space: pre-wrap` on `code`/`pre`, comfortable margins, and clean paragraph spacing for 6-inch screens.
   - **`scripts/opds/build.ts`**: CLI entrypoint invoked directly by `node scripts/opds/build.ts`. Runs `assembleBook()`, executes `pandoc` (`--from markdown --to epub3 --toc --toc-depth=2 --split-level=2 --css=scripts/opds/epub.css --metadata title=...`), runs `buildOpdsFeed()`, writes outputs into `dist-opds/`, and validates that the generated EPUB zip contains `mimetype` + `EPUB/nav.xhtml` (or `toc.ncx`) and `catalog.xml` is non-empty well-formed Atom XML.
   - **`scripts/opds/assemble.test.ts` & `scripts/opds/opds-feed.test.ts`**: Vitest unit tests located under `scripts/opds/` (keeping `src/` coverage gates untouched), while adding `"scripts"` to `tsconfig.json`'s `include` array so `eslint . && tsc --noEmit` verifies all generator code and tests.

2. **Dedicated GitHub Actions workflow `.github/workflows/publish-opds.yml`**
   - *Triggers:* `push` to `main` filtered on `paths: ['openspec/**', 'scripts/opds/**', '.github/workflows/publish-opds.yml']`, plus `workflow_dispatch`.
   - *Checkout & tooling:* `actions/checkout@v7` with `fetch-depth: 0` (needed for `git log -1 -- openspec` timestamp and commit SHA), `actions/setup-node@v7` with `node-version-file: 'package.json'`, `sudo apt-get update && sudo apt-get install -y pandoc`, then run `node scripts/opds/build.ts` (zero npm runtime dependencies needed).
   - *Concurrency & safe `gh-pages` updates:* Use `concurrency: { group: opds-publish, cancel-in-progress: false }` to serialize overlapping OPDS runs within this workflow, and update ONLY `opds/` on `gh-pages` using the same 3-retry atomic fetch/commit/push loop as `.github/workflows/ci-cd.yml` (because GitHub Actions concurrency groups are per-workflow, disjoint paths plus retries prevent races when `ci-cd.yml` and `publish-opds.yml` run together).

3. **Preserving `/opds/` in `ci-cd.yml` and `vite.config.ts`**
   - Update `.github/workflows/ci-cd.yml` (`deploy-pages`, line 94) to add `! -name 'opds'` alongside `! -name 'pr-preview'` when pruning stale root files.
   - Update `vite.config.ts` to export `OPDS_NAVIGATE_FALLBACK_DENYLIST = [/^\/ctrl-plus-plus\/opds\//]` and include it in `workbox.navigateFallbackDenylist` (tested in `vite.config.test.ts`), preventing production service workers from intercepting direct browser visits to `/ctrl-plus-plus/opds/catalog.xml`.

4. **KOReader User Documentation (`README.md`)**
   - Add a short section documenting the feed URL (`https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml`) and KOReader menu steps (`Search / Tools -> OPDS catalog -> + -> enter URL -> browse and download`).

## Risks / Trade-offs

- **[GitHub Pages serves `.xml` as `application/xml` rather than `application/atom+xml;profile=opds-catalog`]** → KOReader's OPDS client parses standard Atom XML regardless of profile parameter. Mitigation: verify directly on a physical Kindle running KOReader over Wi-Fi as a post-merge check.
- **[GitHub Pages CDN caching (~1–10 minutes) delays seeing a brand-new commit]** → Acceptable for documentation; `<updated>` and `<summary>` commit SHA let the reader confirm exactly which version was downloaded.
- **[Untested Pandoc version skew between Ubuntu runners]** → Stick to standard Pandoc 3.x EPUB3 flags (`--to epub3`, `--toc`, `--toc-depth=2`, `--split-level=2`, `--css`) and verify EPUB archive structure in `build.ts`.
