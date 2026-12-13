# Design

## Context

See `proposal.md` (`## Why`) for the motivation behind splitting `Command send timeout and link-loss disconnect` into two requirements and refactoring its time-referencing scenarios in `lwp-transport`.

## Goals / Non-Goals

**Goals:**
- Split `Command send timeout and link-loss disconnect` into `Command send timeout` (`344` chars) and `Link-loss disconnect and hub motor cutoff` (`479` chars) so both timeout rules and the LEGO hub's built-in link-loss cutoff read clearly in plain language while remaining within `openspec validate --all --strict`'s 500-character limit.
- Refactor the three time-referencing (`500 ms` / `1000 ms`) scenarios into clear behavioral wording.
- Explicitly document the LEGO hub's built-in link-loss motor cutoff without assuming a fixed or app-configurable wireless timeout.

**Non-Goals:**
- Changing runtime TypeScript/React code, timeout constants (`GATT_WRITE_TIMEOUT_MS`, `WATCHDOG_TIMEOUT_MS`), tests (deferred until all specs are reviewed), or `AGENTS.md`.

## Decisions

1. **Plain conditional phrasing and complete branch coverage for `500 ms` send timeout vs. `1000 ms` telemetry watchdog countdown:**
   - State directly in `Command send timeout` that each outbound command has up to `500 ms` to finish sending, and that during Driving or Calibrating an ordinary command times out earlier only if less than `500 ms` remains before the `1000 ms` telemetry watchdog expires without motor feedback.
   - Cover all four distinct timing branches as explicit scenarios under `Command send timeout`: inactive watchdog (`500 ms`), active motion with `>= 500 ms` remaining (capped at `500 ms`), active motion with `< 500 ms` remaining (shortened to remaining watchdog time), and emergency stop on an open link (`500 ms`).
   - *Alternative considered:* Referring only to abstract "remaining watchdog budget" or omitting active-motion cap/shorten scenarios. Rejected as harder for non-technical readers and incomplete under the `openspec/config.yaml` scenario-coverage rule.

2. **Explicit built-in hub link-loss cutoff without an assumed wireless timeout duration:**
   - State clearly in `Link-loss disconnect and hub motor cutoff` that compatible LEGO hubs have a built-in safety feature that automatically stops all motors when the Bluetooth connection is lost—immediately when the disconnect reaches the hub, or after the Bluetooth link-loss timeout expires if the wireless link drops unexpectedly.
   - Omit any assumed fixed duration (such as `2 s`) because Web Bluetooth (`device.gatt.connect()`) exposes no BLE supervision-timeout configuration and LWP v3 defines no command to set it; the wireless drop timeout is negotiated by the host OS Bluetooth stack and hub firmware.
   - *Alternative considered:* Mentioning `2 s` in the requirement based on physical `42124` bench verification criteria. Rejected so the normative spec does not assume an unconfigurable platform/firmware timeout value.

3. **Split via `REMOVED` + `ADDED` to preserve clarity under `--strict`:**
   - Replace `Command send timeout and link-loss disconnect` (`REMOVED`) with `Command send timeout` (`ADDED`, 344 chars, 4 timing scenarios) and `Link-loss disconnect and hub motor cutoff` (`ADDED`, 479 chars, 2 disconnect scenarios).
   - *Alternative considered:* Dropping `--strict` in `AGENTS.md` or compressing the single combined requirement under 500 characters. Rejected because the user prefers keeping strict OpenSpec validation intact while giving each behavior clear, uncompressed wording.

## Risks / Trade-offs

- [Reader assumes the app sets the hub's wireless link-loss duration] → Explicitly state in `Link-loss disconnect and hub motor cutoff` that the Bluetooth link-loss timeout is set by the device and hub and is not configurable by the app.
- [New active-motion scenarios await matching unit test assertions] → Deferred intentionally per user request until all spec reviews finish, tracked for the subsequent test-coverage pass.
