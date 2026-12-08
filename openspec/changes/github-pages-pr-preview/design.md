# Design

## Context

- GitHub Pages for `hongy20/ctrl-plus-plus` is currently configured with `build_type: workflow`, an `environment: github-pages` deployment branch policy restricted to `main`, and `.github/workflows/ci-cd.yml` publishing via `actions/upload-pages-artifact` + `actions/deploy-pages`.
- Built-in GitHub Actions Pages only hosts **one** active site artifact at a time, so PR code cannot be tested live over HTTPS on mobile browsers (where Web Bluetooth requires HTTPS) prior to merging into `main`.
- `vite.config.ts` currently hardcodes `base: '/ctrl-plus-plus/'` and unconditionally registers `VitePWA`, which generates a Workbox service worker controlling `/ctrl-plus-plus/*`.

See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Serve both production (`https://hongy20.github.io/ctrl-plus-plus/`) and per-PR previews (`https://hongy20.github.io/ctrl-plus-plus/pr-preview/pr-<N>/`) over HTTPS from GitHub Pages with zero third-party secrets or external hosting setup.
- Serialize every write to `gh-pages` (`main` deploys, PR preview publishes, PR close cleanups) so concurrent merge + close events cannot fail with non-fast-forward git errors.
- Keep production and preview service workers completely isolated so preview testing on physical phones reflects the exact PR commit cleanly.
- Preserve strict security isolation on external fork PRs.

**Non-Goals:**
- Using an external preview host (Cloudflare Pages / Vercel / Netlify).
- Running preview deployments from forked PRs via `pull_request_target`.
- Isolating `localStorage` across same-origin GitHub Pages paths (both live under `hongy20.github.io`).

## Architecture & Workflow Flow

```text
  Triggers: push(main), workflow_dispatch, pull_request(opened/synchronize/reopened/closed -> main)
     │
     ├── if event.action != 'closed':
     │      [quality-gates] -> npm ci -> npm run lint -> npm test -> npm run build (prod ./dist)
     │
     └── All gh-pages writers share serialized concurrency group: `gh-pages-publish`
            │
            ├── push(main) / workflow_dispatch  ──▶ [deploy-pages] (needs quality-gates)
            │     clean gh-pages root (preserving pr-preview/), copy ./dist + .nojekyll -> push
            │
            ├── pull_request(open/sync/reopen) && head == same repo ──▶ [deploy-pr-preview] (needs quality-gates)
            │     build ./dist-preview (VITE_BASE_PATH=/ctrl-plus-plus/pr-preview/pr-<N>/, VITE_DISABLE_PWA=true)
            │     replace gh-pages/pr-preview/pr-<N>/ -> push -> upsert sticky PR comment
            │
            └── pull_request(closed) && head == same repo ──▶ [cleanup-pr-preview] (no quality-gates needed)
                  rm -rf gh-pages/pr-preview/pr-<N>/ -> push (if changed) -> update sticky PR comment
```

## Decisions

1. **Single serialized workflow (`gh-pages-publish`) over third-party actions**
   - *Decision*: Keep all CI/CD and preview jobs in `.github/workflows/ci-cd.yml` and serialize all `gh-pages` writers (`deploy-pages`, `deploy-pr-preview`, `cleanup-pr-preview`) with a job-level or group lock:
     - Each writer runs under `concurrency: { group: gh-pages-publish, cancel-in-progress: false }`.
     - Use standard `git` commands in bash (`git fetch origin gh-pages` with orphan fallback creating `.nojekyll` on first run, `find` root cleanup excluding `.git` and `pr-preview`, and bounded commit-and-push retry on push race) plus official `actions/github-script@v7` with HTML comment marker `<!-- ctrl-plus-plus-pr-preview -->` to create/update a single sticky comment per PR.
   - *Rationale*: Merging a PR fires both `pull_request: closed` and `push: main` almost simultaneously. Serializing writers under `gh-pages-publish` avoids non-fast-forward conflicts, avoids third-party marketplace action supply-chain risk, and uses only built-in `GITHUB_TOKEN` (`contents: write`, `pull-requests: write`).
   - *Alternative*: Third-party `rossjrw/pr-preview-action` + `peaceiris/actions-gh-pages`. Rejected to avoid external action dependencies and because simple git directory replacement on `gh-pages` is self-contained and transparent.

