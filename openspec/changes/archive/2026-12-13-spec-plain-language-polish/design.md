# Design

## Context

`openspec/specs/lwp-transport/spec.md` and `openspec/specs/vehicle-session/spec.md` were previously refactored for behavior-first reading, but retained a few leftover technical phrases (`stalled writes`, `volatile`, `immediate emergency-stop priority`, and `roll back cleanly on partial failure`). None of these edits alter product behavior, thresholds (`500 ms` send deadline, `1000 ms` motion-monitor deadline), or runtime code.

## Goals / Non-Goals

**Goals:**
- Replace remaining BLE/storage jargon with plain everyday phrasing accessible to non-technical e-book readers.
- Keep `lwp-transport` and `vehicle-session` behavior, thresholds, and error handling 100% unchanged.

**Non-Goals:**
- Changing runtime TypeScript/React code, tests, or active feature change proposals.
- Rewriting `motion monitor` (tracked separately if desired later).

## Decisions

1. **Direct terminology replacements:**
   - `stalled writes` / `write` → `unresponsive hub communication` / `send deadline` / `command fails to send` (using `REMOVED` + `ADDED` for the renamed requirement).
   - `volatile` → `temporary, session-only` / `Temporary Hub LED color control` (using `RENAMED` on both specs).
   - `roll back cleanly on partial failure` → `clean up and stay disconnected if any setup step fails midway` (using `REMOVED` + `ADDED` as `Bluetooth hub connection setup` so its scenario title also drops `rolls back`).
   - `immediate emergency-stop priority` → `jump to the front of the command queue, cancel any waiting ordinary drive and steering commands, and send next as soon as the single active transmission finishes`.
   - Update `lwp-transport` `## Purpose` during sync to match the plain-language phrasing.
