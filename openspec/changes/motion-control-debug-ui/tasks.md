# Tasks

## 1. Horizon-Referenced Eased Tilt Steering & Gear/Brake Engine

- [x] 1.1 Update `src/core/constants.ts` (remove unused pitch/accel/brake-rate constants; add `MOTION_BRAKE_STEP_PCT`, `MOTION_BRAKE_MIN_HOLD_PCT`, `MOTION_FLOOR_TILE_PX`, `MOTION_FLOOR_MAX_PX_PER_SEC`), refactor `src/core/motion-gesture.ts` to horizon-referenced roll with quadratic ease-out steering, speed-holding gears (`1st`, `2nd`, `3rd`, `R`), cubic ease-out tap/hold braking, and scrolling floor integration, and verify all branches in `src/core/motion-gesture.test.ts`.

## 2. Reusable Cockpit Components

- [x] 2.1 Implement prop-driven `src/components/GearBox.tsx`, `src/components/BrakePedal.tsx`, and `src/components/VehicleStage.tsx` (scrolling textured floor, `✋` stop badge, pivoting front wheels with dashed max-angle guides, explicit `0%` centered indicator, and speed/gear/steering dashboard) with co-located unit tests in `src/components/GearBox.test.tsx`, `src/components/BrakePedal.test.tsx`, and `src/components/VehicleStage.test.tsx`.

## 3. Simplified Motion Lab & Integration Isolation Tests

- [x] 3.1 Refactor `src/bench/MotionLab.tsx` to combine fullscreen portrait lock lifecycle and unexpected-rotation reset with `VehicleStage`, `GearBox`, and `BrakePedal` (removing `Set Flat Here`, `Zero Speed`, bullseye graph, pitch readouts, and gesture tuning sliders), update `src/bench/MotionLab.test.tsx`, and update `src/__integration__/motion-lab.test.tsx` to verify active hub connections stay open with zero outbound packets during gear, brake, and tilt interactions.

## 4. Glossary Cleanup, Quality Gates & Phone Preview Verification

- [x] 4.1 Remove obsolete `Flat baseline` and `Stop-latch` entries from `openspec/glossary.md` and verify `npx openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0` with `>= 80%` coverage and clean Vite PWA build.
- [ ] 4.2 Verify eased tilt-to-turn steering, `GearBox`, `BrakePedal` tap-vs-hold feel, bird's-eye `VehicleStage` scrolling floor, dashed wheel guides, and portrait lock on a real phone via the HTTPS PR preview before archiving.

## Workflow follow-up

- Archive `motion-control-debug-ui` after review and phone preview verification pass.
- Reuse `GearBox`, `BrakePedal`, `VehicleStage`, and `src/core/motion-gesture.ts` in `mobile-cockpit-ui` (or a follow-up cockpit integration change).
