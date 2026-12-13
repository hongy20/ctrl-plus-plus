# Proposal

## Why

Reading Ctrl++ OpenSpec documentation directly on GitHub is awkward on a 6-inch e-ink screen. Automatically building a single reflowable EPUB3 and serving it through a static OPDS catalog on GitHub Pages lets KOReader on a Kindle browse and download the latest specifications over Wi-Fi with zero Kindle scripts and zero third-party cloud storage.

## What Changes

- Add an automated documentation publishing pipeline that compiles all merged specifications (`Part I — Current Behavior` in curated reading order) and active proposed changes (`Part II — Proposed Changes (Not Yet Built)`) into a single reflowable EPUB3 with a navigable 2-level Table of Contents and e-ink-friendly styling.
- Expose the generated EPUB via a valid static OPDS 1.2 Atom catalog hosted on GitHub Pages under `/opds/`, triggered automatically on documentation or generator changes to `main` and manually via workflow dispatch, with commit-derived timestamps so KOReader recognizes new builds.
- Update production site publishing and installable web app packaging (`quality-gates`) so main-branch deploys preserve `/opds/` alongside pull request previews and offline navigation fallback excludes `/opds/`.
- Document KOReader OPDS catalog setup in `README.md`.

## Capabilities

### New Capabilities
- `openspec-ebook-opds`: Compiles repository OpenSpec documentation into a single reflowable e-reader EPUB and publishes it via a static OPDS catalog on GitHub Pages for KOReader.

### Modified Capabilities
- `quality-gates`: Preserve the published OPDS directory during production root deploys and exclude `/opds/` from offline web app navigation fallback.

## Impact

- Adds `scripts/opds/` (TypeScript assembler, OPDS feed generator, curated chapter order manifest, e-ink CSS, CLI builder, and unit tests) and `.github/workflows/publish-opds.yml`.
- Updates `.github/workflows/ci-cd.yml`, `vite.config.ts`, `vite.config.test.ts`, `tsconfig.json`, and `README.md`.
- Relies solely on GitHub Actions and GitHub Pages with zero external hosts or third-party cloud dependencies.
