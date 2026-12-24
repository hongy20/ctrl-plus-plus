# Proposal

## Why

GitHub Issue #58 reports that drive stall detection is not trustworthy on the `42124` Off-Road Buggy. Encoder-only wheel-speed monitoring misses flat-floor blockages whenever the open rear differential spins one or both wheels against an obstacle (turning into an obstacle, hitting an angled wall with or without heading hold, or spinning straight against a wall), and it waits out a full 2-second startup grace period even after the wheels have already reached active driving speed.

## What Changes

- End the startup and reversal stall grace period early once measured wheel speed reaches active travel speed in the target direction, cutting post-launch crash detection latency while keeping standstill acceleration protected.
- Add kinematic wheel-slip stall detection while Driving (outside autonomous U-turns) using drive wheel speed, measured steering position, continuous heading, and on-demand hub accelerometer telemetry:
  - **Turning and angled-wall rotational slip:** when wheels spin at active speed and front wheels are steered (manually or by heading hold after an angled wall deflects heading), flag a drive stall if continuous heading fails to rotate in the expected turn direction across a sustained window.
  - **Straight-line translational slip:** using tilt-compensated longitudinal hub acceleration, flag a drive stall on pinned launches from standstill where wheels spin up without corresponding chassis acceleration, and on straight-on collisions where sharp opposing chassis deceleration does not recover while wheels continue spinning.
  - **False-positive and fallback guards:** ignore brief door-frame bumps where momentary slip or impact deceleration recovers quickly, keep session drive stall detection suppressed during autonomous U-turns, and fall back cleanly to wheel-speed stall detection when orientation or accelerometer updates are unavailable or stale.
- Subscribe to the hub's built-in 3-axis accelerometer on demand during Driving only (discovering its port passively on connect and disabling/clearing it on Ready, Calibrating, Emergency Stop, or Disconnected).
- Extend vehicle presets (including the `42124` Off-Road Buggy baseline) with longitudinal accelerometer and pitch axis/polarity alignment metadata.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `drive-stall-detection`: End startup and reversal grace early once active wheel speed is reached in the target direction, and add kinematic wheel-slip stall detection (turning yaw-rate mismatch, pinned-launch slip, and straight-on collision slip without recovery) with door-frame bump immunity, autonomous U-turn exclusion, and graceful sensor-absent fallback.
- `hub-imu-telemetry`: Add passive discovery and on-demand Driving-only subscription, quiet-interval polling, and exit cleanup for the hub's built-in 3-axis accelerometer alongside existing orientation tracking.
- `vehicle-catalog`: Extend the `42124` Off-Road Buggy preset requirement with longitudinal accelerometer and pitch alignment alongside existing orientation alignment.

## Impact

- Affected code: `src/core/constants.ts`, `src/core/contracts.ts`, `src/core/catalog.ts`, `src/driver/telemetry.ts`, `src/driver/drive-stall.ts`, and `src/driver/vehicle-driver.ts`.
- Documentation and tests: `openspec/glossary.md`, co-located unit tests (`src/core/catalog.test.ts`, `src/driver/telemetry.test.ts`, `src/driver/drive-stall.test.ts`, `src/driver/vehicle-driver.test.ts`), and `src/__integration__/` regression tests.
- Protocol and compatibility: Strictly session-only BLE commands; zero idle streaming in Ready or Calibrating. No breaking API or UI contract changes (`Blocked: drive stalled` alert and protective stop behavior remain intact).
