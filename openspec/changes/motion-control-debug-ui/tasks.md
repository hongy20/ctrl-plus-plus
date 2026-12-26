# Tasks

## 1. Rotating Floor, Four-Wheel Treads & 5+R Gear Table

- [x] 1.1 Update `DRIVE_GEARS` / `DRIVE_GEAR_META` in `src/core/motion-gesture.ts` to five forward gears (`1`: `+20%`, `2`: `+40%`, `3`: `+60%`, `4`: `+80%`, `5`: `+100%`) plus `R` (`-50%`), preserving 2D rotating floor and 4-wheel tread kinematics, and verify in `src/core/motion-gesture.test.ts`.

## 2. Option B Vehicle Stage, Metallic T-Bar SVG & 5+R H-Gate

- [x] 2.1 Rebuild the `'tbar'` SVG in `src/components/GearBox.tsx` to match the Option A mockup (brushed-steel slot bezel, dark inner channel, 3D T-bar grip with silver end-caps, stalk, glowing LED strip, detent ticks + sub-ticks, active highlight box) and expand `'hgate'` to a 3-column 5-speed + Reverse gate (`1/3/5`, `2/4/R`, `N`); verify tap and drag across all 7 slots in `src/components/GearBox.test.tsx`.
- [x] 2.2 Replace `'tbar'` custom pointer drag with a native 7-step vertical range slider over the left slot channel (confining `gear-btn-*` buttons to the right label column), move `'hgate'` gear labels outside the H tracks with clean pockets and a text-free spherical knob, and animate the `'hgate'` knob orthogonally along the H channels via the Neutral crossbar; update `src/components/GearBox.test.tsx` and `src/__integration__/motion-lab.test.tsx`.
- [x] 2.3 Replace the rotated `<input type="range">` in `'tbar'` with a direct vertical `clientY` `role="slider"` track (pointer, touch fallback, keyboard) with live handlebar tracking and detent snapping, and add `resolveGearForSpeedPct` so short `-20%` brake taps automatically downshift forward gears (`5 → 4 → 3 → 2 → 1 → Stop`); update unit and integration tests.

## 3. Fullscreen-Exit Auto-Stop & Quality Gates

- [x] 3.1 Listen to `document` `'fullscreenchange'` in `src/bench/MotionLab.tsx` so manually exiting fullscreen after entering automatically invokes `handleStopMotion()` (ignoring stray events when fullscreen was unsupported/rejected); update `src/bench/MotionLab.test.tsx` and `src/__integration__/motion-lab.test.tsx`.

## 4. Quality Gates & Phone Preview Verification

- [x] 4.1 Verify `npx openspec validate --all --strict && npm run lint && npm test && npm run build` exits `0` with `>= 80%` coverage and clean Vite PWA build.
- [ ] 4.2 Compare Option A vs Option B Brake Pedal and Gearbox live on a real phone via the HTTPS PR preview alongside the Option B stage, 4-wheel treads, and rotating floor; record winning selections before archiving.

## Workflow follow-up

- Archive `motion-control-debug-ui` after review and phone preview selection pass.
- Reuse the chosen `GearBox`, `BrakePedal`, `VehicleStage`, and `src/core/motion-gesture.ts` in `mobile-cockpit-ui` (or a follow-up cockpit integration change).
