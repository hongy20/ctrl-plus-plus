# Tasks

## 1. Core Contracts, Constants & Landscape Roll Orientation

- [x] 1.1 Add `RECOVERY_REVERSE_CLEARANCE_METERS`, `TURN_90_TARGET_YAW_DEG`, `TURN_90_YAW_TOLERANCE_DEG`, and `STEER_COALESCE_INTERVAL_MS` to `src/core/constants.ts`, and add `STALL_DIRECTIONS` / `StallDirection`, `RECOVERY_MANEUVER_KINDS` / `RecoveryManeuverKind`, and `RecoveryManeuverResult` to `src/core/contracts.ts`; verify with `npx tsc --noEmit`.
- [x] 1.2 Extend `extractRollFromOrientation(betaDeg, gammaDeg, screenAngleDeg = 0)` in `src/core/motion-gesture.ts` to rotate device roll by active screen angle across `0°`, `90°`, `180°`, and `270°`/`-90°` while preserving `isInverted` screen-down detection, and verify portrait + both landscape orientations in `src/core/motion-gesture.test.ts`.

## 2. Stall Direction & Closed-Loop Recovery Maneuvers (#67)

- [x] 2.1 Generalize `src/driver/maneuvers.ts` to support `reverse_left_90`, `reverse_right_90`, `reverse_uturn_180` (with `0.25 m` straight reverse clearance first, early stall exit counting toward the trapped guard without aborting on the first stall), `forward_left_90`, and `forward_right_90` (`84°` / `172°` targets, `7`-leg cap, trapped guard, instant abort), keeping existing `UTurnController` behavior intact; verify all branches in `src/driver/maneuvers.test.ts`.
- [x] 2.2 Track `blockedDirection` (`'forward' | 'reverse' | null`) in `VehicleDriver` (`src/driver/vehicle-driver.ts`) clearing on drive, brake, maneuver start, E-STOP, and disconnect; wire shared on-demand IMU maneuver startup, `runRecoveryManeuver`, and instant preemption on manual/safety events; verify in `src/driver/vehicle-driver.test.ts`.
- [x] 2.3 Expose `getBlockedDirection()`, `runRecoveryManeuver()`, and `canRunRecoveryManeuver` (with diagnostic logging when enabled) on `VehicleSession` (`src/session/vehicle-session.ts`), and verify in `src/session/vehicle-session.test.ts`.

## 3. Compact Reusable Controls, Fullscreen & Tilt Hooks

- [x] 3.1 Add optional `compact` responsive sizing support to `src/components/BrakePedal.tsx` and `src/components/GearBox.tsx` so they fit `100%` height inside short landscape columns without breaking `MotionLab` default sizing; verify in `src/components/BrakePedal.test.tsx` and `src/components/GearBox.test.tsx`.
- [x] 3.2 Implement `src/hooks/use-cockpit-fullscreen.ts` (synchronous `requestFullscreen` + `screen.orientation.lock('landscape')`, silent exit bypass, `fullscreenchange` E-STOP callback, and `matchMedia` landscape-aspect fallback for unsupported standalone/iOS devices) and verify all branches in `src/hooks/use-cockpit-fullscreen.test.tsx`.
- [x] 3.3 Implement `src/hooks/use-cockpit-tilt.ts` (one-shot iOS orientation permission, landscape-aware roll mapping, `TILT_DEADZONE_DEG`/`TILT_MAX_DEG` ease-out curve, `STEER_COALESCE_INTERVAL_MS` throttling, screen-down `0%` lock, and pausing outbound steering while `session.drive.isManeuverActive()` is true) and verify in `src/hooks/use-cockpit-tilt.test.tsx`.

## 4. 3-Pod Instrument Cluster, Console & Wizard Steps (#69)

