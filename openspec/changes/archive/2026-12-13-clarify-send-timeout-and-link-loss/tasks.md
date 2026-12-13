# Tasks

## 1. Command Send Timeout & Link-Loss Spec Clarification

- [x] 1.1 Author the `lwp-transport` delta spec covering `Ordered hub command delivery` (2 scenarios), `Priority delivery for emergency stop commands` (2 scenarios), `Command send timeout` (5 scenarios), `Link-loss disconnect and hub motor cutoff` (4 scenarios), and `Session-only hub commands` (2 scenarios), and add the scenario-coverage rule to `openspec/config.yaml`.
- [x] 1.2 Sync `clarify-send-timeout-and-link-loss` into `openspec/specs/lwp-transport/spec.md` and validate with `openspec validate --specs --strict`.
- [x] 1.3 Archive `clarify-send-timeout-and-link-loss` and verify `openspec validate --all --strict`.
