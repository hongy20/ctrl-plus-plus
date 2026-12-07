# Tasks

## 1. Config & Build Isolation

- [ ] 1.1 Update `vite.config.ts` to read `VITE_BASE_PATH` (default `'/ctrl-plus-plus/'`) and `VITE_DISABLE_PWA` (`'true'` omits `VitePWA`), and add `workbox: { navigateFallbackDenylist: [/^\/ctrl-plus-plus\/pr-preview\//] }` when `VitePWA` is active; verify `npm run build` emits `dist/manifest.webmanifest` + `dist/sw.js` with `pr-preview` excluded, and `VITE_BASE_PATH=/ctrl-plus-plus/pr-preview/pr-34/ VITE_DISABLE_PWA=true npx vite build --outDir dist-preview` emits `/ctrl-plus-plus/pr-preview/pr-34/` asset links with no `sw.js` or `manifest.webmanifest`.

## 2. Unified Serialized CI/CD & PR Preview Workflow

- [ ] 2.1 Rewrite `.github/workflows/ci-cd.yml` to trigger on `push` (`main`), `workflow_dispatch`, and `pull_request` (`[opened, synchronize, reopened, closed]` -> `main`), skipping `quality-gates` when `github.event.action == 'closed'` and validating YAML syntax cleanly.
- [ ] 2.2 Implement `deploy-pages` (on `push` to `main` / `workflow_dispatch` after `quality-gates`), `deploy-pr-preview` (same-repo open/sync PR after `quality-gates`, building `./dist-preview`, pushing `gh-pages/pr-preview/pr-<N>/`, and upserting a sticky PR preview comment via `actions/github-script@v7`), and `cleanup-pr-preview` (same-repo PR close removing `pr-preview/pr-<N>/` and updating the sticky comment), all serialized under `concurrency: { group: gh-pages-publish, cancel-in-progress: false }` with `.nojekyll` preserved and fork PRs skipped; verify YAML and job condition logic.

## 3. One-Time GitHub Pages Settings Cutover

- [ ] 3.1 Ensure the `gh-pages` branch is initialized and switch GitHub repository Pages source from `build_type: workflow` to `Deploy from a branch: gh-pages / (root)` via repository Settings (or `gh api -X PUT repos/hongy20/ctrl-plus-plus/pages`), verifying `gh api repos/hongy20/ctrl-plus-plus/pages` reports branch `gh-pages` and `/` path.

## 4. Verification

- [ ] 4.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`, confirming zero OpenSpec errors/warnings, clean ESLint/TSC pass, `>= 80%` test coverage, and clean Vite production build.
- [ ] 4.2 Verify end-to-end on a live PR targeting `main`: confirm `CI/CD Pipeline` comments `https://hongy20.github.io/ctrl-plus-plus/pr-preview/pr-<N>/`, verify the preview loads cleanly over HTTPS with Web Bluetooth available while `https://hongy20.github.io/ctrl-plus-plus/` stays unchanged, and confirm closing/merging deletes `pr-preview/pr-<N>/` cleanly from `gh-pages`.
