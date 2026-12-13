# Proposal

## Why

The combined `Command send timeout and link-loss disconnect` requirement in `lwp-transport` packed two distinct behaviors into dense wording ("cap this at the remaining `1000 ms` telemetry watchdog time") and did not clearly explain compatible LEGO hubs' built-in link-loss motor cutoff (immediate when the disconnect reaches the hub, or after the unconfigurable device-and-hub link-loss timeout on an unexpected wireless drop). A full audit against `openspec/config.yaml`'s scenario-coverage rule also identified missing edge-case and boundary scenarios across `lwp-transport` requirements (`Ordered hub command delivery`, `Priority delivery for emergency stop commands`, `Command send timeout`, `Link-loss disconnect and hub motor cutoff`, and `Session-only hub commands`).

## What Changes

- Split `Command send timeout and link-loss disconnect` into two focused requirements in `lwp-transport`:
  - **`Command send timeout`** (`344` chars, 5 scenarios): covers inactive watchdog (`500 ms`), active motion with `>= 500 ms` remaining (capped at `500 ms`), active motion with `< 500 ms` remaining (shortened to remaining time), emergency stop during motion with `< 500 ms` remaining on an open link (retaining `500 ms`), and emergency stop triggered on `1000 ms` watchdog expiry on an open link (retaining `500 ms`).
  - **`Link-loss disconnect and hub motor cutoff`** (`479` chars, 4 scenarios): covers full `500 ms` send timeout disconnect, shortened motion-watchdog deadline disconnect, failed emergency stop disconnect, and ordinary non-timeout write failure keeping Bluetooth open, plus LEGO hubs' built-in link-loss motor cutoff without assuming a fixed or app-configurable wireless timeout.
- Complete scenario coverage across the remaining `lwp-transport` requirements:
  - **`Ordered hub command delivery`** (2 scenarios): refine concurrent arrival-order scenario to three commands so strict FIFO queuing among waiting commands is explicit.
  - **`Priority delivery for emergency stop commands`** (2 scenarios): add preservation of waiting non-motor commands (such as LED updates) queued behind an emergency stop.
  - **`Session-only hub commands`** (2 scenarios): add positive scenario permitting temporary per-session commands that reset on power-off.
- Add a scenario-coverage rule in `openspec/config.yaml` requiring enough scenarios under each requirement to cover every distinct case, threshold branch, and exception described in its requirement text.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `lwp-transport`: Split `Command send timeout and link-loss disconnect` into `Command send timeout` (5 scenarios) and `Link-loss disconnect and hub motor cutoff` (4 scenarios), refine `Ordered hub command delivery` (2 scenarios), and add missing edge-case/boundary scenarios to `Priority delivery for emergency stop commands` (2 scenarios) and `Session-only hub commands` (2 scenarios).

## Impact

- **Documentation & OpenSpec Configuration Only:** Updates `openspec/specs/lwp-transport/spec.md` and `openspec/config.yaml` via OpenSpec sync/archive.
- **Runtime Code & Tests:** Zero runtime code, test, or `AGENTS.md` changes; matching test assertions for newly added spec scenarios are deferred until the full spec review completes.
