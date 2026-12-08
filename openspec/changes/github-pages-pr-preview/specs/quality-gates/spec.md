# Spec Delta

## REMOVED Requirements

### Requirement: Production build and GitHub Pages deployment
**Reason**: Replaced single-artifact GitHub Actions Pages deployment with a serialized `gh-pages` branch pipeline that hosts both production root and per-PR HTTPS previews.
**Migration**: Use the Production build and `gh-pages` branch deployment and Pull request preview deployment and cleanup requirements below, and configure GitHub Pages source to the `gh-pages` branch root.

## MODIFIED Requirements

### Requirement: PWA build and dev server configuration
Vite SHALL default `base` to `'/ctrl-plus-plus/'` (overridable via `VITE_BASE_PATH`), bind `server.host: true`, enable `vite-plugin-pwa` (`display: 'standalone'`, `192x192`/`512x512` icons, `workbox.navigateFallbackDenylist` excluding `/ctrl-plus-plus/pr-preview/`), and disable `vite-plugin-pwa` when `VITE_DISABLE_PWA === 'true'`.

#### Scenario: Production build emits valid PWA manifest
- **WHEN** `vite build` completes
- **THEN** `dist/manifest.webmanifest` contains `start_url: '/ctrl-plus-plus/'`, `scope: '/ctrl-plus-plus/'`, `display: 'standalone'`, and both `192x192` and `512x512` icon entries

#### Scenario: Preview build overrides base path and omits service worker
- **WHEN** `vite build` runs with `VITE_BASE_PATH=/ctrl-plus-plus/pr-preview/pr-34/` and `VITE_DISABLE_PWA=true`
- **THEN** the emitted `index.html` rewrites asset URLs under `/ctrl-plus-plus/pr-preview/pr-34/` and no `sw.js` or `manifest.webmanifest` is emitted in the preview output

#### Scenario: Production service worker excludes pr-preview navigation fallback
- **WHEN** the production PWA build generates its Workbox service worker (`dist/sw.js`)
- **THEN** `navigateFallbackDenylist` excludes `/^\/ctrl-plus-plus\/pr-preview\//` so production service workers never intercept PR preview navigations

## ADDED Requirements

### Requirement: Production build and gh-pages branch deployment
`.github/workflows/ci-cd.yml` SHALL run `npm run build` on pushes, `workflow_dispatch`, and open/sync PRs targeting `main`. On pushes to `main` or `workflow_dispatch` after quality gates pass, it SHALL publish `./dist` to the `gh-pages` branch root (with `.nojekyll`) under `gh-pages-publish`, cleaning stale root files while preserving `pr-preview/`.

#### Scenario: Main branch push publishes PWA root without deleting active PR previews
- **WHEN** commits are pushed to `main` and lint, test, coverage, and build gates succeed while `pr-preview/pr-34/` exists on `gh-pages`
- **THEN** the workflow publishes the fresh `./dist` bundle and `.nojekyll` to the `gh-pages` root, deletes stale root files, and leaves `pr-preview/` intact

#### Scenario: Manual workflow_dispatch rebuilds and publishes main to gh-pages
- **WHEN** an operator triggers `CI/CD Pipeline` via `workflow_dispatch` on `main` and quality gates succeed
- **THEN** the workflow rebuilds `./dist` and deploys it to the `gh-pages` branch root under the shared `gh-pages-publish` lock

### Requirement: Pull request preview deployment and cleanup
For same-repo PRs targeting `main`, `.github/workflows/ci-cd.yml` SHALL build `./dist-preview` (`VITE_BASE_PATH=/ctrl-plus-plus/pr-preview/pr-<N>/`, `VITE_DISABLE_PWA=true`) after quality gates pass, publish to `gh-pages/pr-preview/pr-<N>/` under `gh-pages-publish`, update an idempotent preview comment, delete the folder on close without quality gates, and skip fork PRs.

#### Scenario: Same-repo pull request deploys HTTPS preview and comments link
- **WHEN** a same-repo PR `#34` is opened, synchronized, or reopened against `main` and `quality-gates` passes
- **THEN** the workflow builds `./dist-preview` with `VITE_BASE_PATH=/ctrl-plus-plus/pr-preview/pr-34/` and `VITE_DISABLE_PWA=true`, publishes to `gh-pages/pr-preview/pr-34/`, and creates or updates one sticky PR comment containing `https://hongy20.github.io/ctrl-plus-plus/pr-preview/pr-34/`

#### Scenario: Closing a pull request removes its preview directory without running quality gates
- **WHEN** a same-repo PR targeting `main` closes or merges
- **THEN** `quality-gates` is skipped, the `gh-pages-publish` cleanup job removes `pr-preview/pr-<N>/` from `gh-pages` if present, and updates the sticky PR comment to indicate removal

#### Scenario: External fork pull request runs quality gates and skips preview deployment
- **WHEN** a pull request from a fork repository targets `main`
- **THEN** `quality-gates` executes lint, test, and build checks normally while `deploy-pr-preview` and `cleanup-pr-preview` are skipped without attempting `gh-pages` writes or PR comments
