# Spec Delta

## REMOVED Requirements

### Requirement: Production build and gh-pages branch deployment
**Reason**: Refactored requirement title and wording to omit workflow filenames, branch/lock names, and build directory details.
**Migration**: Replaced by `Automated production build and publishing` below.

### Requirement: Pull request preview deployment and cleanup
**Reason**: Refactored requirement title and wording to omit workflow filenames, environment variables, and branch names.
**Migration**: Replaced by `Pull request live previews and cleanup` below.

### Requirement: No specification line-cap gate
**Reason**: Pure repository tooling convention rather than observable application or delivery behavior.
**Migration**: No replacement required; CI imposes no documentation line-count limit.

### Requirement: Runtime version single source of truth
**Reason**: Pure repository configuration convention rather than product or delivery behavior.
**Migration**: Tooling configuration maintains a single Node.js runtime definition without requiring a spec requirement.

### Requirement: Strict const-tuple union convention
**Reason**: Pure TypeScript coding style convention enforced by linting rather than product behavior.
**Migration**: Enforced by project lint rules without needing a behavioral specification.

### Requirement: PWA build and dev server configuration
**Reason**: Refactored requirement title and wording to omit build tool names, config variables, and internal file paths.
**Migration**: Replaced by `Installable web app packaging` below.

### Requirement: Architectural import boundary enforcement
**Reason**: Pure codebase module-layering convention rather than observable application behavior.
**Migration**: Layer boundaries remain enforced by repository lint configuration and project rules.

## ADDED Requirements

### Requirement: Automated production build and publishing
The delivery pipeline SHALL build the production web app on pushes to the main branch, manual triggers, and open pull requests, and—after quality checks pass on main-branch pushes or manual triggers—publish the app to the public site root, removing stale root files while preserving separately published folders such as pull request previews.

#### Scenario: Main branch push publishes app without deleting active previews
- **WHEN** commits are pushed to the main branch and lint, test, coverage, and build checks succeed while an active pull request preview exists
- **THEN** the pipeline publishes the fresh production app to the site root, removes outdated root files, and leaves active pull request previews intact

#### Scenario: Manual trigger rebuilds and publishes main site
- **WHEN** an operator triggers the delivery pipeline manually on the main branch and quality checks pass
- **THEN** the pipeline rebuilds the production bundle and publishes it to the site root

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

### Requirement: Installable web app packaging
Production builds SHALL package the application as an installable standalone mobile web app with app icons, exclude separately hosted subdirectories such as pull request previews from offline navigation fallback, and omit offline caching and install metadata from isolated preview builds.

#### Scenario: Production build emits standalone install metadata
- **WHEN** a production build finishes
- **THEN** the output includes a standalone web app manifest configured for the production base path with standard 192px and 512px icons

#### Scenario: Preview build isolates asset paths and omits offline caching
- **WHEN** an isolated pull request preview build runs
- **THEN** asset links resolve under that preview's web path and no service worker or install manifest is produced

#### Scenario: Production offline caching excludes preview paths
- **WHEN** the production service worker is generated
- **THEN** navigation fallback rules exclude pull request preview paths so cached production pages never intercept preview links

## MODIFIED Requirements

### Requirement: Lint and typecheck gate
Automated checks SHALL verify code style rules and static type safety on every push or pull request targeting the main branch, failing before any downstream build or publishing steps on any violation.

#### Scenario: Pull request fails on lint or type error
- **WHEN** a pull request targeting the main branch introduces a style rule violation or type error
- **THEN** the check fails and blocks downstream build and publishing steps

### Requirement: Unit test and coverage gate
Automated checks SHALL run the full unit and integration test suite on every push or pull request targeting the main branch, requiring at least 80% line, function, branch, and statement coverage across application source code.

#### Scenario: Coverage drops below threshold
- **WHEN** automated tests finish with line, function, branch, or statement coverage below 80%
- **THEN** the test gate fails and blocks downstream publishing
