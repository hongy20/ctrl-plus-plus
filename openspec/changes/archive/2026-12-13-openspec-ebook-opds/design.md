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
- Publish each generated EPUB as a versioned GitHub Release (`specs-YYYY-MM-DD-<sha>`) and serve a single-entry static OPDS 1.2 Atom `catalog.xml` under `/opds/` on `gh-pages` pointing to that latest release asset (zero binary `.epub` files committed to `gh-pages`).
- Keep `ci-cd.yml` (`deploy-pages`), `pr-preview/`, and PWA navigation fallback isolated from `/opds/`.
- Add zero new npm dependencies and enforce linting, typechecking, and unit tests on the generator modules.

**Non-Goals:**
- Generating per-capability separate EPUB downloads, an HTML documentation website, or multi-entry historical feed browsing inside KOReader.
- Embedding `design.md` or raw `tasks.md` checklists into the e-book (they are implementation-heavy and undercut behavior-first readability).
- Server-side runtime, Kindle scripts, or third-party cloud storage (Dropbox/WebDAV).

## Architecture

```text
openspec/specs/*/spec.md + openspec/changes/* (excluding archive/)
        |
        v  scripts/opds/assemble.ts (Markdown + YAML metadata)
        v  pandoc 3.x (--to epub3 --toc --toc-depth=2 --split-level=2 --css=epub.css)
dist-opds/ctrl-plus-plus-specs.epub
   |
   +--> GitHub Release: specs-YYYY-MM-DD-<sha>/ctrl-plus-plus-specs.epub
   |
   +--> scripts/opds/opds-feed.ts --> dist-opds/catalog.xml (acquisition -> Release URL)
                                           |
                                           v  gh-pages/opds/catalog.xml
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
     12. `openspec-ebook-opds` ("Specification E-Book & OPDS Feed")
     Any newly added merged spec not listed in `book-order.json` falls back to a Title-Cased slug and appends alphabetically at the end of Part I so builds never fail.
   - **`scripts/opds/assemble.ts`**: Pure, testable TypeScript module accepting filesystem paths/inputs and returning assembled Markdown + metadata counts (`specCount`, `changeCount`, `implementedCount`, `inProgressCount`, `proposedCount`):
     - **Front matter / Intro:** Explains Part I ("Current Behavior") and whichever active-change parts exist with dynamic Roman numerals (`Part II`+), build date, and short commit SHA.
     - **Part I (`# Part I: Current Behavior`):** Emits each merged spec as a level-2 chapter with explicit anchor `{#spec-<id>}`, strips redundant `Requirement: ` / `Scenario: ` label boilerplate while promoting requirements to `###` and scenarios to `####`, keeping TOC depth clean at 2 levels (`--toc-depth=2`).
     - **Active Change Parts (dynamic `Part II`–`Part IV`):** Scans `openspec/changes/*` excluding `archive/`, classifying each change from `countTasks(tasksMarkdown)` into Implemented (`total > 0 && completed === total`, `[IMPLEMENTED]`), In-Progress (`0 < completed < total`, `[IN PROGRESS]`), or Proposed (`completed === 0`, `[PROPOSED]`). Empty intermediate parts are omitted (falling back to `Part II: Proposed Changes` notice when zero active changes exist). Each chapter emits a `<div class="proposed-notice">` status callout box with task counts, extracts `## Why` and `## What Changes` from `proposal.md`, skips `design.md` and raw `tasks.md` checklists, and renders each delta spec with `[ADDS]`, `[MODIFIES]`, and `[REMOVES]` headings—linking modified capabilities back to `[Part I](#spec-<cap-id>)`.
   - **`scripts/opds/opds-feed.ts`**: Pure TypeScript generator producing OPDS 1.2 / Atom 1.0 XML (`xmlns="http://www.w3.org/2005/Atom"`, `xmlns:dc="http://purl.org/dc/terms/"`):
     - Proper XML character escaping (`&`, `<`, `>`, `"`, `'`) and explicit `https://` URL validation (`assertHttpsUrl`).
     - Exports `buildReleaseEpubUrl(repo, releaseTag)` returning `https://github.com/${repo}/releases/download/${releaseTag}/ctrl-plus-plus-specs.epub`.
     - Catalog `self`/`start` links point to `https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml` (`type="application/atom+xml;profile=opds-catalog;kind=acquisition"`), while the single entry's `rel="http://opds-spec.org/acquisition"` link points to the validated explicit `epubUrl` (versioned GitHub Release asset) with `type="application/epub+zip"`.
     - Stable `<entry><title>Ctrl++ Specifications</title>` so KOReader derives the same local `.epub` filename across releases and updates cleanly in place without accumulating old files.
     - `<updated>` timestamp derived from `git log -1 --format=%cI -- openspec` (ISO-8601 UTC) so KOReader recognizes genuine doc updates rather than spurious workflow reruns.
     - `<summary>` listing build date, short commit SHA, Part I spec count, and total active change count.
   - **`scripts/opds/epub.css`**: E-ink monochrome stylesheet using `text-indent: 0` on `p`/`li` (preventing KOReader novel-style first-line indentation), `list-style-type: none` on `nav#toc ol` / `ol.toc` (preventing duplicate `1. 1.` TOC numbering), solid borders and left rules (no reliance on color) for `.proposed-notice` callouts and delta badges, `overflow-wrap: break-word` and `white-space: pre-wrap` on `code`/`pre`, and comfortable margins for 6-inch screens.
   - **`scripts/opds/build.ts`**: CLI entrypoint invoked directly by `node scripts/opds/build.ts`. Accepts `--out-dir`, `--base-url`, `--repo`, `--epub-url`, and `--github-output`; computes deterministic `releaseTag = specs-${buildDate}-${commitSha}`, derives `epubUrl = buildReleaseEpubUrl(repo, releaseTag)` unless overridden, invokes `pandoc` (`--from markdown --to epub3 --toc --toc-depth=2 --split-level=2 --css=scripts/opds/epub.css`), writes `dist-opds/ctrl-plus-plus-specs.epub` + `dist-opds/catalog.xml`, emits workflow outputs when `--github-output` is given, and validates ZIP/TOC/Atom structure.
   - **`scripts/opds/assemble.test.ts` & `scripts/opds/opds-feed.test.ts`**: Vitest unit tests located under `scripts/opds/` (keeping `src/` coverage gates untouched), while adding `"scripts"` to `tsconfig.json`'s `include` array so `eslint . && tsc --noEmit` verifies all generator code and tests.