2. **Safe same-repo PR gating (`head.repo.full_name == github.repository`)**
   - *Decision*: Trigger only on `pull_request` (never `pull_request_target`) and gate both `deploy-pr-preview` and `cleanup-pr-preview` with `github.event.pull_request.head.repo.full_name == github.repository`. External fork PRs still run `quality-gates` and upload no `gh-pages` writes.
   - *Rationale*: `pull_request` from forks provides read-only `GITHUB_TOKEN`; gating prevents failed write errors on fork PRs while maintaining strict repo security.

3. **Vite base path & PWA service-worker isolation**
   - *Decision*: Extract a pure helper or env-driven config in `vite.config.ts`:
     - `base = process.env.VITE_BASE_PATH || '/ctrl-plus-plus/'`
     - When `process.env.VITE_DISABLE_PWA === 'true'`, omit the `VitePWA(...)` plugin entirely.
     - On production builds (when `VitePWA` is enabled), configure `workbox: { navigateFallbackDenylist: [/^\/ctrl-plus-plus\/pr-preview\//] }`.
     - Ensure `npm run build` sets clean Vite base/PWA behavior without breaking existing production `dist/manifest.webmanifest` requirements (`start_url: '/ctrl-plus-plus/'`, `scope: '/ctrl-plus-plus/'`).
   - *Rationale*: Without `navigateFallbackDenylist`, a phone with `Ctrl++` previously installed on `https://hongy20.github.io/ctrl-plus-plus/` would intercept navigations to `/ctrl-plus-plus/pr-preview/pr-34/` with the cached production `index.html`. Omitting `VitePWA` on preview builds guarantees preview URLs never register stale service workers.

4. **One-time GitHub Pages settings cutover & rollback path**
   - *Decision*: After the first `gh-pages` push creates the `gh-pages` branch, switch repository Pages configuration (`gh api -X PUT repos/hongy20/ctrl-plus-plus/pages` or Repo Settings -> Pages) from `build_type: workflow` to `Deploy from a branch: gh-pages / (root)`. Remove the unused `github-pages` environment upload/deploy steps (`actions/upload-pages-artifact`, `actions/configure-pages`, `actions/deploy-pages`) from `ci-cd.yml`.
   - *Rationale*: GitHub Pages refuses branch deploys cleanly while `build_type: workflow` is active, and cannot serve both `actions/deploy-pages` artifacts and a `gh-pages` branch simultaneously. Rollback simply reverts `.github/workflows/ci-cd.yml` and switches Pages back to `GitHub Actions`.

## Risks / Trade-offs

- **[Same-origin `localStorage` sharing under `hongy20.github.io`]** → Because prod and PR previews share the `hongy20.github.io` origin, Hub profiles (`hubId`, `calibration`) stored in `localStorage` are visible across both URLs; treat as acceptable (and even convenient during bench testing) while noting that schema changes on a PR affect stored keys on that browser.
- **[GitHub built-in `pages-build-deployment` runs after `gh-pages` push]** → Switching Pages to `gh-pages` triggers GitHub's native branch Pages publisher automatically (`~15–45s` after `git push`); document expected propagation time in the PR sticky comment.
- **[Stale orphan root vs clean history on `gh-pages`]** → Keeping `.nojekyll` and pruning stale root entries only (never touching `pr-preview/`) preserves concurrently active previews for other open PRs.
- **[First deploy cutover timing]** → Updating Pages source in GitHub Settings requires the `gh-pages` branch to exist first (either seeded by the first `main` merge/dispatch or initialized during cutover Task 3).
