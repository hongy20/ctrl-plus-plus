# Proposal

## Why

Reading Ctrl++ OpenSpec documentation directly on GitHub is awkward on a 6-inch e-ink screen. Automatically building a single reflowable EPUB3 and serving it through a static OPDS catalog on GitHub Pages lets KOReader on a Kindle browse and download the latest specifications over Wi-Fi with zero Kindle scripts and zero third-party cloud storage.

## What Changes

- Add an automated documentation publishing pipeline that compiles all merged specifications (`Part I — Current Behavior` in curated reading order) and active unarchived changes (separated into `Implemented`, `In-Progress`, and `Proposed` parts by task progress, omitting empty intermediate parts) into a single reflowable EPUB3 with a clean two-level Table of Contents (no duplicate numbering) and unindented monochrome e-ink styling.
- Publish each generated EPUB as a versioned GitHub Release (`specs-YYYY-MM-DD-<sha>`) and expose a single-entry static OPDS 1.2 Atom catalog (`catalog.xml`) on GitHub Pages under `/opds/` pointing to the latest release asset, keeping `gh-pages` free of binary `.epub` files and deriving timestamps from the latest OpenSpec commit.
- Update production site publishing and installable web app packaging (`quality-gates`) so main-branch deploys preserve `/opds/` alongside pull request previews and offline navigation fallback excludes `/opds/`.
- Document KOReader OPDS catalog setup in `README.md`.

## Capabilities

### New Capabilities
- `openspec-ebook-opds`: Compiles repository OpenSpec documentation into a single reflowable e-reader EPUB published on GitHub Releases and indexed by a static OPDS catalog on GitHub Pages for KOReader.

### Modified Capabilities
- `quality-gates`: Preserve the published OPDS directory during production root deploys and exclude `/opds/` from offline web app navigation fallback.

## Impact

- Adds `scripts/opds/` (TypeScript assembler, OPDS feed generator, curated chapter order manifest, e-ink CSS, CLI builder, and unit tests) and `.github/workflows/publish-opds.yml`.
- Updates `.github/workflows/ci-cd.yml`, `vite.config.ts`, `vite.config.test.ts`, `tsconfig.json`, and `README.md`.
- Relies solely on GitHub Actions, GitHub Releases, and GitHub Pages with zero external hosts or third-party cloud dependencies.
