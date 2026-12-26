# Proposal

## Why

Follow-up phone review of Motion Lab confirmed that the bird's-eye Option B vehicle stage and 3-column dashboard hit the right feel, while requesting four concrete upgrades: animated tread marks on all four wheels that follow speed/direction and freeze when stopped, a textured floor that rotates realistically during turns, a swapped ergonomic layout (**Brake on the left**, **Gearbox on the right**), and realistic motorsport **Brake** and **Gearbox** designs where both **Option A** and **Option B** can be tried live side-by-side before picking winners for the final cockpit UI.

## What Changes

- Extend `src/core/motion-gesture.ts` (with constants in `src/core/constants.ts`) with 2D world-frame floor kinematics (`floorX`, `floorY`, `floorHeadingDeg`) that translate and rotate seamlessly during turns while moving (freezing when stopped), plus repeating 4-wheel tire tread offset (`wheelTreadOffsetPx`), style union types (`BrakePedalVariant`, `GearBoxVariant`), and automatic forward-gear downshifting (`5 → 4 → 3 → 2 → 1 → Stop`) on short `-20%` brake taps (keeping `R` active while reversing above `0%`).
- Upgrade `src/components/VehicleStage.tsx` to Option B's tubular off-road buggy aesthetic:
  - Animated tire tread cleats on **all four wheels** (front and rear), scrolling with driving speed/direction and freezing at `0%`.
  - Rotating and translating textured floor during turns when moving, paired with a curved steering trajectory ribbon (and emerald straight guide at `0%`), dashed max-steering-angle wheel guides, `✋ STOP` badge, and Option B's 3-column dashboard (`GEAR` + active dot, `SPEED` + bidirectional center bar, `STEERING` + chevron bar).
- Upgrade `src/components/BrakePedal.tsx` to support both selectable styles (`variant: 'metal' | 'rubber'`):
  - **Option A (`metal`):** Brushed-aluminum drilled foot pedal plate on a recessed vertical track beside a 5-segment crimson hydraulic pressure bar (`-20%` step notches and `HOLD STOP` lock zone).
  - **Option B (`rubber`):** Sculpted wide matte-rubber foot pad with diagonal grip ribs and compressing top coil spring framed by a 5-segment glowing rose-red force arc and `FULL STOP` lock badge.
- Upgrade `src/components/GearBox.tsx` to support both selectable styles (`variant: 'tbar' | 'hgate'`) with tap and pointer-drag support plus `N` (Neutral → smooth stop) across five forward gears (`1`–`5`: `+20%`, `+40%`, `+60%`, `+80%`, `+100%`) and `R` (`-50%`):
  - **Option A (`tbar`):** Full SVG machined sequential slot shifter with brushed-steel pill bezel, deep dark slot channel, sculpted 3D T-bar grip with metallic silver end-caps, vertical stem, glowing LED strip, detent ticks/sub-ticks, and highlighted active gear box (`5`, `4`, `3`, `2`, `1`, `N`, `R`), driven by a direct vertical pointer/touch `role="slider"` track over the left slot column with live handlebar finger-tracking and 7-step detent snapping, keeping tap buttons confined to the right-side label column so dragging never hits an overlay button.
  - **Option B (`hgate`):** Machined 3-column manual H-pattern shifter gate with clean circular end-pockets, gear labels engraved outside the H tracks (`1`/`3`/`5` above top pockets, `2`/`4`/`R` below bottom pockets, `N` outside the Neutral crossbar), and a metallic spherical shift knob that animates smoothly along the orthogonal H channels via the Neutral crossbar.
- Update `src/bench/MotionLab.tsx` to swap control placement (**Brake on the left**, **Gearbox on the right**), automatically invoke `Stop Motion` when the user exits fullscreen manually, and expose compact inline `A | B` style toggles on both panels so the user can compare both brake pedals and both shifters live on a phone.

## Capabilities

### New Capabilities

- `motion-debug-ui`: Standalone Motion Lab sandbox with fullscreen portrait orientation lock, eased horizon-referenced tilt-to-turn steering, swapped dual-style `BrakePedal` (left) and `GearBox` (right) controls with live `A | B` comparison toggles, and Option B's bird's-eye `VehicleStage` with 4-wheel animated treads, rotating textured floor, curved steering guide, and 3-column dashboard.

### Modified Capabilities

- `bench-test-ui`: Add a top-level workspace switcher between the hardware bench workspace (default) and the motion sandbox workspace that preserves active hub connections while isolating Motion Lab from hub motor commands.

## Impact

- **Modified Source Files:** `src/core/constants.ts`, `src/core/motion-gesture.ts`, `src/components/VehicleStage.tsx`, `src/components/BrakePedal.tsx`, `src/components/GearBox.tsx`, `src/bench/MotionLab.tsx`.
- **Tests:** Co-located unit tests (`src/core/motion-gesture.test.ts`, `src/components/VehicleStage.test.tsx`, `src/components/BrakePedal.test.tsx`, `src/components/GearBox.test.tsx`, `src/bench/MotionLab.test.tsx`) and integration test `src/__integration__/motion-lab.test.tsx`.
- **Safety & Compatibility:** Zero BLE/LWP protocol changes, zero motor commands sent from Motion Lab, and no changes to `src/lwp/*`, `src/driver/*`, or `src/session/*`. Existing `mobile-cockpit-ui` planning artifacts remain untouched.
