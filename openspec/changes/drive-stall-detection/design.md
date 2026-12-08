# Design

## Context

- `TelemetryStore` derives EMA-smoothed `speedDegPerSec` from drive `POS` (`0x45`) frames. It snaps to `0` after `150` ms with no angle change and goes idle-zero after `300` ms without frames.
- `VehicleDriver` tracks `commandedSpeedMps` and a watchdog/heartbeat poller (`WATCHDOG_POLL_HZ`) that keeps drive telemetry flowing while `DRIVING`.
- Steering calibration already uses stall detection (`STALL_SPEED_DEG_S`, `STALL_HOLD_MS`). The same pattern applies to the drive motor.

## Goals / Non-Goals

**Goals:**
- Detect a blocked drive reliably using existing telemetry only, and stop the motor.

**Non-Goals:**
- Motor current/power sensing (Technic Hub current port), automatic retry or reverse, or distinguishing between obstacle types.
- The steering hold/centering issue (tracked separately).

## Decisions

1. **Stall monitor inside the driver layer.** A small `DriveStallMonitor` (in `src/driver/`) is evaluated on each drive telemetry update and on heartbeat ticks. It takes `commandedSpeedMps`, the live speed, the drive frame timestamp, and the time of the last motion-start command. Only new drive frames advance the window; heartbeat ticks can expire stale telemetry. *Why*: the driver owns the commanded/measured speed and state transitions, and `session` only exposes the flag.
2. **Thresholds as constants in `src/core/constants.ts` (confirmed via `42124` wooden-floor traces).** Finalized values: `DRIVE_STALL_SPEED_MPS = 0.03`, `DRIVE_STALL_WINDOW_MS = 400`, `DRIVE_STALL_GRACE_MS = DRIVE_ACC_TIME_MS` (`2000` ms). Traces (`tireDiameterMm = 71.6`, `kCal = 1.0`, `driveGearRatio = 28/12`, `drivePolarity = -1`):
   - All normal `+30%` (`0.121 m/s`) and `+60%` (`0.241 m/s`) starts cleared `0.03 m/s` in `497–526 ms`, and free-rolling dips stayed `>= 0.052–0.066 m/s`.
   - Blocked `+30%` drive dropped below `0.03 m/s` at `+4006 ms`, dead-locked at `0.000 m/s` at `+4231 ms`, showed periodic gear-windup creep lurches peaking at `0.0172 m/s` (`0.14×` commanded speed), and held `0.000 m/s` for `1.2 s`.
   - Keep the spec's **absolute** `0.03 m/s` threshold rather than a `0.10` ratio threshold, because `0.14×` gear-creep lurches at `+30%` would reset a ratio window (`0.012 m/s`). A brief bumper bounce-back on impact (`> 0.03 m/s` for ~`100–200 ms`) merely defers stall-window start until wheels settle against the obstacle, then flags cleanly after `400 ms`.
3. **Protective stop reuses the brake hold path** (`StartPower(drivePort, 127)`) through ordinary priority, not emergency priority. This is a protective stop, not a safety fault.
4. **Preventing stalled poll aliasing (`WATCHDOG_POLL_SKIP_WINDOW_MS = 120`).** Traces revealed that when the drive dead-locked at constant angle (`-5029°`), `WATCHDOG_POLL_SKIP_WINDOW_MS = 180` skipped every second `200 ms` `PortValueRequest(0x00)` tick after a `~30 ms` BLE reply, stretching frame gaps to `390–404 ms` (`>= IDLE_ZERO_TIMEOUT_MS = 300 ms`) and resetting the stall window on every poll. Tightening it to `120 ms` keeps zero redundant polls while streaming (`45–60 ms` frames) and guarantees `~200 ms` stalled poll replies (`< 300 ms`).

## Risks / Trade-offs

- [False positives at very low commanded speeds or on high-friction surfaces like carpet] → grace period (`2000 ms`) and carpet bench verification (Task `4.2`).
- [Telemetry gaps (BLE hiccups) look like zero speed] → reset the stall window when consecutive drive frames are separated by the telemetry idle timeout (`300 ms`) or longer. The idle-zero from missing frames is the watchdog's job, not the stall monitor's.
- [Wheel slip on smooth floors gives encoder motion without vehicle motion] → can't be detected from the encoder. Accept.

## Open Questions

- ~~Absolute vs ratio-based stall threshold, and the final constant values. Answer with bench traces on `42124`.~~ **Resolved (Task `1.1`)**: Keep absolute `DRIVE_STALL_SPEED_MPS = 0.03`, `DRIVE_STALL_WINDOW_MS = 400`, `DRIVE_STALL_GRACE_MS = DRIVE_ACC_TIME_MS = 2000`; carpet tuning confirmation remains part of Task `4.2`.
- Should a stall also briefly flash or change the Hub LED as physical feedback? Can be decided later without changing the detection approach.
- Should the cockpit UI (`mobile-cockpit-ui`) add haptic feedback when blocked? That belongs to the cockpit change.
