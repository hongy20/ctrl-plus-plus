# Tasks

## 1. Detach External GitHub App

- [x] 1.1 In GitHub Settings (account Integrations / repo GitHub Apps), uninstall CodeRabbit or remove `hongy20/ctrl-plus-plus` from its selected repositories, and confirm no CodeRabbit webhook or branch-protection status check remains.

## 2. Remove Repository Configuration

- [x] 2.1 Delete `.coderabbit.yaml` from the repository root and run `rg -in --hidden --glob '!.git' --glob '!openspec/changes/remove-coderabbit/**' "coderabbit|code-rabbit" .` to confirm zero remaining repository references.

## 3. Verification

- [x] 3.1 Run `openspec validate --all --strict && npm run lint && npm test && npm run build`, and confirm the PR deleting `.coderabbit.yaml` receives zero CodeRabbit checks, reviews, or summary comments.