- [x] 4.1 Build pure read-only `src/components/InstrumentCluster.tsx` (curved binnacle hood, hub-LED brow glow, 6 fixed telltale lamps `HUB`/`HOLD`/`(!)`/`STALL`/`AUTO`/`FLIP`, left `E–F` battery & `C–H` temp wing pod, center `240°` radial speedometer dial + `m/s`/`%` readout + gear window, right steering angle arc + rotating 3-spoke wheel, zero buttons, zero `VehicleStage`) and verify in `src/components/InstrumentCluster.test.tsx`.
- [x] 4.2 Build fixed-height `src/components/NextMoveConsole.tsx` (compact icon switches for forward stall, reverse stall, and normal stopped `READY` U-turns, active maneuver spinner, quiet cruising state, zero layout shift) and verify in `src/components/NextMoveConsole.test.tsx`.
- [x] 4.3 Build `src/components/ConnectStep.tsx` (Step 1: connect guide, hub name, curved battery `%` + `V`, temp `°C`, saved `Alkaline`/`NiMH` selector, saved 10-color LED swatch grid, `Disconnect`, `Next`, and inline low-battery warning disabling `Next` while keeping chemistry switching active) and verify in `src/components/ConnectStep.test.tsx`.
- [x] 4.4 Build `src/components/CalibrateStep.tsx` (Step 2: responsive portrait/landscape layout, `Back`, required steering calibration with reserved summary slot, collapsible optional 1m distance calibration reusing `DistanceCalRuler`, and `Next` gated on steering readiness) and verify in `src/components/CalibrateStep.test.tsx`.
- [x] 4.5 Build `src/components/DriveStep.tsx` (Step 3: pre-session standby with `NavigationMenu` + `Start`, active fullscreen landscape cockpit with no menu and no scroll, `E-STOP` + compact `BrakePedal` + `InstrumentCluster` + `NextMoveConsole` + compact `GearBox`, `1st`-gear auto-cruise on `target_reached` completion in `READY`, recoverable E-STOP `Resume` overlay re-entering fullscreen landscape, and higher-priority disconnect/low-battery `Restart` error overlay across Steps 2–3) and verify in `src/components/DriveStep.test.tsx`.

## 5. Hash Routing, Navigation Menu & Bench Cleanup

- [x] 5.1 Build `src/components/NavigationMenu.tsx` (top-right sandwich drawer listing `#/`, `#/bench`, `#/motion` with disconnect notice), build `src/App.tsx` (hash routing, `installMobileLifecycleGuards` mounted once, BLE disconnect + debug-log policy on every route change, `controlResetKey` forcing `#/` back to Step 1), update `src/main.tsx` to render `<App session={session} />` with `DebugLogger({ enabled: false })` by default, and remove the internal workspace switcher from `src/bench/BenchApp.tsx` (keeping auto-logging enabled on mount); verify in `src/App.test.tsx` and updated `src/bench/BenchApp.test.tsx`.

## 6. Integration Regressions, Glossary Sync & Full Verification

- [x] 6.1 Update `src/__integration__/motion-lab.test.tsx` to navigate via top-level `App` hash routing (verifying BLE disconnect on route switch and zero motor commands in `#/motion`), and add end-to-end integration scenarios under `src/__integration__/` covering full Step 1 → Step 2 → Step 3 flow, forward/reverse stall direction → `#67` console recovery → `1st`-gear auto-cruise, manual preemption & trapped/leg-limit non-cruise, tilt pause during maneuvers, fullscreen-exit E-STOP + `Resume`, and disconnect/low-battery `Restart` override; verify `npm test` passes.
- [x] 6.2 Update `openspec/glossary.md` to sync stalled travel direction and stall recovery maneuvers with the specs, and verify `openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0` with `>= 80%` coverage and clean Vite PWA build.
- [x] 6.2b Fix PR #70 bench-test findings: add E-STOP `Exit` button (silent fullscreen exit + BLE disconnect + Step 1), harden `BrakePedal` long-press and `VehicleDriver.brake` `commandEpoch` + full-stop `sendBrakeHold` guarantee, quantize & single-in-flight coalesce `useCockpitTilt` with `window.orientation` fallback and `VehicleDriver` manual-steer correction guard, minify `DebugLogger.exportTraceJson()`, expose `session.debugLog.record`, and temporarily enable `#/` logging with `Copy Logs` buttons on standby/E-STOP/fault overlays; add unit & integration regressions.
- [ ] 6.3 Run physical `42124` + mobile HTTPS preview verification across Step 1 setup, Step 2 steering/distance calibration, Step 3 pre-session `Start` → fullscreen landscape lock, landscape tilt steering (both `90°` and `270°` orientations), `BrakePedal`/`GearBox` responsiveness, forward/reverse stall recovery icons + `1st`-gear auto-cruise, fullscreen-exit E-STOP + `Resume`/`Exit`, and sandwich-menu route-change disconnection. Before archiving, remove temporary `Copy Logs` buttons and restore `#/` diagnostic logging default to off.

## Workflow follow-up

- Review implementation and physical `42124` verification results, then archive `final-vehicle-control-ui` with `openspec-archive-change`.
