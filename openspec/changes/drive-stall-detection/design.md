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
2. **Thresholds as constants in `src/core/constants.ts`.** Starting guesses: `DRIVE_STALL_SPEED_MPS ≈ 0.03`, `DRIVE_STALL_WINDOW_MS ≈ 400`, `DRIVE_STALL_GRACE_MS = DRIVE_ACC_TIME_MS` (currently 2000 ms). Tune them on the rig.
3. **Protective stop reuses the brake hold path** (`StartPower(drivePort, 127)`) through ordinary priority, not emergency priority. This is a protective stop, not a safety fault.
4. **Optional ratio threshold.** Instead of an absolute speed, flag when `|measured| < k · |commanded|` (e.g. `k = 0.1`) to handle low commanded speeds. Decide this during tuning (see Open Questions).

## Risks / Trade-offs

- [False positives at very low commanded speeds or on high-friction surfaces like carpet] → grace period, ratio threshold option, and rig tuning.
- [Telemetry gaps (BLE hiccups) look like zero speed] → reset the stall window when consecutive drive frames are separated by the telemetry idle timeout or longer. The idle-zero from missing frames is the watchdog's job, not the stall monitor's.
- [Wheel slip on smooth floors gives encoder motion without vehicle motion] → can't be detected from the encoder. Accept.

## Open Questions

- Absolute vs ratio-based stall threshold, and the final constant values. Answer with bench traces on `42124`.
- Should a stall also briefly flash or change the Hub LED as physical feedback? Can be decided later without changing the detection approach.
- Should the cockpit UI (`mobile-cockpit-ui`) add haptic feedback when blocked? That belongs to the cockpit change.
