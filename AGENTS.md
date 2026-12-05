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
- **Task-by-Task Implementation:** Use `openspec-apply-change` to implement checked tasks in order, verifying changes with `npm run lint && npm test && npm run build` (and physical `42124` bench verification where specified). Once verified and reviewed, `reset-and-core-driver` can merge directly to `main`.
- **Archiving:** Once verified and reviewed, archive completed changes with `openspec-archive-change`.

## 4. Pull Requests & CodeRabbit
- Before running `coderabbit review --agent` locally (when installed), isolate only the intended PR diff (excluding unrelated tracked unstaged edits) and secret-check that full selected diff; stage only intended, secret-checked PR files (never indiscriminately stage all untracked files or pass `--include-untracked` blindly). Verify each finding against current specs and code, resolve valid issues in one batch, skip nits with a brief reason, and re-run checks (respecting the 3 reviews/hour free-tier limit).
- Open **draft PRs** only (`gh pr create --draft`); the user reviews first, then marks them ready for CodeRabbit.
- ⏸ If a CodeRabbit comment proposes behavior not yet in `openspec/`, ask whether to add it to the spec/change first.
- Batch follow-up fixes into a single push (CodeRabbit OSS rate limits) and resolve fixed review threads via GitHub GraphQL (`resolveReviewThread`).
- Don't re-run `lint`/`test`/`build` in the main session after a sub-agent verified them; delegate routine `git`, `gh`, and PR-check CLI work to the **lightest model tier** (e.g., `flash_lite` / `haiku`) to keep verbose output out of the main context.

## 5. Conventions & Brevity
- **Short Chat Responses:** Keep chat replies under ~15 lines unless asked for deep detail. Use short bullets, no walls of text.
- **Responsibility-Based Modularity:** Organize source files by single responsibility (no arbitrary line-count caps). Enforce UI ↔ `VehicleSession` (`src/session/*`, `src/core/*`) and layer import boundaries via ESLint `no-restricted-imports` in `eslint.config.js`.
- **Co-Located & Integration Tests:** Store unit tests next to source modules (`src/**/*.test.{ts,tsx}`) and integration tests under `src/__integration__/`. When fixing newly discovered bugs or edge cases, add regression scenarios to `src/__integration__/` whenever possible.
