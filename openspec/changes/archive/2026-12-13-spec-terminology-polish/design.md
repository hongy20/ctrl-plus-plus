# Design

## Context

Following the plain-language spec polish, a review of `openspec/specs/lwp-transport/spec.md` and `openspec/specs/vehicle-driver/spec.md` identified remaining inconsistent or unclear terminology (`Partial connection failure cleans up cleanly`, `motion-monitor`, and `emergency drive-brake` / `emergency steering-release`) as well as two distinct timing limits (`500 ms` and `1000 ms`) that lacked crisp inline definitions.

## Goals / Non-Goals

**Goals:**
- Standardize terminology across `lwp-transport` and `vehicle-driver` without changing any runtime thresholds, state transitions, or behavior.
- Explicitly define the `500 ms` command send timeout and the `1000 ms` telemetry watchdog timeout and how they interact during motion.

**Non-Goals:**
- Changing runtime TypeScript/React code or tests.

## Decisions

1. **Standardized terminology (using `REMOVED` + `ADDED` wherever scenario titles change, since OpenSpec strict validation rejects scenario renames inside `MODIFIED`):**
   - `Partial connection failure cleans up cleanly` → `Connection setup failure closes link and stays disconnected` (and replace `fails cleanly` with `reports failure`), moving `Bluetooth hub connection setup` → `Bluetooth hub pairing and setup`.
   - `motion-monitor` / `Connection safety monitor during motion` → `telemetry watchdog` / `Telemetry watchdog during motion`, moving `Automatic disconnect on unresponsive hub communication` → `Command send timeout and link-loss disconnect`.
   - `emergency drive-brake` / `emergency steering-release` / `drive brake and steering release` → `emergency stop commands` and plain-verb phrasing (*brake the drive motor and cut steering power*), moving `Immediate emergency stop` → `Emergency stop behavior` and `Safe hub disconnection` → `Voluntary and unexpected disconnection` (while `Priority delivery for emergency stop commands` stays `MODIFIED`).
2. **Explicit timeout definitions:**
   - `500 ms` **command send timeout**: maximum wait for a single outbound Bluetooth send (`GATT_WRITE_TIMEOUT_MS`).
   - `1000 ms` **telemetry watchdog timeout**: maximum time allowed without fresh feedback from the active motor while Driving or Calibrating (`WATCHDOG_TIMEOUT_MS`).
   - Ordinary commands during motion cap their send timeout at the remaining `1000 ms` telemetry watchdog time, whereas emergency stop commands on a still-open link always get the full `500 ms` command send timeout.
3. **Purpose alignment:**
   - Update `vehicle-driver` `## Purpose` during sync to replace `motion monitoring` with `telemetry watchdog protection`.
