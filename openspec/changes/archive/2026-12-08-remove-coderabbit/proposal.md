# Proposal

## Why

CodeRabbit auto-reviews were disabled in `.coderabbit.yaml` (PR `#33`), leaving a dormant third-party configuration file in the repository root. Completely removing CodeRabbit eliminates stale bot config files and revokes unused GitHub App repository access.

## What Changes

- Uninstall or revoke `hongy20/ctrl-plus-plus` access from the **CodeRabbit GitHub App** first (critical ordering: deleting `.coderabbit.yaml` while the app remains installed causes CodeRabbit to fall back to its remote default `auto_review.enabled: true`).
- Delete `.coderabbit.yaml` from the repository root.
- Audit repository files, webhooks, and branch protection settings to confirm zero remaining CodeRabbit references or checks.

## Capabilities

### New Capabilities

_None._ (`skip_specs: true` — pure repository tooling and external GitHub App removal; no product specification changes.)

### Modified Capabilities

_None._

## Impact

- **Repository Files**: `.coderabbit.yaml` (deleted).
- **External Settings**: CodeRabbit GitHub App installation access for `hongy20/ctrl-plus-plus` (removed by repository owner).
