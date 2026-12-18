# Proposal

## Why

Physical `42124` testing on the floor uncovered two related steering problems:

1. **Stationary homing stalls early on tire scrub.** Sweeping steering while the vehicle sits still builds floor resistance against the tires and can stop before hitting the real left/right mechanical limits. Driving slowly forward during each sweep avoids static scrub so both limits reflect actual hardware stops, and reversing the matched travel distance after each limit returns the vehicle to its starting spot ready for subsequent operations.
2. **`Steer 0%` does not hold a straight course.** A physical `42124` bench trace (2026-12-08, forward run at `0.72 m/s` right after `Steer 0%`) showed the steering encoder (port `0x01`) holding within `-1…0°` while Hub IMU raw yaw (`0x63`, axis 0) still drifted `19° → 6° → 58°` (~`39°` over ~1.6 m). Steering calibration traces from 2026-12-12 also showed `STEER_CAL_MAX_POWER = 40` centering stopped short (`11` vs `7`) and rolled off center (`10 → 1`) compared to driving `STEER_MAX_POWER = 75`, while forward and reverse drifts differed.

Remembering the straight/home steering intention across calibration, stops, and direction changes and closing a direction-aware IMU heading-hold loop during driving and 1-meter speed calibration keeps the vehicle tracking straight on the floor directly, eliminating the slower multi-pass static straight-roll center trim.

## What Changes

- **Rolling steering auto-homing (replaces stationary homing and removes static straight-roll trim):**
  - Pass 1 rolls slowly forward (`STEER_CAL_ROLL_SPEED = 25`) while gently sweeping steering (`STEER_CAL_MAX_POWER = 40`) to stop 1, brakes drive, holds stop 1, and reverses exact post-coast travel back toward start.
  - Pass 2 rolls slowly forward while gently sweeping steering to stop 2, validates `>= 20°` span, and centers steering to the midpoint with `STEER_MAX_POWER` while reversing exact post-coast travel back toward start (rolling tires avoid static scrub and unwind the arc).
  - Releases the drive motor, commits session limits and midpoint center, initializes the remembered steering intention to straight/home (`0`), and returns to Ready.
  - Aborts cleanly without applying limits on drive stall, exceeding `0.6 m` forward homing travel, homing/return timeout, `< 20°` span, or profile reset/forget/preset change.
- **Remembered straight/home intention & IMU heading hold:**
  - Calibration initializes steering intention to straight (`0`); stops, brakes, and direction reversals preserve straight intention until the user commands steering outside the center deadband (`HEADING_HOLD_STEER_DEADBAND = 0.05`).
  - When enabled, steering is calibrated, steering intention is straight, and fresh IMU heading exists (`<= 300 ms`), the driver engages a direction-aware PI controller around `centerPos` during non-zero driving (locking reference after a `300 ms` settle window) and during 1-meter speed calibration (locking starting heading immediately from freshly centered wheels).
  - Correction flips sign in reverse, stays bounded (`HEADING_HOLD_MAX_CORRECTION_NORM = 0.5`), ignores `±1°` deadband, gates steady-bias integral above `0.05 m/s`, rate-limits writes (`HEADING_HOLD_MAX_HZ = 10`, `>= 2°` step), and turns off immediately on user steering outside deadband, stop/brake completion, 1-meter speed calibration finish/abort, stale IMU, disable, diverging error, emergency stop, low-battery cutoff, drive stall, disconnect, steering calibration, or hub epoch change. Exits for stop, completed speed cal, stale IMU, or disable while straight send one command back to `centerPos`.
- **Calibration hold power:** Post-homing steering positioning (pass-2 midpoint return centering and 1-meter speed calibration centering) uses `STEER_MAX_POWER` (`75`), while stop-seeking pushes stay at `STEER_CAL_MAX_POWER` (`40`).
- **BREAKING — Simplify `SteeringCalibrationResult`:** Narrow `SteeringCalibrationResult` to `{ leftLimit, rightLimit, centerPos }` and remove straight-roll trim fields (`mode`, `rawCenterPos`, `finalCenterPos`, `measuredYawDeltaDeg`, `attempts`) and `SteeringCalibrationMode`; update Bench UI's steering summary slot to show calibrated limits and center.
- **Session & Bench UI:** Expose `session.drive.setHeadingHoldEnabled()`, `isHeadingHoldEnabled()` (session-scoped, on by default), and `getHeadingHoldStatus()`; record `HeadingHold` `state` debug log entries on engage/disengage; add a `Heading Hold` toggle and live readout (reference, error, correction) in Bench UI without shifting layout.

