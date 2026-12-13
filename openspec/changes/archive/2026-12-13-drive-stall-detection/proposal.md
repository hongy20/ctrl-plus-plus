# Proposal

## Why

When the vehicle hits an obstacle and can't move, the drive motor keeps pushing at the commanded speed. That strains the motor and the gears, drains the battery, and the driver gets no feedback. The app already gets drive encoder telemetry and already detects stalls during steering calibration, so it can spot a blocked drive the same way.

## What Changes

- Detect a **drive stall**: the commanded drive speed is non-zero, but the measured drive speed stays near zero longer than a stall window, after a grace period that follows each start from standstill.
- When a stall is detected, apply a protective stop (brake the drive to zero). The driver stays connected and does not enter `EMERGENCY_STOP`. Expose a "blocked" flag through `VehicleSession`.
- The blocked flag clears only on the next accepted `setSpeed` or `brake` command, on emergency stop, or on disconnect.
- Record a `state`/`err` debug log entry for each stall detection so traces show it.
- Show a "Blocked" banner in the Bench UI.
- Thresholds (stall speed, stall window, grace period) are named tuning constants that will be tuned on the physical `42124` rig.

## Capabilities

### New Capabilities

- `drive-stall-detection`: Detects a blocked drive motor while driving, stops it to protect the motor, and reports the blocked condition to the UI.

### Modified Capabilities

_None._ (Stall detection is a separate capability layered on the driver. The `vehicle-driver`, `vehicle-session`, and `bench-test-ui` capabilities from `reset-and-core-driver` are not archived yet, so any changes to their requirements are folded in here as ADDED requirements.)

## Impact

- Code: `src/core/constants.ts` (new tuning constants), `src/driver/` (a stall monitor fed by drive telemetry and the commanded speed), `src/session/vehicle-session.ts` (`session.drive.isBlocked()` / capability flag), `src/bench/BenchApp.tsx` (banner), plus co-located tests and a `src/__integration__/` regression scenario.
- Hardware: uses only the existing volatile motor commands. No new LWP messages.
- Sequencing: implement after `reset-and-core-driver` (and ideally after `bench-polish-and-named-led-colors`, so bench traces are captured by default).
