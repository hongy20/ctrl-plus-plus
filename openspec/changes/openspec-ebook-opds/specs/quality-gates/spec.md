# Spec Delta

## MODIFIED Requirements

### Requirement: Automated production build and publishing
The delivery pipeline SHALL build the production web app on pushes to the main branch, manual triggers, and open pull requests, and—after quality checks pass on main-branch pushes or manual triggers—publish the app to the public site root, removing stale root files while preserving separately published folders such as pull request previews and the published OPDS documentation catalog.

#### Scenario: Main branch push publishes app without deleting active previews
- **WHEN** commits are pushed to the main branch and lint, test, coverage, and build checks succeed while an active pull request preview exists
- **THEN** the pipeline publishes the fresh production app to the site root, removes outdated root files, and leaves active pull request previews intact

#### Scenario: Main branch push preserves published OPDS documentation catalog
- **WHEN** commits are pushed to the main branch and the production web app publishes to the site root while the `/opds/` catalog folder exists
- **THEN** the pipeline preserves the `/opds/` EPUB and Atom catalog files alongside active pull request previews

#### Scenario: Manual trigger rebuilds and publishes main site
- **WHEN** an operator triggers the delivery pipeline manually on the main branch and quality checks pass
- **THEN** the pipeline rebuilds the production bundle and publishes it to the site root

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
