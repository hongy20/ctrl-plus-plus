# Design

## Context

See `proposal.md` (`## Why`) for the motivation behind clarifying `Command send timeout and link-loss disconnect` and refactoring its time-referencing scenarios in `lwp-transport`.

## Goals / Non-Goals

**Goals:**
- Rephrase `Command send timeout and link-loss disconnect` and its three time-referencing (`500 ms` / `1000 ms`) scenarios in plain, unambiguous language while preserving all scenario titles and runtime behavior.
- Explicitly document the LEGO hub's built-in link-loss motor cutoff behavior without assuming a fixed or app-configurable wireless timeout.

**Non-Goals:**
- Changing runtime TypeScript/React code, timeout constants (`GATT_WRITE_TIMEOUT_MS`, `WATCHDOG_TIMEOUT_MS`), or tests.

## Decisions

1. **Plain conditional phrasing for the `500 ms` send timeout vs. `1000 ms` telemetry watchdog countdown:**
   - Explain directly that each outbound command has up to `500 ms` to finish sending, and that during Driving or Calibrating an ordinary command times out earlier only if less than `500 ms` remains before the `1000 ms` telemetry watchdog expires without motor feedback.
   - Mirror this phrasing across the three time-referencing scenarios (`Ordinary commands without an active telemetry watchdog use the full send timeout`, `Unresponsive ordinary command during motion disconnects immediately`, and `Emergency stop commands retain the full send timeout on an open link`).
   - *Alternative considered:* Referring only to abstract "remaining watchdog budget" without tying it to `< 500 ms` remaining on the `1000 ms` watchdog. Rejected as harder for non-technical readers to follow.

2. **Explicit built-in hub link-loss cutoff without an assumed wireless timeout duration:**
   - State clearly that compatible LEGO hubs have a built-in safety feature that automatically stops all motors when the Bluetooth connection is lost—immediately when the disconnect reaches the hub, or after the Bluetooth link-loss timeout expires if the wireless link drops unexpectedly.
   - Omit any assumed fixed duration (such as `2 s`) because Web Bluetooth (`device.gatt.connect()`) exposes no BLE supervision-timeout configuration and LWP v3 defines no command to set it; the wireless drop timeout is negotiated by the host OS Bluetooth stack and hub firmware.
   - *Alternative considered:* Mentioning `2 s` in the requirement based on physical `42124` bench verification criteria. Rejected so the normative spec does not assume an unconfigurable platform/firmware timeout value.

3. **Preserve scenario titles to keep a single `## MODIFIED Requirements` delta:**
   - Keep all four existing scenario titles verbatim so `openspec validate --all --strict` accepts a single `## MODIFIED Requirements` block cleanly without needing `REMOVED` + `ADDED`.

## Risks / Trade-offs

- [Reader assumes the app sets the hub's wireless link-loss duration] → Explicitly state in the requirement text that the Bluetooth link-loss timeout is set by the device and hub and is not configurable by the app.
