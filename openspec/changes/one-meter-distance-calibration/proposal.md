# Proposal

## Why

1. **Homed steering does not guarantee straight travel at launch.** Today, 1-meter calibration centers steering to the rolling-homed midpoint and immediately starts the `1.0 m` drive. Because steering linkage play and mechanical asymmetry can still pull the car slightly left or right at that midpoint, the vehicle can veer off course from the start mark instead of tracking straight. Running short back-and-forth orientation-guided trim passes first refines the session home steering center until straight tracking is confirmed, returning to the starting mark before launching the actual `1.0 m` drive.
2. **The 1-meter routine calibrates distance, not speed.** Measuring actual floor travel against expected wheel travel (`measured / expected`) produces a floor distance scaling factor (`kCal`), not a motor speed controller. Renaming `One-meter speed calibration` (and `speed correction`) to `One-meter distance calibration` (and `distance correction`) aligns specs, UI labels, and code APIs with the physical quantity being calibrated while keeping the stored `kCal` profile field compatible.

## What Changes

- **Pre-drive straight-tracking trim in 1-meter distance calibration:**
  - Enable on-demand Hub orientation telemetry before starting the calibration run and wait briefly (`500 ms`) for an initial heading sample.
  - When orientation data is available, keep live heading hold disengaged and run up to `5` short forward-and-reverse verification passes (nominal `0.4 m` roll cap, `75%` shrink down to `0.2 m` on forward obstacles with up to `2` obstacle retries, `15°` early-veer cutoff, `6 s` roll timeout).
  - After each forward pass, brake, wait for coasting to settle, measure settled heading drift, and reverse the exact post-coast traveled distance back to the starting mark before adjusting steering so the vehicle stays aligned with the start line.
  - When settled drift stays within `±2°`, confirm straight tracking, update the active session's home steering center (`centerPos`) and steering summary, and start the actual `1.0 m` drive from the start mark.
  - When drift exceeds `±2°`, adjust the candidate home steering center proportionally toward straight (capped at `±8°` per pass, bounded within `50%` of each calibrated half-span inside `[leftLimit, rightLimit]`) and run the next verification pass.
  - Abort cleanly (brake and release the drive motor, leave session home center and saved calibration unchanged, return to Ready) if straight tracking fails to confirm within `5` passes or hits trim bounds while still drifting, if clear space drops below `0.2 m` or exhausts `2` obstacle retries, if return reverse stalls, if a roll times out, or if orientation updates go stale (`> 300 ms`) mid-trim.
  - When a hub provides no orientation data within `500 ms`, fall back to starting the `1.0 m` drive directly from the homed center while recording a diagnostic entry and raising a dismissible warning in the UI so the operator knows straight-tracking trim was skipped.
- **Live heading hold only during the `1.0 m` drive phase:**
  - Keep heading hold off during pre-drive straight-tracking trim passes so trim verifies pure mechanical straightness at each candidate home center.
  - Engage heading hold only once the actual `1.0 m` drive begins (when enabled and fresh heading exists), returning steering to the confirmed session home center on completion.
- **BREAKING — Rename `One-meter speed calibration` to `One-meter distance calibration`:**
  - Rename user-facing copy, specs, glossary terms, and driver/session/component APIs (`DistanceCalibrationSession`, `startDistanceCalibration`, `saveDistanceCalibration`, `DistanceCalRuler`, `DISTANCE_CAL_*`, Bench UI `Start 1m Distance Cal` / `Save Distance Cal`) from speed calibration / speed correction to distance calibration / distance correction.
  - Keep the persisted `HubProfile.calibration.kCal` property name unchanged in browser storage so strict stored-profile validation preserves existing user profiles.

## Capabilities

### New Capabilities
<!-- None; all changes modify existing capabilities. -->

### Modified Capabilities
- `vehicle-calibration`: Add pre-drive orientation-guided straight-tracking trim before the `1.0 m` drive, update session home steering center upon confirmation, and rename `One-meter speed calibration run`, `Saving measured speed calibration`, and related calibration terminology to distance calibration.
- `heading-hold`: Exclude pre-drive straight-tracking trim passes from heading-hold engagement, engage heading hold only for the `1.0 m` drive after trim confirmation, and update terminology to 1-meter distance calibration.
- `hub-imu-telemetry`: Subscribe on demand across the full 1-meter distance calibration flow (including pre-drive straight-tracking trim) and rename speed calibration terminology to distance calibration.
- `calibration-ui-controls`: Rename the interactive calibration ruler requirement and distance correction preview terminology from speed calibration to distance calibration.
- `bench-test-ui`: Update Bench UI labels (`Start 1m Distance Cal`, `Save Distance Cal`) and homing/center summary behavior when pre-drive straight-tracking trim updates session center.
- `vehicle-session`: Rename session calibration coordination and availability terminology from speed calibration / speed correction to distance calibration / distance correction.
- `hub-profiles`: Rename saved calibration terminology from speed calibration / speed correction to distance calibration / distance correction while retaining the persisted `kCal` schema key.

## Impact

- **Core & Driver**: `src/core/constants.ts`, `src/core/storage.ts` (`CalibrationEpochScope`), `src/driver/state-machine.ts`, `src/driver/telemetry.ts`, `src/driver/calibration.ts`, `src/driver/vehicle-driver.ts`.
- **Session & UI**: `src/session/vehicle-session.ts`, `src/components/DistanceCalRuler.tsx` (replacing `SpeedCalRuler.tsx`), `src/bench/BenchApp.tsx`.
- **Tests**: `src/core/storage.test.ts`, `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, `src/session/vehicle-session.test.ts`, `src/components/DistanceCalRuler.test.tsx`, `src/bench/BenchApp.test.tsx`, and `src/__integration__/driver-lifecycle.test.ts`.
- **Docs & Sibling Changes**: `openspec/glossary.md`, `scripts/opds/book-order.json`; follow-up reconciliation notes for unapplied `battery-curves-and-estop-guard` and `mobile-cockpit-ui` changes.
