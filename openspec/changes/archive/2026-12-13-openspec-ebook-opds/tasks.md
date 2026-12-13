# Tasks

## 1. Book Assembler & E-Ink Stylesheet

- [x] 1.1 Add `"scripts"` to `tsconfig.json` `include`, create `scripts/opds/book-order.json` (curated Part I chapter order) and `scripts/opds/epub.css` (monochrome e-ink styles with wrapped long lines and boxed `.proposed-notice` callouts), and verify `npm run lint` passes.
- [x] 1.2 Implement `scripts/opds/assemble.ts` (intro with date/SHA, Part I curated specs + alphabetical fallback + `{#spec-<id>}` anchors, Part II active `[PROPOSED]` changes excluding `archive/`/`design.md`/`tasks.md` body with task-progress badge, proposal Why/What Changes, and `[ADDS]`/`[MODIFIES]`/`[REMOVES]` badges with Part I links) with unit tests in `scripts/opds/assemble.test.ts`; verify `npm test` passes.
- [x] 1.3 Fix EPUB formatting & status grouping: suppress duplicate TOC `<ol>` numbering and paragraph `text-indent` in `scripts/opds/epub.css`, add `openspec-ebook-opds` to `scripts/opds/book-order.json`, and separate active changes into Implemented, In-Progress, and Proposed parts (omitting empty intermediate parts) in `scripts/opds/assemble.ts`, `scripts/opds/opds-feed.ts`, `scripts/opds/build.ts`, and `.github/workflows/publish-opds.yml` with updated unit tests.

## 2. Static OPDS 1.2 Atom Feed Generator

- [x] 2.1 Implement `scripts/opds/opds-feed.ts` (valid Atom 1.0 / OPDS 1.2 XML with XML escaping, `buildReleaseEpubUrl()`, absolute HTTPS GitHub Pages catalog links, GitHub Release `application/epub+zip` acquisition URL, stable book title, commit-derived `updated` timestamp, and readable summary) with unit tests in `scripts/opds/opds-feed.test.ts`; verify `npm test` passes.

## 3. CLI E-Book Builder

- [x] 3.1 Implement `scripts/opds/build.ts` (runnable directly via `node scripts/opds/build.ts` on Node >= 26, computing `specs-YYYY-MM-DD-<sha>`, reading latest git commit date/SHA on `openspec/`, invoking `pandoc --from markdown --to epub3 --toc --toc-depth=2 --split-level=2 --css=scripts/opds/epub.css`, writing `dist-opds/ctrl-plus-plus-specs.epub` and `dist-opds/catalog.xml`, emitting `--github-output` metadata, and verifying EPUB zip structure + XML well-formedness); verify build succeeds end-to-end when `pandoc` is installed.

## 4. GitHub Releases, Pages & Publishing Workflow

- [x] 4.1 Add `OPDS_NAVIGATE_FALLBACK_DENYLIST` (`/^\/ctrl-plus-plus\/opds\//`) to `vite.config.ts` and unit tests in `vite.config.test.ts`; verify `npm test` and `npm run build` pass and generated `dist/sw.js` excludes `/ctrl-plus-plus/opds/`.
- [x] 4.2 Update `.github/workflows/ci-cd.yml` `deploy-pages` cleanup to preserve `! -name 'opds'` alongside `! -name 'pr-preview'`, and create `.github/workflows/publish-opds.yml` triggered on `main` pushes touching `openspec/**`, `scripts/opds/**`, or the workflow file plus `workflow_dispatch` to upload `ctrl-plus-plus-specs.epub` to versioned GitHub Release `specs-YYYY-MM-DD-<sha>` first and publish only `catalog.xml` to `gh-pages/opds/`; verify YAML syntax parses cleanly.

## 5. KOReader Setup Documentation

- [x] 5.1 Add a "Reading Specifications on Kindle (KOReader OPDS)" section to `README.md` with the single public feed URL (`https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml`), step-by-step KOReader instructions, and explanation that versioned EPUBs live on GitHub Releases with zero per-release Kindle steps; verify URL and steps match the published path.

## 6. Full Verification

- [x] 6.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build && node scripts/opds/build.ts` and confirm zero errors or warnings.

## Workflow follow-up

- After merging to `main` and verifying the `Publish OpenSpec OPDS` GitHub Actions run creates the versioned GitHub Release and publishes `opds/catalog.xml` on `gh-pages`, smoke-test `https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml` directly in KOReader on a physical Kindle over Wi-Fi to confirm catalog browsing, GitHub Release 302 redirect download, TOC navigation, and Part I/II legibility.
- Archive `openspec-ebook-opds` via `openspec-archive-change` once verified.
