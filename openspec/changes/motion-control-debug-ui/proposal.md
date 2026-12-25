# Proposal

## Why

On-phone testing of the first Motion Lab preview showed that portrait locking and tilt-to-turn steering work well, while using phone pitch for both acceleration and deceleration feels confusing. Replacing pitch throttle with a reusable speed-holding gear box and tap-vs-hold brake pedal, adding ease-out steering response, and rendering a bird's-eye virtual vehicle over a scrolling textured floor gives clearer feedback and produces components we can reuse directly in the final cockpit UI.

## What Changes

- Simplify `src/core/motion-gesture.ts` (with constants in `src/core/constants.ts`) to a horizon-referenced eased tilt-to-turn steering and simulated gear/brake engine:
  - Removes pitch acceleration/deceleration, stop-latch, `Set Flat Here` baseline capture, and live tuning sliders.
  - Maps sideways phone roll relative to level with a `±6°` center deadzone (`0%`) and quadratic ease-out scaling up to `±30°` (`100%`) so full steering lock is easier and faster to reach.
  - Adds gear speed targets (`1st`: `+35%`, `2nd`: `+65%`, `3rd`: `+100%`, `R`: `-50%`), cubic ease-out progressive braking (`20%` tap step or `>= 250 ms` hold full stop), and textured-floor scroll integration.
- Build three reusable, session-independent cockpit UI components under `src/components/`:
  - `GearBox.tsx`: speed-holding `3rd` / `2nd` / `1st` / `R` selector; re-tapping an attenuated active gear restores its full speed.
  - `BrakePedal.tsx`: tap-vs-hold progressive brake pedal (short tap `< 250 ms` steps speed down by `20%`, long hold `>= 250 ms` smoothly brakes to `0%` and clears active gear).
  - `VehicleStage.tsx`: bird's-eye virtual vehicle over a scrolling textured floor (downward for forward, upward for reverse, frozen with `✋` at `0%`), pivoting front wheels with dashed max-steering-angle guides, an explicit `0%` centered/homed indicator, and a speed/gear/steering dashboard.
- Simplify `src/bench/MotionLab.tsx` to host fullscreen portrait lock (`Start Motion` / `Stop Motion`), unexpected-rotation reset, `VehicleStage`, `GearBox`, and `BrakePedal` without `Set Flat Here`, `Zero Speed`, bullseye graph, or tuning sliders.
- Clean up obsolete `Flat baseline` and `Stop-latch` entries from `openspec/glossary.md`.
- Keep the existing `Hardware Bench | Motion Lab` switcher in `src/bench/BenchApp.tsx` and `"orientation": "portrait"` in `vite.config.ts`.

## Capabilities

### New Capabilities

- `motion-debug-ui`: Standalone Motion Lab sandbox with fullscreen portrait orientation lock, eased horizon-referenced tilt-to-turn steering, reusable speed-holding `GearBox` and tap-vs-hold `BrakePedal` controls, and a bird's-eye `VehicleStage` with scrolling textured floor, max-angle wheel guides, centered `0%` indicator, and dashboard.

### Modified Capabilities

- `bench-test-ui`: Add a top-level workspace switcher between the hardware bench workspace (default) and the motion sandbox workspace that preserves active hub connections while isolating Motion Lab from hub motor commands.

## Impact

- **Added Source Files:** `src/components/GearBox.tsx`, `src/components/BrakePedal.tsx`, `src/components/VehicleStage.tsx`.
- **Modified Source Files:** `src/core/constants.ts`, `src/core/motion-gesture.ts`, `src/bench/MotionLab.tsx`, `src/bench/BenchApp.tsx`, `vite.config.ts`.
- **Documentation & Tests:** `openspec/glossary.md`, co-located unit tests (`src/core/motion-gesture.test.ts`, `src/components/GearBox.test.tsx`, `src/components/BrakePedal.test.tsx`, `src/components/VehicleStage.test.tsx`, `src/bench/MotionLab.test.tsx`, `src/bench/BenchApp.test.tsx`), and integration tests in `src/__integration__/motion-lab.test.tsx`.
- **Safety & Compatibility:** Zero BLE/LWP protocol changes, zero motor commands sent from Motion Lab, and no changes to `src/lwp/*`, `src/driver/*`, or `src/session/*`. Existing `mobile-cockpit-ui` planning artifacts remain untouched.
