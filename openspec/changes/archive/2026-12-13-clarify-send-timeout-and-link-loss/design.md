# Design

## Context

See `proposal.md` (`## Why`) for the motivation behind splitting `Command send timeout and link-loss disconnect` into two requirements and ensuring full scenario coverage across `lwp-transport`.

## Goals / Non-Goals

**Goals:**
- Split `Command send timeout and link-loss disconnect` into `Command send timeout` (`344` chars) and `Link-loss disconnect and hub motor cutoff` (`479` chars) so both timeout rules and the LEGO hub's built-in link-loss cutoff read clearly in plain language while remaining within `openspec validate --all --strict`'s 500-character limit.
- Achieve complete scenario coverage across all 6 `lwp-transport` requirements (`Bluetooth hub pairing and setup`, `Ordered hub command delivery`, `Priority delivery for emergency stop commands`, `Command send timeout`, `Link-loss disconnect and hub motor cutoff`, and `Session-only hub commands`) in line with `openspec/config.yaml`.
- Explicitly document the LEGO hub's built-in link-loss motor cutoff without assuming a fixed or app-configurable wireless timeout.

**Non-Goals:**
- Changing runtime TypeScript/React code, timeout constants (`GATT_WRITE_TIMEOUT_MS`, `WATCHDOG_TIMEOUT_MS`), tests (deferred until all specs are reviewed), or `AGENTS.md`.

## Decisions

1. **Plain conditional phrasing and complete branch coverage for `500 ms` send timeout vs. `1000 ms` telemetry watchdog countdown:**
   - State directly in `Command send timeout` that each outbound command has up to `500 ms` to finish sending, and that during Driving or Calibrating an ordinary command times out earlier only if less than `500 ms` remains before the `1000 ms` telemetry watchdog expires without motor feedback.
   - Cover all five distinct timing branches as explicit scenarios under `Command send timeout`: inactive watchdog (`500 ms`), active motion with `>= 500 ms` remaining (capped at `500 ms`), active motion with `< 500 ms` remaining (shortened to remaining watchdog time), emergency stop during motion when `< 500 ms` remains on an open link (`500 ms`), and emergency stop on `1000 ms` watchdog expiry on an open link (`500 ms`).
   - *Alternative considered:* Omitting the `< 500 ms` emergency stop motion scenario or active-motion cap/shorten branches. Rejected as incomplete under the `openspec/config.yaml` scenario-coverage rule.

2. **Explicit built-in hub link-loss cutoff and disconnect boundaries without an assumed wireless timeout duration:**
   - State clearly in `Link-loss disconnect and hub motor cutoff` that compatible LEGO hubs have a built-in safety feature that automatically stops all motors when the Bluetooth connection is lost—immediately when the disconnect reaches the hub, or after the Bluetooth link-loss timeout expires if the wireless link drops unexpectedly.
   - Cover all four disconnect/failure boundaries: exceeding the full `500 ms` send timeout, exceeding the shortened `< 500 ms` motion-watchdog deadline, failed emergency stop command, and the boundary contrast where a non-timeout ordinary command failure keeps Bluetooth connected.
   - Omit any assumed fixed duration (such as `2 s`) because Web Bluetooth (`device.gatt.connect()`) exposes no BLE supervision-timeout configuration and LWP v3 defines no command to set it; the wireless drop timeout is negotiated by the host OS Bluetooth stack and hub firmware.

3. **Complete scenario coverage across queue ordering, priority preservation, and volatile-only safety:**
   - Refine `Ordered hub command delivery` to demonstrate three concurrent commands executing in arrival order so multi-item FIFO queueing is explicit.
   - Add `Emergency stop jumps ahead of queued non-motor commands without cancelling them` under `Priority delivery for emergency stop commands` to distinguish non-motor commands (e.g., LED changes) from cancelled motor commands.
   - Add `Session-only hub commands are permitted` under `Session-only hub commands` to cover the positive case alongside persistent-write refusal.

4. **Split via `REMOVED` + `ADDED` to preserve clarity under `--strict`:**
   - Replace `Command send timeout and link-loss disconnect` (`REMOVED`) with `Command send timeout` (`ADDED`, 344 chars, 5 scenarios) and `Link-loss disconnect and hub motor cutoff` (`ADDED`, 479 chars, 4 scenarios).

## Risks / Trade-offs

- [Reader assumes the app sets the hub's wireless link-loss duration] → Explicitly state in `Link-loss disconnect and hub motor cutoff` that the Bluetooth link-loss timeout is set by the device and hub and is not configurable by the app.
- [New spec scenarios await matching unit test assertions] → Deferred intentionally per user request until all spec reviews finish, tracked for the subsequent test-coverage pass.
