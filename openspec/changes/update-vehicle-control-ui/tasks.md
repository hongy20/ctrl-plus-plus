# Tasks

## 1. Core LED Theme Palette, Ease-In Steering & `flip` Removal

- [x] 1.1 Create `src/core/led-theme.ts` defining accessible 10-color `LED_THEMES` and `getLedThemeCssVars()`, and verify all 10 LED colors and contrast foregrounds in `src/core/led-theme.test.ts`.
- [x] 1.2 Update `TILT_DEADZONE_DEG`, `TILT_MAX_DEG`, `MOTION_STEER_DEADZONE_DEG`, and `MOTION_STEER_MAX_DEG` to `7` / `32` in `src/core/constants.ts`, switch `computeEasedSteering()` to quadratic ease-in (`t * t`), and remove `isInverted` / `INVERTED_Z_THRESHOLD` from `src/core/motion-gesture.ts`; verify in `src/core/motion-gesture.test.ts`.

## 2. Live Target Speed & Cockpit Tilt Cleanup

- [x] 2.1 Add `getTargetSpeedMps()` to `VehicleDriver` (`src/driver/vehicle-driver.ts`) and notify subscribers whenever `commandedSpeedMps` changes across `setSpeed`, `brake`, and `executeClosedLoopManeuver`; expose `session.drive.getTargetSpeedMps()` in `src/session/vehicle-session.ts`; verify in `src/driver/vehicle-driver.test.ts` and `src/session/vehicle-session.test.ts`.
- [x] 2.2 Remove `isInverted` clamping and state from `src/hooks/use-cockpit-tilt.ts` and verify the new `7°..32°` ease-in mapping and absence of flip clamp in `src/hooks/use-cockpit-tilt.test.tsx`.

## 3. Vertically Responsive `GearBox`, Speedometer, Console & `E-STOP`

- [x] 3.1 Refactor `src/components/GearBox.tsx` to a vertically responsive CSS-percentage layout with unstretched T-bar SVG handle, aligned drag/tap targets at any height, and live visual tracking even when `disabled`; verify in `src/components/GearBox.test.tsx`.
- [x] 3.2 Update `src/components/InstrumentCluster.tsx` to remove `isInverted` / `telltale-flip` / `'0° FLIP'`, re-space the 5 telltales, add blue-ish `targetSpeedMps` highlight arc + rim marker, and change the measured-speed needle to vivid red aligned with the target highlight when `|speedMps| === |targetSpeedMps|`; verify in `src/components/InstrumentCluster.test.tsx`.
- [x] 3.3 Update `src/components/NextMoveConsole.tsx` to always render all 7 pre-programmed maneuvers center-aligned with bold road-sign SVG turn arrows, enabling only valid actions and rendering disabled actions with red prohibition circle-and-slash overlays (`data-prohibited="true"`); verify in `src/components/NextMoveConsole.test.tsx`.
- [x] 3.4 Update `src/components/DriveStep.tsx` to replace the `E-STOP` emoji with an octagonal road-sign `STOP` SVG, pass live `targetSpeedMps` to `InstrumentCluster`, drive `GearBox` from live `targetSpeedMps` (including autonomous maneuver legs), disable both `GearBox` and `BrakePedal` during active maneuvers while keeping `E-STOP` active, and remove the 3-column step grid from standby; verify in `src/components/DriveStep.test.tsx`.

## 4. Header, Option A Stepper, App-Wide Theme & MotionLab Cleanup

- [x] 4.1 Update `src/App.tsx`, `src/components/NavigationMenu.tsx`, `src/components/ConnectStep.tsx`, `src/components/CalibrateStep.tsx`, and `src/bench/BenchApp.tsx` to render the top-left `Ctrl++` header whenever the navigation menu is visible, render the Option A inline progress-dot stepper on `#/` Steps 1–2 and Step 3 standby (removing 3-column step boxes), and apply the 10-color Hub LED CSS custom-property theme across the whole app; verify in `src/App.test.tsx`, `src/components/ConnectStep.test.tsx`, `src/components/CalibrateStep.test.tsx`, and `src/bench/BenchApp.test.tsx`.
- [x] 4.2 Remove `isInverted` and `vehicle-inverted-badge` from `src/components/VehicleStage.tsx` and `src/bench/MotionLab.tsx`, and update `src/components/VehicleStage.test.tsx`, `src/bench/MotionLab.test.tsx`, and `src/__integration__/motion-lab.test.tsx` for ease-in steering and flip removal.

## 5. Integration Regressions, Glossary Sync & Full Verification

- [x] 5.1 Sync `openspec/glossary.md` with updated steering response, target-speed tracking, and maneuver lockout behavior.
- [x] 5.2 Update and expand `src/__integration__/final-vehicle-control-ui.test.tsx` to verify the `Ctrl++` header + Option A stepper, app-wide LED theme switching, target highlight vs. red needle alignment, live maneuver `GearBox` tracking with both `GearBox` and `BrakePedal` locked out, all 7 centered road-sign console icons with prohibition overlays, and removal of `telltale-flip`; verify `openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0`.
- [ ] 5.3 Run physical `42124` + mobile HTTPS preview verification across Step 1 LED themes, header/stepper layout, ease-in straight-ahead steering, target vs. current speedometer alignment, vertical `GearBox` drag responsiveness, live maneuver `GearBox` tracking with disabled brake/gearbox, octagonal `E-STOP`, and all 7 centered road-sign console icons.

## Workflow follow-up

- Review draft PR and physical `42124` verification results, then archive `update-vehicle-control-ui` with `openspec-archive-change`.
