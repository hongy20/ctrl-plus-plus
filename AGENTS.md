# Project Context & Agentic SDD Rules (`Ctrl++`)

This project uses **OpenSpec Spec-Driven Development (SDD)**: OpenSpec specs and changes are the single source of truth, the user sets the pace, and agents execute cleanly.

## 1. Mandatory Session Startup
Before proposing code or answering architectural questions:
1. Read [`openspec/config.yaml`](openspec/config.yaml) for durable project constraints.
2. Run `openspec list --json` and read the active change (`proposal.md`, `specs/`, `design.md`, `tasks.md`) or merged specs under `openspec/specs/`.

## 2. Pacing Rule (CRITICAL)
Every ⏸ below is a stop point: wait for an explicit green light (e.g., *"yes"*, *"go ahead"*, *"confirmed"*) before moving past it. Never edit files, launch sub-agents, or create a branch, commit, push, or open a PR without one. Status updates (*"merged"*, *"deployed"*), questions, and scope feedback are **never** a green light: update the proposal and ask again.

## 3. OpenSpec Workflow
- **Spec Co-Design & Updates:** Use `openspec-explore`, `openspec-propose`, and `openspec-update-change` to author and refine change proposals, specs, designs, and tasks. ⏸ Ask before committing or opening a PR (§4).
- **Task-by-Task Implementation:** Use `openspec-apply-change` to implement checked tasks in order, verifying changes with `openspec validate --all --strict && npm run lint && npm test && npm run build` (and physical `42124` bench verification where specified). Once verified and reviewed, `reset-and-core-driver` can merge directly to `main`.
- **Archiving:** Never edit `openspec/specs/` directly outside OpenSpec sync/archive; once verified (`openspec-verify-change` when installed + `openspec validate --all --strict`) and reviewed, archive completed changes with `openspec-archive-change`.

## 4. Pull Requests
- Isolate only the intended PR diff (excluding unrelated tracked unstaged edits), inspect `git diff --cached` for secrets, and stage only intended files (never indiscriminately stage all untracked files).
- Open **draft PRs** only (`gh pr create --draft`); the user reviews first before marking ready or merging.
- Don't re-run `lint`/`test`/`build` in the main session after a sub-agent verified them; delegate broad codebase searches, noisy log/test inspections, and routine `git`/`gh`/PR-check CLI work to lightweight sub-agents (e.g., `research`, `flash_lite`, `flash`, `haiku`) to keep verbose output out of the main context.

## 5. Conventions & Brevity
- **Short, Direct Replies:** Keep chat replies straight to the point and under ~10-15 lines unless asked for deep detail. Use short bullets; skip filler intros, recaps, and diff restatements—link changed files instead.
- **Responsibility-Based Modularity:** Organize source files by single responsibility (no arbitrary line-count caps). Enforce UI ↔ `VehicleSession` (`src/session/*`, `src/core/*`) and layer import boundaries via ESLint `no-restricted-imports` in `eslint.config.js`.
- **Co-Located & Integration Tests:** Store unit tests next to source modules (`src/**/*.test.{ts,tsx}`) and integration tests under `src/__integration__/`. When fixing newly discovered bugs or edge cases, add regression scenarios to `src/__integration__/` whenever possible.
