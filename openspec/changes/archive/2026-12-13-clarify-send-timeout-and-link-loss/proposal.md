# Proposal

## Why

The combined `Command send timeout and link-loss disconnect` requirement and its `500 ms` / `1000 ms` scenarios in `lwp-transport` pack two distinct behaviors into dense wording ("cap this at the remaining `1000 ms` telemetry watchdog time") and do not clearly explain compatible LEGO hubs' built-in link-loss motor cutoff (immediate when the disconnect reaches the hub, or after the unconfigurable device-and-hub link-loss timeout on an unexpected wireless drop). Splitting it into two focused requirements keeps both rules completely clear in plain language while satisfying `openspec validate --all --strict`'s 500-character limit per requirement.

## What Changes

- Split `Command send timeout and link-loss disconnect` into two focused requirements in `lwp-transport`:
  - **`Command send timeout`** (`344` chars, 4 scenarios): clearly states the `500 ms` send timeout, shortening ordinary commands when less than `500 ms` remains on the `1000 ms` telemetry watchdog, and keeping the full `500 ms` for emergency stop commands on an open link—covering inactive watchdog, active motion with `>= 500 ms` remaining, active motion with `< 500 ms` remaining, and emergency stop on an open link.
  - **`Link-loss disconnect and hub motor cutoff`** (`479` chars, 2 scenarios): clearly states cancelling queued commands and disconnecting Bluetooth immediately on send timeout or failed emergency stop, plus compatible LEGO hubs' built-in link-loss motor cutoff without assuming a fixed or app-configurable wireless timeout.
- Add a scenario-coverage rule in `openspec/config.yaml` requiring enough scenarios under each requirement to cover every distinct case, threshold branch, and exception described in its requirement text.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `lwp-transport`: Split `Command send timeout and link-loss disconnect` into `Command send timeout` (4 scenarios) and `Link-loss disconnect and hub motor cutoff` (2 scenarios), clarify built-in hub link-loss safety without assuming a fixed Bluetooth timeout, and refactor time-referencing scenarios.

## Impact

- **Documentation & OpenSpec Configuration Only:** Updates `openspec/specs/lwp-transport/spec.md` and `openspec/config.yaml` via OpenSpec sync/archive.
- **Runtime Code & Tests:** Zero runtime code, test, or `AGENTS.md` changes; matching test assertions for the two active-motion timeout scenarios are deferred until the full spec review completes.