2. **Dedicated GitHub Actions workflow `.github/workflows/publish-opds.yml`**
   - *Triggers:* `push` to `main` filtered on `paths: ['openspec/**', 'scripts/opds/**', '.github/workflows/publish-opds.yml']`, plus `workflow_dispatch`.
   - *Checkout & tooling:* `actions/checkout@v7` with `fetch-depth: 0` (needed for `git log -1 -- openspec` timestamp and commit SHA), `actions/setup-node@v7` with `node-version-file: 'package.json'`, `sudo apt-get update && sudo apt-get install -y --no-install-recommends pandoc`, then run `node scripts/opds/build.ts --repo "${GITHUB_REPOSITORY}" --github-output "${GITHUB_OUTPUT}"` (zero npm runtime dependencies needed).
   - *Order of operations (Release first, Pages catalog second):* Create or idempotently update GitHub Release `specs-${build_date}-${commit_sha}` with `dist-opds/ctrl-plus-plus-specs.epub` (`gh release view` → `gh release upload --clobber` + `gh release edit`, or `gh release create --target "${GITHUB_SHA}"`) **before** publishing `catalog.xml` to `gh-pages/opds/` so `catalog.xml` never points to a 404 release asset.
   - *Concurrency & safe `gh-pages` updates:* Use `concurrency: { group: opds-publish, cancel-in-progress: false }` to serialize overlapping OPDS runs within this workflow, and write ONLY `${WORK_DIR}/opds/catalog.xml` (removing any stale files inside `opds/`) plus `${WORK_DIR}/.nojekyll` using the same 3-retry atomic fetch/commit/push loop as `.github/workflows/ci-cd.yml`.

3. **Preserving `/opds/` in `ci-cd.yml` and `vite.config.ts`**
   - Update `.github/workflows/ci-cd.yml` (`deploy-pages`, line 94) to add `! -name 'opds'` alongside `! -name 'pr-preview'` when pruning stale root files.
   - Update `vite.config.ts` to export `OPDS_NAVIGATE_FALLBACK_DENYLIST = [/^\/ctrl-plus-plus\/opds\//]` and include it in `workbox.navigateFallbackDenylist` (tested in `vite.config.test.ts`), preventing production service workers from intercepting direct browser visits to `/ctrl-plus-plus/opds/catalog.xml`.

4. **KOReader User Documentation (`README.md`)**
   - Document the single public OPDS feed URL (`https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml`), note that versioned EPUBs are archived under GitHub Releases (`specs-YYYY-MM-DD-<sha>`), and provide one-time KOReader setup steps (`Search -> OPDS catalog -> + -> enter URL -> download`).

## Risks / Trade-offs

- **[GitHub Release downloads issue a 302 HTTPS redirect and `application/octet-stream` header]** → Verified in KOReader's `opdsbrowser.lua` source: KOReader follows HTTPS→HTTPS 302 redirects (only blocking HTTPS→HTTP downgrades) and derives the local `.epub` filename from the Atom `<title>` paired with `<link type="application/epub+zip"/>`. Mitigation: verify end-to-end on a physical Kindle running KOReader over Wi-Fi as a post-merge check.
- **[GitHub Pages serves `.xml` as `application/xml` rather than `application/atom+xml;profile=opds-catalog`]** → KOReader's OPDS client parses standard Atom XML regardless of profile parameter.
- **[GitHub Pages CDN caching (~1–10 minutes) delays seeing a brand-new commit]** → Acceptable for documentation; `<updated>` and `<summary>` commit SHA let the reader confirm exactly which version was downloaded, and releasing the EPUB asset before pushing `catalog.xml` guarantees the asset is live before the feed updates.
- **[Untested Pandoc version skew between Ubuntu runners]** → Stick to standard Pandoc 3.x EPUB3 flags (`--to epub3`, `--toc`, `--toc-depth=2`, `--split-level=2`, `--css`) and verify EPUB archive structure in `build.ts`.
