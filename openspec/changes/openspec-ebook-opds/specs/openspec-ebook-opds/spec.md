# Spec Delta

## Purpose

Compiles the repository's OpenSpec specifications and active change proposals into a single reflowable e-reader book published as a versioned GitHub Release and served through a static OPDS catalog on GitHub Pages for wireless reading in KOReader.

## ADDED Requirements

### Requirement: Single reflowable e-book from OpenSpec documentation
The system SHALL compile the repository's OpenSpec Markdown files as the single source of truth into one reflowable EPUB3 file with a two-level navigable Table of Contents, an introductory guide showing build date and short commit reference, chapter breaks, and monochrome e-ink styling with wrapped long lines.

#### Scenario: E-book compiles cleanly for a 6-inch e-ink reader
- **WHEN** the e-book build runs against the repository's OpenSpec documentation
- **THEN** it produces one valid reflowable EPUB3 containing a two-level Table of Contents, an introduction noting build date and commit reference, and monochrome styles that wrap long lines without relying on color

### Requirement: Curated reading order for current specifications
Part I of the e-book ("Current Behavior") SHALL present all merged specifications in a curated narrative order (hub connection, vehicle presets, hub profiles, heading telemetry, calibration, driving and safety, stall detection, session controls, bench workspace, calibration ruler, and quality gates) and append any unlisted specifications alphabetically so builds never fail.

#### Scenario: Merged specifications follow curated reading progression
- **WHEN** the e-book assembles Part I from merged specifications
- **THEN** the existing specifications appear in the defined reader-friendly order rather than raw folder order

#### Scenario: Newly added specification appears automatically without breaking builds
- **WHEN** a new merged specification exists that is not yet listed in the curated reading order
- **THEN** the build succeeds and appends the new specification alphabetically at the end of Part I

### Requirement: Clearly distinguished proposed changes section
Part II ("Proposed Changes — Not Yet Built") SHALL include all active unarchived changes while omitting archived changes, technical design documents, and raw task checklists; each active chapter SHALL carry a `[PROPOSED]` title prefix, a boxed status notice with completed and total task counts, the proposal's summary, `[ADDS]` / `[MODIFIES]` / `[REMOVES]` delta labels, and links from modified items back to Part I.

#### Scenario: Active changes are clearly separated from shipped behavior
- **WHEN** active unarchived changes exist alongside archived changes
- **THEN** only active changes appear in Part II with `[PROPOSED]` chapter titles, boxed not-yet-built notices showing task progress, and `[ADDS]`, `[MODIFIES]`, or `[REMOVES]` markers, while archived changes, technical designs, and task lists are omitted

#### Scenario: Modified requirements link back to current Part I behavior
- **WHEN** a proposed change modifies an existing Part I capability
- **THEN** the delta section provides a navigable link back to that capability's current chapter in Part I

#### Scenario: No active changes still produces a valid book
- **WHEN** zero active unarchived changes exist in the repository
- **THEN** Part I compiles normally and Part II either notes that no changes are pending or omits active chapters cleanly

### Requirement: KOReader-compatible static OPDS catalog
The system SHALL host a single-entry static OPDS 1.2 Atom catalog on GitHub Pages whose acquisition link points directly to the latest versioned GitHub Release EPUB asset via an absolute HTTPS URL with the `application/epub+zip` media type, stable book title, readable build summary, and commit-derived updated timestamp.

#### Scenario: OPDS catalog points KOReader to the latest GitHub Release EPUB
- **WHEN** a new commit updates OpenSpec documentation and the feed generates
- **THEN** the static Atom catalog lists one entry with a stable title, `application/epub+zip` acquisition link pointing to the versioned GitHub Release EPUB asset over HTTPS, build summary with date/commit/counts, and updated timestamp matching the latest documentation commit

### Requirement: Automated documentation publishing and manual rebuild
Publishing SHALL trigger automatically when OpenSpec documentation or the e-book generator changes on the main branch, support manual rebuild triggers, rely solely on GitHub Actions, GitHub Releases, and GitHub Pages without external services, publish the EPUB as an idempotent versioned GitHub Release first, and publish only the OPDS catalog to `/opds/` without committing binary e-books to Pages or touching the web app.

#### Scenario: Documentation update creates versioned release and updates Pages catalog
- **WHEN** OpenSpec documentation updates on the main branch or a manual rebuild runs
- **THEN** GitHub Actions creates or updates the versioned GitHub Release carrying the EPUB asset first and then publishes only the OPDS catalog file to `/opds/` on GitHub Pages without binary e-books in Pages or changes to the web app or pull request previews

### Requirement: KOReader setup documentation
Repository documentation SHALL explain how to add the single public OPDS catalog URL in KOReader once and pull new versioned GitHub Release e-books over Wi-Fi with zero extra Kindle setup per release or third-party cloud storage.

#### Scenario: Reader follows documented steps to connect KOReader
- **WHEN** a reader inspects the repository documentation
- **THEN** they find the single HTTPS OPDS catalog URL, step-by-step instructions for adding it once in KOReader, and confirmation that historical releases live under GitHub Releases
