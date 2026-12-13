# quality-gates Specification

## Purpose

Defines automated quality checks, test coverage gates, standalone mobile web app packaging, main site publishing, and live pull request preview behavior.

## Requirements

### Requirement: Lint and typecheck gate
Automated checks SHALL verify code style rules and static type safety on every push or pull request targeting the main branch, failing before any downstream build or publishing steps on any violation.

#### Scenario: Pull request fails on lint or type error
- **WHEN** a pull request targeting the main branch introduces a style rule violation or type error
- **THEN** the check fails and blocks downstream build and publishing steps

#### Scenario: Main branch push fails on lint or type error
- **WHEN** a push to the main branch introduces a style rule violation or type error
- **THEN** the check fails and blocks downstream build and publishing steps

#### Scenario: Clean code passes lint and typecheck gate
- **WHEN** a push or pull request targeting the main branch has no style rule violations or type errors
- **THEN** the check passes and allows downstream test, build, and publishing steps to proceed

### Requirement: Unit test and coverage gate
Automated checks SHALL run the full unit and integration test suite on every push or pull request targeting the main branch, requiring at least 80% line, function, branch, and statement coverage across application source code.

#### Scenario: Coverage drops below threshold
- **WHEN** automated tests finish with line, function, branch, or statement coverage below 80%
- **THEN** the test gate fails and blocks downstream publishing

#### Scenario: Failing test blocks downstream publishing
- **WHEN** any unit or integration test fails even if coverage meets 80%
- **THEN** the test gate fails and blocks downstream publishing

#### Scenario: Passing suite meeting coverage threshold succeeds
- **WHEN** all unit and integration tests pass with at least 80% line, function, branch, and statement coverage
- **THEN** the test gate succeeds and allows downstream build and publishing steps to proceed

### Requirement: Automated production build and publishing
The delivery pipeline SHALL build the production web app on pushes to the main branch, manual triggers, and open pull requests, and—after quality checks pass on main-branch pushes or manual triggers—publish the app to the public site root, removing stale root files while preserving separately published folders such as pull request previews and the published OPDS documentation catalog.

#### Scenario: Main branch push publishes app without deleting active previews
- **WHEN** commits are pushed to the main branch and lint, test, coverage, and build checks succeed while an active pull request preview exists
- **THEN** the pipeline publishes the fresh production app to the site root, removes outdated root files, and leaves active pull request previews intact

#### Scenario: Main branch push preserves published OPDS documentation catalog
- **WHEN** commits are pushed to the main branch and the production web app publishes to the site root while the `/opds/` catalog folder exists
- **THEN** the pipeline preserves the `/opds/` catalog files alongside active pull request previews

#### Scenario: Manual trigger rebuilds and publishes main site
- **WHEN** an operator triggers the delivery pipeline manually on the main branch and quality checks pass
- **THEN** the pipeline rebuilds the production bundle and publishes it to the site root

#### Scenario: Open pull request verifies production build without publishing main site
- **WHEN** an open pull request targeting the main branch passes lint and test checks
- **THEN** the pipeline builds the production web app without publishing to the public site root

#### Scenario: Failed quality checks block main site publishing
- **WHEN** a push to the main branch or a manual trigger fails lint, test, coverage, or build checks
- **THEN** the pipeline stops without publishing to the public site root

### Requirement: Pull request live previews and cleanup
For same-repository pull requests targeting the main branch, the pipeline SHALL build an isolated preview without offline caching after quality checks pass, publish it at a per-pull-request HTTPS preview URL, maintain a single updated comment with that link, delete the preview on close without running quality checks, and skip previews for fork pull requests.

#### Scenario: Same-repository pull request deploys HTTPS preview and comments link
- **WHEN** a same-repository pull request targeting the main branch is opened, updated, or reopened and quality checks pass
- **THEN** the pipeline publishes an isolated HTTPS preview without offline caching and creates or updates one sticky pull request comment containing the preview link

#### Scenario: Closing a pull request removes its preview without running quality checks
- **WHEN** a same-repository pull request targeting the main branch is closed or merged
- **THEN** quality checks are skipped, the pull request preview is removed if present, and the sticky preview comment is updated to note the removal

#### Scenario: External fork pull request runs quality checks and skips preview deployment
- **WHEN** a pull request from an external fork targets the main branch
- **THEN** automated lint, test, and build checks run normally while preview publishing and pull request commenting are skipped

#### Scenario: Same-repository pull request failing quality checks skips preview deployment
- **WHEN** a same-repository pull request targeting the main branch fails lint, test, or build checks
- **THEN** preview publishing and sticky preview commenting do not run

#### Scenario: Closing a pull request without an existing preview exits cleanly
- **WHEN** a same-repository pull request is closed or merged and no preview directory exists for it
- **THEN** cleanup exits without error and leaves unrelated previews untouched

### Requirement: Installable web app packaging
Production builds SHALL package the application as an installable standalone mobile web app with app icons, exclude separately hosted subdirectories such as pull request previews and the OPDS documentation catalog from offline navigation fallback, and omit offline caching and install metadata from isolated preview builds.

#### Scenario: Production build emits standalone install metadata
- **WHEN** a production build finishes
- **THEN** the output includes a standalone web app manifest configured for the production base path with standard 192px and 512px icons

#### Scenario: Preview build isolates asset paths and omits offline caching
- **WHEN** an isolated pull request preview build runs
- **THEN** asset links resolve under that preview's web path and no service worker or install manifest is produced

#### Scenario: Production offline caching excludes preview paths
- **WHEN** the production service worker is generated
- **THEN** navigation fallback rules exclude pull request preview paths so cached production pages never intercept preview links

#### Scenario: Production offline caching excludes OPDS catalog paths
- **WHEN** the production service worker is generated
- **THEN** navigation fallback rules exclude the `/opds/` documentation catalog path so direct browser or e-reader requests never fall back to the cached web app