- **On-demand Hub IMU orientation & straight-driving keepalive polling:**
  - Discover the Hub `0x003B` orientation port passively on `0x04` attach without subscribing during connect or rolling steering homing, eliminating parked `READY` BLE traffic and debug log flooding.
  - Subscribe (`0x41` delta interval `1°`, notifications enabled) only while actively `DRIVING` or during 1-meter speed calibration, poll `PortValueRequest` via a `WATCHDOG_POLL_SKIP_WINDOW_MS` (`120 ms`) quiet-interval keepalive timer whenever active IMU telemetry stays silent `>= 120 ms` so straight driving never triggers false `stale_imu`, and disable notifications (`0x41 ... 00`) plus clear cached IMU state on returning to `READY`, `EMERGENCY_STOP`, or `DISCONNECTED`.
- **Active-only background tab-hidden E-STOP (`mobile-guards` / `pwa-shell` reconciliation):**
  - Restrict `visibilitychange` (`'hidden'`) and `pagehide` emergency-stop latching in `src/lifecycle/mobile-guards.ts` (and `openspec/changes/mobile-cockpit-ui`) to `'DRIVING'` and `'CALIBRATING'`, so backgrounding tabs while parked in `'READY'` no longer falsely latches `EMERGENCY_STOP`.

## Capabilities

### New Capabilities

- `heading-hold`: Remembered straight steering intention and closed-loop, IMU-based heading keeping while driving or running 1-meter speed calibration with straight intention, including engage/disengage rules, direction-aware bounded correction, safety overrides, session API, and Bench readout.

### Modified Capabilities

- `hub-imu-telemetry`: Replace continuous connect-time IMU streaming with passive `0x003B` port discovery and on-demand subscription during `DRIVING` and 1-meter speed calibration, quiet-interval keepalive polling (`>= 120 ms`), and unsubscribing/clearing IMU readout when idle or stopped.
- `vehicle-calibration`: Replace stationary steering homing and static straight-roll trim with forward-rolling homing + reverse-to-start return passes, use driving hold power for post-homing centering, initialize straight steering intention on completion, and enable IMU heading hold during 1-meter speed calibration.
- `bench-test-ui`: Update the steering calibration summary requirement from trim summary to homing limits and center summary.

## Impact

- **Code**: `src/core/constants.ts`, `src/core/contracts.ts`, `src/driver/telemetry.ts`, `src/driver/heading-hold.ts` (new pure controller), `src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`, `src/lifecycle/mobile-guards.ts`, `src/bench/BenchApp.tsx`.
- **Tests**: Co-located unit/component tests (`src/driver/heading-hold.test.ts`, `src/driver/telemetry.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/lifecycle/mobile-guards.test.ts`, `src/bench/BenchApp.test.tsx`) and `src/__integration__/driver-lifecycle.test.ts` regressions (rolling homing + reverse return + on-demand IMU + keepalive poll + 2026-12-08 floor drift replay).
- **Hardware/protocol**: Session-only LWP `StartSpeed` / `StartPower` / `GoToAbsolutePosition` / `PortInputFormatSetup` / `PortInformationRequest(PortValue)` writes only; nothing persisted on the hub.
- **Sequencing/dependencies**: Builds on `imu-calibration-flow` IMU heading telemetry, reconciles `mobile-cockpit-ui` (`pwa-shell` active-only tab-hidden E-STOP), and requires physical confirmation of `imuYawPolarity` on `42124`. Follow-up reconciliations needed for `autonomous-u-turn` (suspend heading hold during maneuver), `battery-curves-and-estop-guard` (`bench-test-ui` summary text), and `openspec/glossary.md` on archive.
