# quality-gates Specification

## Purpose

Defines automated quality checks, test coverage gates, installable mobile web app packaging, main site publishing, and isolated pull request previews.

## Requirements

### Requirement: Lint and typecheck gate
Automated checks SHALL verify code style rules and static type safety on every push or pull request targeting the main branch. Any violation SHALL fail the check and block downstream build and publishing steps.

#### Scenario: Pull request fails on lint or type error
- **WHEN** a pull request targeting the main branch introduces a style violation or type error.
- **THEN** the check fails and blocks downstream build and publishing steps.

#### Scenario: Main branch push fails on lint or type error
- **WHEN** a push to the main branch introduces a style violation or type error.
- **THEN** the check fails and blocks downstream build and publishing steps.

#### Scenario: Clean code passes lint and typecheck gate
- **WHEN** a push or pull request targeting the main branch has no style violations or type errors.
- **THEN** the check passes and allows downstream test, build, and publishing steps to proceed.

### Requirement: Unit test and coverage gate
Automated checks SHALL run the full unit and integration test suite on every push or pull request targeting the main branch. The gate SHALL require at least `80%` line, function, branch, and statement coverage across application source code.

#### Scenario: Coverage drops below threshold
- **WHEN** automated tests finish with line, function, branch, or statement coverage below `80%`.
- **THEN** the test gate fails and blocks downstream publishing.

#### Scenario: Failing test blocks downstream publishing
- **WHEN** any unit or integration test fails even if coverage meets `80%`.
- **THEN** the test gate fails and blocks downstream publishing.

#### Scenario: Passing suite meeting coverage threshold succeeds
- **WHEN** all unit and integration tests pass with at least `80%` line, function, branch, and statement coverage.
- **THEN** the test gate succeeds and allows downstream build and publishing steps to proceed.

### Requirement: Automated production build and publishing
The delivery pipeline SHALL build the production web app on main pushes, manual triggers, and open pull requests. After checks pass on main pushes or manual triggers, it SHALL publish the app to the site root. It SHALL remove stale root files while keeping previews and OPDS intact.

#### Scenario: Main branch push publishes app without deleting active previews
- **WHEN** commits push to the main branch and lint, test, coverage, and build checks succeed while an active preview exists.
- **THEN** the pipeline publishes the production app to the site root, removes stale root files, and leaves active previews intact.

#### Scenario: Main branch push preserves published OPDS documentation catalog
- **WHEN** commits push to the main branch and the production app publishes to the site root while `/opds/` exists.
- **THEN** the pipeline keeps the `/opds/` catalog files alongside active previews.

#### Scenario: Manual trigger rebuilds and publishes main site
- **WHEN** an operator triggers the delivery pipeline manually on the main branch and quality checks pass.
- **THEN** the pipeline rebuilds the production bundle and publishes it to the site root.

#### Scenario: Open pull request verifies production build without publishing main site
- **WHEN** an open pull request targeting the main branch passes lint and test checks.
- **THEN** the pipeline builds the production web app without publishing to the public site root.

#### Scenario: Failed quality checks block main site publishing
- **WHEN** a push to the main branch or a manual trigger fails lint, test, coverage, or build checks.
- **THEN** the pipeline stops without publishing to the public site root.

### Requirement: Pull request live previews and cleanup
For same-repository pull requests to main, the pipeline SHALL build an isolated preview without offline caching after checks pass. It SHALL publish the preview at a unique HTTPS URL and keep one comment with that link. It SHALL delete previews on close without checks and skip forks.

#### Scenario: Same-repository pull request deploys HTTPS preview and comments link
- **WHEN** a same-repository pull request targeting the main branch opens, updates, or reopens and quality checks pass.
- **THEN** the pipeline publishes an isolated HTTPS preview without offline caching and updates one sticky comment containing the preview link.

#### Scenario: Closing a pull request removes its preview without running quality checks
- **WHEN** a same-repository pull request targeting the main branch closes or merges.
- **THEN** the pipeline skips quality checks, removes the preview if present, and updates the sticky comment to note removal.

#### Scenario: External fork pull request runs quality checks and skips preview deployment
- **WHEN** a pull request from an external fork targets the main branch.
- **THEN** automated lint, test, and build checks run normally. Preview publishing and pull request comments do not run.

#### Scenario: Same-repository pull request failing quality checks skips preview deployment
- **WHEN** a same-repository pull request targeting the main branch fails lint, test, or build checks.
- **THEN** preview publishing and sticky preview commenting do not run.

#### Scenario: Closing a pull request without an existing preview exits cleanly
- **WHEN** a same-repository pull request closes or merges and no preview directory exists for it.
- **THEN** cleanup exits without error and leaves unrelated previews untouched.

### Requirement: Installable web app packaging
Production builds SHALL package the app as an installable standalone mobile web app with icons. They SHALL exclude hosted subdirectories such as previews and the OPDS catalog from offline navigation fallback. Isolated preview builds SHALL omit offline caching and install metadata.

#### Scenario: Production build emits standalone install metadata
- **WHEN** a production build finishes.
- **THEN** the output includes a standalone web app manifest for the production base path with standard `192px` and `512px` icons.

#### Scenario: Preview build isolates asset paths and omits offline caching
- **WHEN** an isolated preview build runs for a pull request.
- **THEN** asset links resolve under that preview's web path, and the build omits the service worker and install manifest.

#### Scenario: Production offline caching excludes preview paths
- **WHEN** the build generates the production service worker.
- **THEN** navigation fallback rules exclude preview paths so cached production pages never intercept preview links.

#### Scenario: Production offline caching excludes OPDS catalog paths
- **WHEN** the build generates the production service worker.
- **THEN** navigation fallback rules exclude the `/opds/` catalog path so direct requests never fall back to the cached web app.
