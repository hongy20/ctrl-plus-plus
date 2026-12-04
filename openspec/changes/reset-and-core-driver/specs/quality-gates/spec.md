# Spec Delta

## Purpose

Defines the repository's automated CI/CD checks, static analysis conventions, test coverage gates, PWA build settings, and GitHub Pages deployment behavior without specification line-count caps.

## ADDED Requirements

### Requirement: Lint and typecheck gate
The CI pipeline SHALL run `npm ci` and `npm run lint` (`eslint . && tsc --noEmit`) on every push or pull request targeting `main`, failing the workflow on any lint or TypeScript error.

#### Scenario: Pull request fails on lint or type error
- **WHEN** a pull request targeting `main` introduces an ESLint violation or TypeScript type error
- **THEN** `npm run lint` exits non-zero and the CI workflow fails before running downstream build or deployment jobs

### Requirement: Unit test and coverage gate
The test runner (`npm test`) SHALL execute `vitest run --coverage` using `@vitest/coverage-v8` and enforce at least 80% coverage across lines, functions, branches, and statements for source modules under `src/`, failing if any test or coverage threshold fails.

#### Scenario: Coverage drops below threshold
- **WHEN** `npm test` runs and any of lines, functions, branches, or statements falls below 80% across `src/`
- **THEN** Vitest exits non-zero and the CI workflow fails

### Requirement: Production build and GitHub Pages deployment
The CI pipeline SHALL run `npm run build` (`vite build`) on every push or pull request targeting `main`, and on pushes to `main` after all quality gates pass SHALL upload `./dist` via `actions/upload-pages-artifact` and deploy to GitHub Pages via `actions/configure-pages` and `actions/deploy-pages`.

#### Scenario: Main branch push deploys PWA artifact
- **WHEN** commits are pushed to `main` and lint, test, coverage, and build gates succeed
- **THEN** the CI workflow uploads `./dist` and deploys it to the `github-pages` environment over HTTPS

#### Scenario: Pull request skips deployment
- **WHEN** a pull request targeting `main` passes all quality gates
- **THEN** the CI workflow runs lint, test, and build checks and skips GitHub Pages upload and deployment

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

### Requirement: Dependency version management hygiene
Production and development dependencies SHALL be installed via `npm i` or `npm i -D` and the resulting `package-lock.json` SHALL be committed as the source of resolved dependency versions used by CI's `npm ci`. The `package.json` manifest SHALL declare dependency ranges, and `.github/workflows/ci-cd.yml` SHALL declare GitHub Actions versions.

#### Scenario: Automated maintenance keeps dependencies current
- **WHEN** dependency updates are applied via `npm update` or Dependabot
- **THEN** all lint, test, coverage, and production build gates continue to pass without vulnerable or deprecated runtime packages

### Requirement: PWA build and dev server configuration
Vite SHALL configure `base: '/ctrl-plus-plus/'` for both dev and production builds, bind `server.host: true` for mobile LAN testing, and configure `vite-plugin-pwa` with `display: 'standalone'` and `192x192` and `512x512` PNG icons.

#### Scenario: Production build emits valid PWA manifest
- **WHEN** `vite build` completes
- **THEN** `dist/manifest.webmanifest` contains `start_url: '/ctrl-plus-plus/'`, `scope: '/ctrl-plus-plus/'`, `display: 'standalone'`, and both `192x192` and `512x512` icon entries

### Requirement: Architectural import boundary enforcement
`eslint.config.js` SHALL enforce `no-restricted-imports` layer boundaries: UI modules (`src/App.tsx`, `src/components/**`, `src/hooks/**`, `src/lifecycle/**`) MUST only control hardware via `VehicleDriver` (`src/driver/vehicle-driver`), never importing `src/lwp/**` or internal `src/driver/` submodules (`src/main.tsx` wires `WebBleHubAdapter` into `VehicleDriver`); `src/core/**` MUST NOT import upward; `src/lwp/**` MUST NOT import `src/driver/**` or UI; and `src/driver/**` MUST NOT import UI.

#### Scenario: UI importing LWP or internal driver submodule is rejected by lint
- **WHEN** a file under `src/App.tsx`, `src/components/`, `src/hooks/`, or `src/lifecycle/` imports from `src/lwp/` or `src/driver/calibration`
- **THEN** `npm run lint` fails with `no-restricted-imports`

#### Scenario: Composition root wires adapter into driver cleanly
- **WHEN** `src/main.tsx` instantiates `WebBleHubAdapter` and passes it to `VehicleDriver` for `<App driver={driver} />`
- **THEN** `npm run lint` succeeds
