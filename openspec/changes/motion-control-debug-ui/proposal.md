# Proposal

## Why

Before wiring phone motion-sensor control into `VehicleSession` and physical vehicle motors, we need an isolated, phone-testable debug workspace ("Motion Lab") to verify that portrait orientation locking prevents OS auto-rotation during combined pitch and roll gestures. It also lets us test and tune the remote-controller gesture feel—steering deadzone, rate-based pitch acceleration/braking, flat cruise hold, and zero-crossing stop-latch—on a real phone before integrating it into the cockpit UI.

## What Changes

- Add a pure, deterministic 3D gravity-projected tilt/pitch gesture and simulated vehicle controller (`src/core/motion-gesture.ts`) with default constants in `src/core/constants.ts`:
  - Supports arbitrary resting baseline capture (`Set Flat Here`) without Euler gimbal lock.
  - Maps sideways roll tilt to steering (`-100%` to `+100%`) with an independent flat center deadzone and linear scaling to max steering angle.
  - Maps downward/upward pointing pitch to rate-based forward/reverse acceleration and opposing-direction braking, holding speed in the pitch flat band (cruise hold) and latching at `0%` on zero crossing until pitch returns to flat.
- Build a standalone **Motion Lab** debug view (`src/bench/MotionLab.tsx`) that runs strictly against simulated local state (sending zero Bluetooth or motor commands):
  - `Start Motion` (requesting motion sensor permission when needed, entering fullscreen, locking portrait orientation when supported, and capturing the initial flat baseline) plus `Stop Motion`, live orientation-lock and sensor status badges, and an unexpected-rotation safety reset if an unlocked browser rotates mid-session.
  - A 2D bullseye pad with a center flat circle, horizontal pitch-flat and vertical steering-straight crosshair deadzone bands, outer maximum-tilt border, and live `(roll, pitch)` dot.
  - Active-action indicators for pitch intention (`Flat (Idle)`, `Flat (Cruising)`, `Accelerating Forward`, `Braking to Stop`, `Accelerating Reverse`, `Stop-Latched — Return Flat` with distinct highlighting, and `Paused (Screen Down)`), steering direction and percentage, bidirectional simulated speed gauge (`-100%..+100%`), angle readouts in degrees, `Set Flat Here`, and `Zero Speed`.
  - Live on-device tuning sliders (pitch/steering deadzones, maximum angles, acceleration/braking ramp rates, and `Reset Defaults`).
- Add a top-level `Bench` | `Motion Lab` workspace switcher in `src/bench/BenchApp.tsx` (opening on `Bench` by default while preserving any active `VehicleSession` Bluetooth connection across switches without sending motor commands from Motion Lab).
- Add `"orientation": "portrait"` to the production PWA manifest in `vite.config.ts` so installed standalone Android PWAs lock portrait without requiring the Fullscreen API.

## Capabilities

### New Capabilities

- `motion-debug-ui`: Standalone Motion Lab sandbox for fullscreen portrait-locked motion sensor capture, 2D bullseye and crosshair deadzone visualization, combined roll steering and stop-latched pitch rate simulation, and live gesture parameter tuning.

### Modified Capabilities

- `bench-test-ui`: Add a top-level workspace switcher between the hardware bench workspace (default) and the motion sandbox workspace that preserves active hub connections while isolating Motion Lab from hub motor commands.

## Impact

- **Added Source Files:** `src/core/motion-gesture.ts`, `src/bench/MotionLab.tsx`.
- **Modified Source Files:** `src/core/constants.ts`, `src/bench/BenchApp.tsx`, `vite.config.ts`.
- **Documentation & Tests:** `openspec/glossary.md` (if recurring motion gesture terms are added), co-located unit tests (`src/core/motion-gesture.test.ts`, `src/bench/MotionLab.test.tsx`, `src/bench/BenchApp.test.tsx`), and integration tests under `src/__integration__/motion-lab.test.tsx`.
- **Safety & Compatibility:** Zero BLE/LWP protocol changes, zero motor commands sent from Motion Lab, and no changes to `src/lwp/*`, `src/driver/*`, or `src/session/*`. Existing `mobile-cockpit-ui` planning artifacts remain untouched.
