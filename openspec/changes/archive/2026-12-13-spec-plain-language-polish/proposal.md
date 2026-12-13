# Proposal

## Why

Several headings and phrases in the Bluetooth transport (`lwp-transport`) and session (`vehicle-session`) specifications still use internal technical jargon—such as `stalled writes`, `volatile`, `immediate emergency-stop priority`, and `roll back cleanly on partial failure`—that is unintuitive for non-technical readers and makes `stalled writes` easy to confuse with mechanical wheel stalls.

## What Changes

- Polish `lwp-transport` requirement headings, scenarios, and purpose text into plain behavioral language: replace `stalled writes` / `write` with `unresponsive hub communication` / `send deadline` / `command fails to send`, replace `volatile` with `temporary, session-only`, replace `immediate emergency-stop priority` with explicit queue-jumping behavior, and replace `roll back cleanly on partial failure` with `clean up and stay disconnected if any setup step fails midway`.
- Rename `Volatile Hub LED color control` to `Temporary Hub LED color control` in `vehicle-session`.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `lwp-transport`: Rephrase connection failure cleanup, emergency-stop queue priority, unresponsive command disconnect, and temporary session-only hub commands in plain behavioral language without altering thresholds or behavior.
- `vehicle-session`: Rename the Hub LED requirement from `Volatile Hub LED color control` to `Temporary Hub LED color control` to match its plain-language description.

## Impact

- **Documentation & OpenSpec Workflow Only:** Updates `openspec/specs/lwp-transport/spec.md` and `openspec/specs/vehicle-session/spec.md` via OpenSpec sync/archive.
- **Runtime Code & Tests:** Zero runtime code or test changes.
