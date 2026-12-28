# Tasks

## 1. Extended 10-Color Hub LED Theme

- [x] 1.1 Add `<meta name="theme-color" content="#031017" />` to `index.html`, extend `LED_THEMES` and `getLedThemeCssVars()` in `src/core/led-theme.ts` with `bg`, `surface`, `surfaceElevated`, `headerBg`, `borderSubtle`, `track`, and `textMuted`, and verify all 15 CSS variables across all 10 LED colors in `src/core/led-theme.test.ts`.

## 2. Live Vehicle Steering Feedback & Raw Phone Tilt

- [x] 2.1 Add `getCurrentSteerNorm()` to `VehicleDriver` (`src/driver/vehicle-driver.ts`) with subscriber notification when target steering changes, expose `session.drive.getCurrentSteerNorm()` in `src/session/vehicle-session.ts`, and verify in `src/driver/vehicle-driver.test.ts` and `src/session/vehicle-session.test.ts`.
- [x] 2.2 Expose raw signed `tiltDeg` from `useCockpitTilt` (`src/hooks/use-cockpit-tilt.ts`) without emitting redundant `0` BLE writes inside the deadzone, and verify in `src/hooks/use-cockpit-tilt.test.tsx`.

## 3. Clean Path Routing, Centered Sandwich Icon & Surface Theming

- [x] 3.1 Add `spaSubroutePages()` plugin in `vite.config.ts` to emit `bench/index.html` and `motion/index.html` from `index.html` on bundle close.
- [x] 3.2 Update `src/components/NavigationMenu.tsx` with a vertically centered inline 3-bar SVG icon (`nav-menu-icon`), remove hash strings (`#/`, `#/bench`, `#/motion`), and theme button/drawer surfaces.
- [x] 3.3 Migrate `src/App.tsx` to History API path routing (`/`, `/bench`, `/motion` under base path + `popstate`), apply extended LED theme variables to root shell, header, `document.body`, and `meta[name="theme-color"]`, theme panels in `src/components/ConnectStep.tsx`, `src/components/CalibrateStep.tsx`, and `src/bench/BenchApp.tsx`, and update `src/App.test.tsx`.

## 4. Flat Gearbox & Bottom-Tray Kill-Switch E-STOP

- [x] 4.1 Restyle `src/components/GearBox.tsx` as flat (`data-style="flat"`, no 3D metallic gradients), replace the handle with a flat pill containing a vertically centered symmetric SVG grip icon (`tbar-handle-icon`), remove `%` labels, align `src/components/BrakePedal.tsx` resting surface/border with theme variables, and update `src/components/GearBox.test.tsx`.
- [x] 4.2 Move `cockpit-estop-btn` into `src/components/NextMoveConsole.tsx` with an emergency power kill-switch SVG (`estop-icon`), keeping it enabled whenever `canEmergencyStop` is true alongside the 7 centered road-sign maneuver icons; give `BrakePedal` full left-column height in `src/components/DriveStep.tsx` and wire `tiltDeg` + `getCurrentSteerNorm()` to `InstrumentCluster`; update `src/components/NextMoveConsole.test.tsx` and `src/components/DriveStep.test.tsx`.

## 5. Re-Ordered Dashboard with Center Racing Yoke & Colored Tilt Zones

- [x] 5.1 Redesign `src/components/InstrumentCluster.tsx`: remove `voltageMv` / `cluster-voltage` from left pod (battery + temp only), move clean `240°` speedometer (no `cluster-speed-mps` / `cluster-speed-pct`) and gear window to right pod, and render the semi-transparent center racing yoke (`cluster-steering-wheel`, non-round butterfly/yoke path synced to live vehicle `steerPct`) with 5 colored tilt zones and raw phone `cluster-tilt-needle`; update `src/components/InstrumentCluster.test.tsx`.

## 6. Glossary, Integration Tests & Full Verification

- [x] 6.1 Update `openspec/glossary.md` to reflect full-app LED background/surface theming and update `src/__integration__/motion-lab.test.tsx` and `src/__integration__/final-vehicle-control-ui.test.tsx` for clean paths, extended theme vars, bottom-tray `E-STOP`, overlay removal, and vehicle-synced racing yoke + tilt needle.
- [x] 6.2 Run `openspec validate --all --strict && npm run lint && npm test && npm run build && test -f dist/bench/index.html && test -f dist/motion/index.html` and confirm exit code `0`.

## 7. Wide Straight Zone, Ease-Out Steering, Enlarged Yoke & Color-Coded Battery Bar

- [x] 7.1 Update `TILT_DEADZONE_DEG` and `MOTION_STEER_DEADZONE_DEG` to `12` in `src/core/constants.ts`, switch `computeEasedSteering()` to quadratic ease-out (`1 - (1 - t)^2`) in `src/core/motion-gesture.ts`, add `BATTERY_COLOR_BANDS` and `getBatteryBarColor()` in `src/core/battery-curves.ts`, and update `src/core/battery-curves.test.ts`, `src/core/motion-gesture.test.ts`, and `src/hooks/use-cockpit-tilt.test.tsx`.
- [x] 7.2 Apply `getBatteryBarColor()` to `ConnectStep.tsx` (`step1-battery-bar`) and `InstrumentCluster.tsx` (left pod `lcx=82`, `BATTERY_COLOR_BANDS` background + `cluster-battery-bar`), enlarge the center racing yoke (`data-yoke-width="124"` inside `224×188` HUD frame, right pod `rcx=458`, bottom-corner `TILT`/`STEER` readouts), and update `ConnectStep.test.tsx`, `InstrumentCluster.test.tsx`, `MotionLab.test.tsx`, `src/__integration__/motion-lab.test.tsx`, and `src/__integration__/final-vehicle-control-ui.test.tsx`.
- [x] 7.3 Run `openspec validate --all --strict && npm run lint && npm test && npm run build && test -f dist/bench/index.html && test -f dist/motion/index.html` and confirm exit code `0`.

## 8. Auto-Maneuver Yoke Sync & Tilt Lockout

- [x] 8.1 Add `getTargetSteerNorm()` to `VehicleDriver` (`src/driver/vehicle-driver.ts`) and expose `session.drive.getTargetSteerNorm()` in `src/session/vehicle-session.ts`, with unit tests in `src/driver/vehicle-driver.test.ts` and `src/session/vehicle-session.test.ts`.
- [x] 8.2 In `src/components/DriveStep.tsx`, feed the racing yoke from `getTargetSteerNorm()` while `isManeuverActive` is true, pass `enabled: cockpitActive && !isManeuverActive` to `useCockpitTilt`, and pass `tiltDisabled={isManeuverActive}` to `InstrumentCluster` (`src/components/InstrumentCluster.tsx`, wrapping tilt zones/ticks/needle in `cluster-tilt-indicator` with dimmed `TILT OFF`); add unit tests in `src/components/InstrumentCluster.test.tsx` and `src/components/DriveStep.test.tsx`.
- [x] 8.3 Add integration regression assertions in `src/__integration__/final-vehicle-control-ui.test.tsx` verifying `cluster-tilt-indicator` disables (`TILT OFF`) during `reverse_right_90`, `cluster-steering-wheel` rotates to right lock (`rotate(90.0)`) on forward turn leg 1 despite stale `0x01` telemetry, and tilt re-enables after the maneuver ends.
- [x] 8.4 Run `openspec validate --all --strict && npm run lint && npm test && npm run build && test -f dist/bench/index.html && test -f dist/motion/index.html` and confirm exit code `0`.
