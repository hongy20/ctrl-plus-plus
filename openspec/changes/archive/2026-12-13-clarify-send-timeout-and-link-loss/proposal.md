# Proposal

## Why

The `Command send timeout and link-loss disconnect` requirement and its `500 ms` / `1000 ms` scenarios in `lwp-transport` use dense wording ("cap this at the remaining `1000 ms` telemetry watchdog time") and do not spell out how compatible LEGO hubs automatically stop all motors on Bluetooth connection loss (immediately if the disconnect reaches the hub, or after the hub/device link-loss timeout on an unexpected drop without assuming an unconfigurable fixed duration).

## What Changes

- Rephrase the `Command send timeout and link-loss disconnect` requirement description in `lwp-transport` to clearly state the `500 ms` send limit, when less than `500 ms` remains on the `1000 ms` telemetry watchdog countdown, and the hub's built-in link-loss motor cutoff behavior without assuming a fixed wireless timeout duration.
- Refactor the three scenarios under `Command send timeout and link-loss disconnect` that reference `500 ms` or `1000 ms` into plain, unambiguous behavioral wording while preserving all scenario titles and runtime behavior.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `lwp-transport`: Clarify `Command send timeout and link-loss disconnect` description (including hub built-in link-loss motor cutoff without assuming a fixed Bluetooth timeout) and refactor its `500 ms` / `1000 ms` scenarios.

## Impact

- **Documentation & OpenSpec Workflow Only:** Updates `openspec/specs/lwp-transport/spec.md` via OpenSpec sync/archive.
- **Runtime Code & Tests:** Zero runtime code or test changes.
