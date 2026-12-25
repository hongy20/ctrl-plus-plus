# Tasks

## 1. Rotating Floor & Four-Wheel Tread Kinematics

- [x] 1.1 Add `MOTION_FLOOR_MAX_YAW_DEG_PER_SEC`, `MOTION_WHEEL_TREAD_PITCH_PX`, and `MOTION_WHEEL_TREAD_MAX_PX_PER_SEC` to `src/core/constants.ts`, extend `src/core/motion-gesture.ts` with `BRAKE_PEDAL_VARIANTS`, `GEAR_BOX_VARIANTS`, 2D world-frame rotating floor coordinates (`floorX`, `floorY`, `floorHeadingDeg`), and `wheelTreadOffsetPx`, and verify forward/reverse/turning/stopped kinematics in `src/core/motion-gesture.test.ts`.

## 2. Option B Vehicle Stage & Dual-Style Brake/Shifter Components

- [x] 2.1 Upgrade `src/components/VehicleStage.tsx` (Option B tubular buggy, animated treads on all 4 wheels, 2D rotating/scrolling textured floor, curved steering trajectory path, dashed max-angle wheel guides, `CENTERED · 0%` cue, `✋ STOP` badge, and 3-column dashboard), `src/components/BrakePedal.tsx` (`'metal'` Option A drilled pedal + hydraulic bar and `'rubber'` Option B ribbed pedal + force arc), and `src/components/GearBox.tsx` (`'tbar'` Option A vertical slot lever and `'hgate'` Option B manual H-pattern gate with tap/drag and `N` neutral stop), with co-located unit tests covering both styles and interactions.

## 3. Swapped A/B Motion Lab Shell & Quality Gates

- [x] 3.1 Update `src/bench/MotionLab.tsx` to swap layout (**Brake left**, **Gearbox right**) with live `A | B` style toggles for both controls and wire `onSelectNeutral` + 2D floor/tread props, update `src/bench/MotionLab.test.tsx` and `src/__integration__/motion-lab.test.tsx`.

## 4. Quality Gates & Phone Preview Verification

- [x] 4.1 Verify `npx openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0` with `>= 80%` coverage and clean Vite PWA build.
- [ ] 4.2 Compare Option A vs Option B Brake Pedal and Gearbox live on a real phone via the HTTPS PR preview alongside the Option B stage, 4-wheel treads, and rotating floor; record winning selections before archiving.

## Workflow follow-up

- Archive `motion-control-debug-ui` after review and phone preview selection pass.
- Reuse the chosen `GearBox`, `BrakePedal`, `VehicleStage`, and `src/core/motion-gesture.ts` in `mobile-cockpit-ui` (or a follow-up cockpit integration change).
