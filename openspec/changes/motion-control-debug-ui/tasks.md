# Tasks

## 1. Pure 3D Pitch/Tilt Projection & Gesture Simulation Engine

- [x] 1.1 Add default motion gesture constants (`MOTION_STEER_DEADZONE_DEG`, `MOTION_STEER_MAX_DEG`, `MOTION_PITCH_DEADZONE_DEG`, `MOTION_PITCH_MAX_DEG`, `MOTION_ACCEL_RATE_PCT_PER_SEC`, `MOTION_BRAKE_RATE_PCT_PER_SEC`, `MOTION_MAX_DT_SEC`) to `src/core/constants.ts`, implement pure 3D gravity-projected baseline/angle extraction, crosshair deadzone normalization, screen-down guard, and stop-latched `stepMotionGesture(...)` state machine in `src/core/motion-gesture.ts`, and verify all deadzone, scaling, clamping, cruise hold, acceleration/braking rate, stop-latch, re-arm, and screen-down scenarios with unit tests in `src/core/motion-gesture.test.ts`.

## 2. Motion Lab Sandbox UI & Orientation Lock Lifecycle

- [x] 2.1 Implement `src/bench/MotionLab.tsx` with `Start Motion` / `Stop Motion` (permission request, fullscreen + `screen.orientation.lock('portrait-primary')` with graceful fallback badges, and unmount/stop cleanup), unexpected-rotation safety reset and warning, 2D bullseye pad with crosshair deadzone bands and live dot, active pitch/steering/speed/angle badges (with distinct stop-latch highlighting), `Set Flat Here`, `Zero Speed`, and live tuning sliders with `Reset Defaults`; verify lifecycle, fallback, permission-denied, rotation warning, visualization, and tuning scenarios in co-located `src/bench/MotionLab.test.tsx`.

## 3. Workspace Switcher, Manifest Portrait Default & Integration Tests

- [x] 3.1 Add a top-level `Bench` | `Motion Lab` workspace switcher in `src/bench/BenchApp.tsx` (defaulting to `Bench` and preserving active `VehicleSession` connections without passing `session` to `MotionLab`), add `orientation: 'portrait'` to the `VitePWA` manifest in `vite.config.ts`, update `src/bench/BenchApp.test.tsx`, and add end-to-end sandbox integration tests in `src/__integration__/motion-lab.test.tsx` verifying active hub connections stay open and zero motor commands fire while using Motion Lab.

## 4. Glossary Sync, Quality Gates & Phone Preview Verification

- [x] 4.1 Sync `openspec/glossary.md` if recurring motion gesture terms (such as stop-latch) are introduced into main specs, and verify `npx openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0` with `>= 80%` coverage and clean Vite PWA build.
- [ ] 4.2 Verify tap-to-fullscreen portrait orientation lock, unexpected-rotation fallback (if applicable), `Set Flat Here`, combined roll steering + pitch acceleration/braking, and stop-latch feel on a real phone via the HTTPS PR preview; record any tuned default constant adjustments before archiving.

## Workflow follow-up

- Archive `motion-control-debug-ui` after review and phone preview verification pass.
- Fold validated `src/core/motion-gesture.ts` behavior and tuned constants into `mobile-cockpit-ui` (or a follow-up cockpit integration change).
