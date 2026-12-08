# Design

## Context

- `AGENTS.md`, `openspec/config.yaml`, `openspec/specs/`, `docs/`, and `.github/` already contain zero CodeRabbit references (verified via repo-wide search).
- `.coderabbit.yaml` is the sole remaining CodeRabbit file in the repository, retained previously only to suppress automated PR reviews (`auto_review.enabled: false`).

See `proposal.md` for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Completely detach the CodeRabbit GitHub App from `hongy20/ctrl-plus-plus` and delete `.coderabbit.yaml` without re-triggering automated bot reviews.

**Non-Goals:**
- Modifying CI quality gates, `vite.config.ts`, or product OpenSpec specifications.

## Decisions

1. **Uninstall GitHub App BEFORE deleting `.coderabbit.yaml`**
   - *Decision*: Require removing `hongy20/ctrl-plus-plus` from the CodeRabbit GitHub App installation in GitHub Settings (`Settings -> Integrations -> GitHub Apps` or account installation settings) before deleting `.coderabbit.yaml` on a PR.
   - *Rationale*: When `.coderabbit.yaml` is absent while the GitHub App is still active on a repo, CodeRabbit falls back to its default behavior (`auto_review.enabled: true`) and immediately begins reviewing PRs again.
   - *Alternative*: Delete `.coderabbit.yaml` first and uninstall the app later. Rejected because the deletion PR itself would trigger unwanted CodeRabbit review comments.

2. **Declare `skip_specs: true` without synthetic capability specs**
   - *Decision*: Mark `.openspec.yaml` with `skip_specs: true` and omit `specs/`.
   - *Rationale*: No merged spec under `openspec/specs/` defines CodeRabbit behavior, and removing a dormant bot config changes no runtime or CI specification.

## Risks / Trade-offs

- **[Deleting `.coderabbit.yaml` before removing the GitHub App re-enables default bot reviews]** → Enforce explicit pre-flight GitHub App removal (Task 1.1) before file deletion (Task 2.1), and verify zero CodeRabbit checks or comments appear on the deletion PR itself (Task 3.1).
