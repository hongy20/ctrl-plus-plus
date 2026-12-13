# Proposal

## Why

The `lwp-transport` and `vehicle-driver` specifications still contain awkward or confusing phrasing (`Partial connection failure cleans up cleanly`, `motion-monitor`, and mixed `emergency drive-brake` / `emergency steering-release` terminology), and the relationship between the `500 ms` command send timeout and the `1000 ms` telemetry watchdog timeout is not explicitly defined.

## What Changes

- Rephrase `Partial connection failure cleans up cleanly` to `Connection setup failure closes link and stays disconnected`.
- Replace `motion-monitor` and `Connection safety monitor during motion` with `telemetry watchdog` and `Telemetry watchdog during motion`.
- Replace `emergency drive-brake`, `emergency steering-release`, and `drive brake and steering release` with `emergency stop commands` and plain-verb phrasing (*brake the drive motor and cut steering power*).
- Explicitly define the `500 ms` command send timeout (max wait for one outbound Bluetooth send) and the `1000 ms` telemetry watchdog timeout (max active-motor feedback silence during Driving or Calibrating), and clarify how they interact.

## Capabilities

### New Capabilities
*(none)*

### Modified Capabilities
- `lwp-transport`: Rephrase setup failure scenario, standardize on `telemetry watchdog` and `emergency stop commands` (*brake the drive motor and cut steering power*), and define the `500 ms` command send timeout and `1000 ms` telemetry watchdog timeout explicitly.
- `vehicle-driver`: Rename `Connection safety monitor during motion` to `Telemetry watchdog during motion`, standardize on `telemetry watchdog` and plain-verb stop phrasing, and explicitly define the `1000 ms` telemetry watchdog timeout and `500 ms` command send timeout.

## Impact

- **Documentation & OpenSpec Workflow Only:** Updates `openspec/specs/lwp-transport/spec.md` and `openspec/specs/vehicle-driver/spec.md` via OpenSpec sync/archive.
- **Runtime Code & Tests:** Zero runtime code or test changes.
