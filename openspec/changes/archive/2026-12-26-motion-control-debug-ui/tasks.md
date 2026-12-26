# Tasks

## 1. Core Gesture Engine, Rotating Floor & Four-Wheel Treads

- [x] 1.1 Update `DRIVE_GEARS` / `DRIVE_GEAR_META` in `src/core/motion-gesture.ts` to five forward gears (`1`: `+20%`, `2`: `+40%`, `3`: `+60%`, `4`: `+80%`, `5`: `+100%`) plus `R` (`-50%`), preserving 2D rotating floor and 4-wheel tread kinematics, and verify in `src/core/motion-gesture.test.ts`.
- [x] 1.2 Remove unused `BRAKE_PEDAL_VARIANTS`, `GEAR_BOX_VARIANTS`, `MOTION_LOCK_STATUSES`, `MOTION_SENSOR_STATUSES`, their derived types, and `resetMotionDrive` from `src/core/motion-gesture.ts` and update `src/core/motion-gesture.test.ts`.

## 2. Finalized Vehicle Stage, Ribbed Rubber Brake & Sequential T-Bar Gearbox

- [x] 2.1 Implement the bird's-eye tubular off-road buggy `VehicleStage` with 4-wheel animated treads, 2D rotating floor, curved trajectory ribbon, dashed max-angle guides, `✋ STOP` badge, and 3-column dashboard.
- [x] 2.2 Implement direct vertical `clientY` `role="slider"` handlebar dragging on `'tbar'` (pointer, touch fallback, keyboard) with live handlebar tracking and detent snapping, plus `resolveGearForSpeedPct` forward auto-downshifting on short `-20%` brake taps.
- [x] 2.3 Remove the `metal` variant and `variant` prop from `src/components/BrakePedal.tsx` (keeping only the ribbed rubber spring pedal + 5-segment force arc) and remove the `hgate` variant, `computeHgateTrackPath`, and `variant` prop from `src/components/GearBox.tsx` (keeping only the sequential T-bar slider); update `src/components/BrakePedal.test.tsx` and `src/components/GearBox.test.tsx`.

## 3. Simplified MotionLab Workspace

- [x] 3.1 Remove the `Start Motion` / `Stop Motion`, `Lock Inactive`, `Sensors Inactive`, error/rotation banners, fullscreen, portrait orientation lock, and `A | B` style switcher headers from `src/bench/MotionLab.tsx`; attach `deviceorientation` automatically on mount with silent one-shot iOS permission request on first pointer interaction and detach on unmount; revert `orientation: 'portrait'` in `vite.config.ts`; update `src/bench/MotionLab.test.tsx` and `src/__integration__/motion-lab.test.tsx`.

## 4. Quality Gates & Phone Preview Verification

- [x] 4.1 Verify `npx openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0` with `>= 80%` coverage and clean Vite PWA build.
- [x] 4.2 Compare Option A vs Option B Brake Pedal and Gearbox live on a real phone via the HTTPS PR preview alongside the Option B stage, 4-wheel treads, and rotating floor; record winning selections before archiving (winners: **Ribbed Rubber Brake** + **Sequential T-Bar Gearbox**; H-gate, metal brake, and session/lock/sensor bar removed).

## Workflow follow-up

- Archive `motion-control-debug-ui` after review.
- Reuse `GearBox`, `BrakePedal`, `VehicleStage`, and `src/core/motion-gesture.ts` in `mobile-cockpit-ui` (or a follow-up cockpit integration change).
