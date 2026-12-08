# Proposal

## Why

`Ctrl++` relies on Web Bluetooth, which requires an HTTPS origin for physical `42124` hardware testing on phones and laptops. Currently [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml) deploys only `main` via `actions/deploy-pages`, leaving no way to verify a PR live over HTTPS on real hardware before merging into `main` and updating the production GitHub Pages site.

## What Changes

- Parameterize `vite.config.ts` with `VITE_BASE_PATH` (defaulting to `'/ctrl-plus-plus/'`) and `VITE_DISABLE_PWA` (`'true'` omits `VitePWA` on PR preview builds to avoid competing service workers and stale mobile caches), and configure `workbox.navigateFallbackDenylist: [/^\/ctrl-plus-plus\/pr-preview\//]` on production PWA builds so the root service worker never hijacks PR preview URLs.
- Switch GitHub Pages publishing in `.github/workflows/ci-cd.yml` to a serialized `gh-pages` branch workflow (`concurrency: { group: gh-pages-publish, cancel-in-progress: false }`) supporting:
  - `push` to `main` and `workflow_dispatch`: publishes `./dist` to the `gh-pages` root (cleaning stale root files while preserving `pr-preview/` and `.nojekyll`).
  - Same-repo `pull_request` (`opened`, `synchronize`, `reopened`): runs full quality gates (`npm run lint`, `npm test`, production `npm run build`), builds `./dist-preview` with `VITE_BASE_PATH=/ctrl-plus-plus/pr-preview/pr-<N>/` and `VITE_DISABLE_PWA=true`, publishes to `gh-pages/pr-preview/pr-<N>/`, and creates/updates a single sticky PR comment linking `https://hongy20.github.io/ctrl-plus-plus/pr-preview/pr-<N>/`.
  - Same-repo `pull_request` (`closed`): skips `quality-gates`, removes `pr-preview/pr-<N>/` from `gh-pages`, and updates the sticky PR comment to record cleanup.
  - External fork PRs: run `quality-gates` normally and safely skip `gh-pages` publish/cleanup (`head.repo.full_name == github.repository`).
- Perform a one-time GitHub Pages repository setting switch from `build_type: workflow` to `Deploy from a branch: gh-pages / (root)`.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `quality-gates`: Parameterize Vite base/PWA isolation (`VITE_BASE_PATH`, `VITE_DISABLE_PWA`, `workbox.navigateFallbackDenylist`), replace single-artifact `actions/deploy-pages` with serialized `gh-pages` branch deployment, and add same-repo per-PR HTTPS preview publishing and close cleanup.

## Impact

- **Config & Workflow**: `vite.config.ts`, `.github/workflows/ci-cd.yml`.
- **Tests**: Unit test for Vite config resolution helper (e.g., `vite.config.test.ts` or helper test) verifying production manifest settings vs preview `VITE_BASE_PATH` / `VITE_DISABLE_PWA` isolation without altering `src/` thresholds.
- **GitHub Settings**: One-time repository Pages source switch from Actions workflow to branch `gh-pages` `/` root once initialized.
