# Proposal

## Why

Phone testing on the Motion Lab HTTPS preview finalized the winning cockpit controls: the bird's-eye tubular buggy `VehicleStage` with 4-wheel animated treads and a rotating textured floor, the **Ribbed Rubber** spring `BrakePedal` (on the left), and the **Sequential T-Bar** vertical slider `GearBox` (on the right) with automatic forward-gear downshifting on short brake taps. Removing the rejected H-gate shifter, metal brake pedal, and top `Start Motion` / lock / sensor status bar simplifies the sandbox and prepares clean reusable components for the real cockpit UI.

## What Changes

- Simplify `src/core/motion-gesture.ts` (with constants in `src/core/constants.ts`) to retain only horizon-referenced sideways roll extraction, quadratic ease-out steering, the 5-forward + Reverse gear table (`1`–`5`: `+20%`..`+100%`, `R`: `-50%`), progressive brake step with forward auto-downshift (`5 → 4 → 3 → 2 → 1 → Stop`) and full-stop ramp, and 2D world-frame rotating floor + 4-wheel tread kinematics. Remove variant union types (`BrakePedalVariant`, `GearBoxVariant`), lock/sensor status unions, and `resetMotionDrive`.
- Keep `src/components/VehicleStage.tsx` with the bird's-eye tubular off-road buggy, animated tire tread cleats on all four wheels (scrolling with speed/direction and freezing at `0%`), 2D translating and rotating textured floor, curved steering trajectory ribbon (emerald straight guide at `0%`), dashed max-angle front-wheel guides, `✋ STOP` badge, and 3-column dashboard (`GEAR`, `SPEED`, `STEERING`).
- Simplify `src/components/BrakePedal.tsx` (placed on the left) to keep only the ribbed rubber foot pad with compressing coil spring, 5-segment radial force arc, and `FULL STOP` badge (`< 250 ms` tap `-20%` vs `>= 250 ms` hold stop). Remove the `metal` variant and `variant` prop.
- Simplify `src/components/GearBox.tsx` (placed on the right) to keep only the machined sequential vertical T-bar slot shifter (`5`, `4`, `3`, `2`, `1`, `N`, `R`) with direct vertical pointer/touch/keyboard handlebar slider track and right-side gear-label buttons. Remove the `hgate` variant, `computeHgateTrackPath`, and `variant` prop.
- Simplify `src/bench/MotionLab.tsx` (accessible via the `Hardware Bench | Motion Lab` header switcher in `src/bench/BenchApp.tsx`, defaulting to `Hardware Bench`) to listen to `deviceorientation` automatically while mounted (with silent one-shot iOS `requestPermission()` on first pointer interaction when needed), remove the `Start Motion` / `Stop Motion`, `Lock Inactive`, `Sensors Inactive`, error/rotation banners, fullscreen, orientation-lock, and `A | B` style toggle controls, and send zero motor commands to a connected hub.
- Revert the unused `orientation: 'portrait'` line in `vite.config.ts`.

## Capabilities

### New Capabilities

- `motion-debug-ui`: Standalone Motion Lab sandbox with automatic eased tilt-to-turn steering, ribbed rubber `BrakePedal` (left), sequential vertical T-bar `GearBox` (right) with forward auto-downshifting on brake taps, and bird's-eye `VehicleStage` with 4-wheel animated treads, rotating textured floor, curved steering guide, and 3-column dashboard.

### Modified Capabilities

- `bench-test-ui`: Add a top-level workspace switcher between the hardware bench workspace (default) and the motion sandbox workspace that preserves active hub connections while isolating Motion Lab from hub motor commands.

## Impact

- **Modified Source Files:** `src/core/constants.ts`, `src/core/motion-gesture.ts`, `src/components/VehicleStage.tsx`, `src/components/BrakePedal.tsx`, `src/components/GearBox.tsx`, `src/bench/MotionLab.tsx`, `src/bench/BenchApp.tsx`.
- **Tests:** Co-located unit tests (`src/core/motion-gesture.test.ts`, `src/components/VehicleStage.test.tsx`, `src/components/BrakePedal.test.tsx`, `src/components/GearBox.test.tsx`, `src/bench/MotionLab.test.tsx`, `src/bench/BenchApp.test.tsx`) and integration test `src/__integration__/motion-lab.test.tsx`.
- **Safety & Compatibility:** Zero BLE/LWP protocol changes, zero motor commands sent from Motion Lab, zero changes to `vite.config.ts` vs `main`, and no changes to `src/lwp/*`, `src/driver/*`, or `src/session/*`. Existing `mobile-cockpit-ui` planning artifacts remain untouched.
