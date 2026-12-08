# quality-gates Specification

## Purpose

Defines the repository's automated CI/CD checks, static analysis conventions, test coverage gates, PWA build settings, and GitHub Pages deployment behavior without specification line-count caps.

## Requirements

### Requirement: Lint and typecheck gate
The CI pipeline SHALL run `npm ci` and `npm run lint` (`eslint . && tsc --noEmit`) on every push or pull request targeting `main`, failing the workflow on any lint or TypeScript error.

#### Scenario: Pull request fails on lint or type error
- **WHEN** a pull request targeting `main` introduces an ESLint violation or TypeScript type error
- **THEN** `npm run lint` exits non-zero and the CI workflow fails before running downstream build or deployment jobs

### Requirement: Unit test and coverage gate
The test runner (`npm test`) SHALL execute `vitest run --coverage` using `@vitest/coverage-v8` across co-located `src/**/*.test.{ts,tsx}` and `src/__integration__/**/*.test.{ts,tsx}`, enforcing `>= 80%` lines, functions, branches, and statements for `src/` (excluding `src/main.tsx`, `src/vite-env.d.ts`, `**/*.test.{ts,tsx}`, `src/__testing__/**`, and `src/__integration__/**`).

#### Scenario: Coverage drops below threshold
- **WHEN** `npm test` runs and any of lines, functions, branches, or statements falls below 80% across `src/`
- **THEN** Vitest exits non-zero and the CI workflow fails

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

### Requirement: No specification line-cap gate
The CI pipeline MUST NOT enforce `wc -l` line-count caps on specification, status, or documentation Markdown files.

#### Scenario: Long specification file passes CI
- **WHEN** a specification or documentation Markdown file exceeds 80 lines in a push or pull request targeting `main`
- **THEN** the CI workflow does not reject the change for documentation length

### Requirement: Runtime version single source of truth
The `package.json` manifest SHALL declare `engines.node` matching the major version of `@types/node`, and `.github/workflows/ci-cd.yml` SHALL resolve its Node.js version from `package.json` using `node-version-file: 'package.json'`.

#### Scenario: CI resolves Node version from package manifest
- **WHEN** the CI workflow sets up Node.js
- **THEN** it reads `engines.node` from `package.json` via `node-version-file: 'package.json'` and `engines.node` matches `@types/node`'s major version

### Requirement: Strict const-tuple union convention
The codebase SHALL define each runtime constant list and its derived TypeScript union type once using `as const` and `(typeof X)[number]`, prohibiting TypeScript `enum` declarations and redundant explicit type annotations on `as const` declarations via ESLint `no-restricted-syntax`.

#### Scenario: Enum declaration rejected by lint
- **WHEN** source or test code declares a TypeScript `enum`
- **THEN** `npm run lint` reports an ESLint `no-restricted-syntax` error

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

### Requirement: Architectural import boundary enforcement
`eslint.config.js` SHALL enforce `no-restricted-imports` layer boundaries (excluding tests/helpers): UI modules (`App`, `components/`, `hooks/`, `lifecycle/`, `bench/`) MUST import only `session/` and `core/`, never `lwp/` or `driver/` (`main.tsx` wires adapter/logger into `VehicleSession`); lower layers (`core/`, `lwp/`, `driver/`, `session/`) SHALL NOT import upward.

#### Scenario: UI importing LWP or driver is rejected by lint
- **WHEN** a file under `src/App.tsx`, `src/components/`, `src/hooks/`, `src/lifecycle/`, or `src/bench/` imports from `src/lwp/` or `src/driver/`
- **THEN** `npm run lint` fails with `no-restricted-imports`

#### Scenario: Composition root wires adapter into session cleanly
- **WHEN** `src/main.tsx` instantiates `WebBleHubAdapter`, `DebugLogger`, and `VehicleSession` for `<BenchApp session={session} />`
- **THEN** `npm run lint` succeeds
