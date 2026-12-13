# Tasks

## 1. Command Send Timeout & Link-Loss Spec Clarification

- [x] 1.1 Author the `lwp-transport` delta spec splitting `Command send timeout and link-loss disconnect` into `Command send timeout` and `Link-loss disconnect and hub motor cutoff` and refactoring the three `500 ms` / `1000 ms` scenarios.
- [x] 1.2 Sync `clarify-send-timeout-and-link-loss` into `openspec/specs/lwp-transport/spec.md` and validate with `openspec validate --specs --strict`.
- [x] 1.3 Archive `clarify-send-timeout-and-link-loss` and verify `openspec validate --all --strict`.
