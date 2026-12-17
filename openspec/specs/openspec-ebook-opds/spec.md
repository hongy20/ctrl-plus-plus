# openspec-ebook-opds Specification

## Purpose

Compiles OpenSpec specs and active proposals into one reflowable EPUB3 e-book. Publishes the e-book to GitHub Releases and serves an OPDS catalog for KOReader.

## Requirements

### Requirement: Single reflowable e-book from OpenSpec documentation
The system SHALL compile OpenSpec Markdown files into one reflowable EPUB3 with explicit `Requirement:` and `Scenario:` labels. It SHALL omit redundant wrapper headings and build a two-level Table of Contents without duplicate numbering. The e-book SHALL include build date and commit reference, chapter breaks, unindented paragraphs, and monochrome line-wrapping styles.

#### Scenario: E-book compiles cleanly for a 6-inch e-ink reader
- **WHEN** the e-book build runs against the repository's OpenSpec documentation.
- **THEN** the build creates one valid reflowable EPUB3 with explicit `Requirement:` and `Scenario:` labels across Part I and active changes. It omits wrapper headings, creates a two-level Table of Contents without duplicate numbers, uses unindented paragraphs, and shows build date and commit. It also wraps long lines in monochrome styles.

### Requirement: Curated reading order for current specifications
Part I ("Current Behavior") SHALL sort merged specs into a curated sequence: connection, calibration, ruler, session, driving, and presets. The sequence SHALL continue with profiles, heading, stall detection, bench, quality gates, and e-book publishing. The build SHALL append unlisted specifications alphabetically.

#### Scenario: Merged specifications follow curated reading progression
- **WHEN** the e-book assembles Part I from merged specifications.
- **THEN** the specifications appear in the defined reader order instead of raw folder order.

#### Scenario: Newly added specification appears automatically without breaking builds
- **WHEN** a new merged specification exists outside the curated reading order.
- **THEN** the build succeeds and appends the new specification alphabetically at the end of Part I.

### Requirement: Specification glossary included in e-book
When a shared glossary exists in OpenSpec documentation, the build SHALL include it as a top-level Glossary chapter right after Introduction and before Part I. The Introduction SHALL list the Glossary ahead of Part I. When no glossary file exists, the build SHALL omit the Glossary chapter and still succeed.

#### Scenario: Glossary appears between Introduction and Part I when present
- **WHEN** a shared glossary exists alongside OpenSpec specifications and the e-book assembles.
- **THEN** the assembled book includes a top-level Glossary chapter between Introduction and Part I, strips any duplicate top-level glossary heading, and lists the Glossary ahead of Part I in the Introduction overview.

#### Scenario: E-book builds cleanly when no glossary file exists
- **WHEN** no shared glossary file exists in the repository and the e-book assembles.
- **THEN** the build succeeds without a Glossary chapter or Glossary bullet in the Introduction.

### Requirement: Clearly distinguished proposed changes section
The build SHALL sort unarchived changes into `[IMPLEMENTED]`, `[IN PROGRESS]`, and `[PROPOSED]` parts. It SHALL omit archived changes, design docs, raw checklists, and empty intermediate parts. Each chapter SHALL include a status box, proposal summary, delta badges, and links back to Part I.

#### Scenario: Active changes are separated by completion status
- **WHEN** active changes include completed, partially built, and unstarted work alongside archived changes.
- **THEN** the e-book groups active changes into Implemented (`[IMPLEMENTED]`), In-Progress (`[IN PROGRESS]`), and Proposed (`[PROPOSED]`) parts with status boxes and delta badges. It omits empty intermediate parts, archived changes, technical designs, and task checklists.

#### Scenario: Modified requirements link back to current Part I behavior
- **WHEN** an active change modifies an existing Part I capability.
- **THEN** the delta section provides a link back to that capability's chapter in Part I.

#### Scenario: No active changes still produces a valid book
- **WHEN** zero active unarchived changes exist in the repository.
- **THEN** Part I compiles normally and Part II states that no active proposed changes remain pending.

#### Scenario: Empty intermediate progress parts are omitted and remaining parts renumber
- **WHEN** active changes exist in only a subset of progress stages, such as In-Progress and Proposed without Implemented.
- **THEN** the build omits empty stages and numbers the remaining active-change parts sequentially starting from Part II.

### Requirement: KOReader-compatible static OPDS catalog
The system SHALL host a single-entry static OPDS 1.2 Atom catalog on GitHub Pages. Its acquisition link SHALL point to the latest versioned GitHub Release EPUB via an absolute HTTPS URL. The entry SHALL include media type `application/epub+zip`, a stable title, a build summary, and a commit timestamp.

#### Scenario: OPDS catalog points KOReader to the latest GitHub Release EPUB
- **WHEN** a new commit updates OpenSpec documentation and the feed generates.
- **THEN** the static Atom catalog lists one entry with a stable title and an `application/epub+zip` link to the GitHub Release EPUB over HTTPS. The entry includes a build summary with date, commit, and counts, plus the commit timestamp.

### Requirement: Automated documentation publishing and manual rebuild
Publishing SHALL run automatically when OpenSpec docs or the e-book generator change on the main branch, and SHALL support manual triggers. It SHALL use only GitHub Actions, Releases, and Pages. It SHALL update the versioned GitHub Release first, then publish only `/opds/` without touching the web app.

#### Scenario: Documentation update creates versioned release and updates Pages catalog
- **WHEN** OpenSpec documentation updates on the main branch or a manual rebuild runs.
- **THEN** GitHub Actions creates or updates the versioned GitHub Release with the EPUB asset first. It then publishes only the OPDS catalog file to `/opds/` on GitHub Pages without binary e-books or changes to the web app or previews.

#### Scenario: Manual rebuild or repeat publish updates existing versioned release idempotently
- **WHEN** documentation publishing runs again for the same latest OpenSpec commit via manual trigger or retry.
- **THEN** GitHub Actions updates the existing versioned GitHub Release asset in place without duplicate errors and keeps `/opds/` in sync.

#### Scenario: Non-documentation changes on main do not trigger e-book publishing
- **WHEN** commits pushed to the main branch modify only files outside OpenSpec documentation and the e-book generator.
- **THEN** automated documentation publishing does not run.

### Requirement: KOReader setup documentation
Repository documentation SHALL explain how to add the single public OPDS catalog URL in KOReader once. It SHALL explain how to download new versioned GitHub Release e-books over Wi-Fi with zero extra setup per release and no third-party cloud storage.

#### Scenario: Reader follows documented steps to connect KOReader
- **WHEN** a reader inspects the repository documentation.
- **THEN** the reader finds the single HTTPS OPDS catalog URL and step-by-step instructions to add it once in KOReader. The documentation notes that historical releases live under GitHub Releases.
