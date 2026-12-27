# Proposal

## Why

`Ctrl++` already has working modules for BLE hub connections, chemistry-curved battery estimates, calibration, progressive braking, heading hold, kinematic drive stall detection, autonomous U-turns, and reusable touch controls (`BrakePedal`, `GearBox`). However, the root route still opens the `Hardware Bench` debug workspace, and operators have no dedicated mobile driving cockpit or stall-direction-aware recovery actions (Issues #69 and #67). This change delivers the production 3-step vehicle control wizard at the root route with a read-only 3-pod automotive instrument cluster and predicted next-move recovery maneuvers, while moving `Hardware Bench` and `Motion Lab` behind isolated navigation routes.

## What Changes

- Removed the outdated un-applied `mobile-cockpit-ui` change directory (already deleted prior to this proposal); this combined change replaces it for both #69 and #67.
- **Root Routing & Navigation (**BREAKING** for root route):**
  - Change the root entry point (`src/main.tsx`) from `BenchApp` to a new hash-routed `App` shell (`#/`, `#/bench`, `#/motion`). Export diagnostic traces as minified single-line JSON. Temporarily enable logging on `#/` alongside `#/bench` with `Copy Logs` buttons on Step 3 standby, E-STOP overlay, and fault overlay during physical bench debugging (to be reverted before archiving).
  - Add a top-right sandwich navigation menu visible on Wizard Steps 1–2, Step 3 pre-session standby, `#/bench`, and `#/motion`, and strictly hidden once the Step 3 driving session starts.
  - Disconnect any active BLE hub connection on every workspace route change; returning to `#/` always restarts at Step 1.
  - Remove `BenchApp`'s internal `Hardware Bench | Motion Lab` workspace switcher since navigation now lives in the top-level menu.
- **Stall Direction & Closed-Loop Recovery Maneuvers (#67):**
  - Track blocked travel direction (`'forward' | 'reverse' | null`) in `VehicleDriver` and expose `session.drive.getBlockedDirection()`, clearing it on the next drive command, brake command, autonomous maneuver start, emergency stop, or disconnect.
  - Add closed-loop recovery maneuvers (`reverse_left_90`, `reverse_right_90`, `reverse_uturn_180` with `0.25 m` straight reverse clearance first, plus `forward_left_90` and `forward_right_90`) alongside the existing `runUTurn`, exposed through `VehicleSession.drive` (`runRecoveryManeuver`, `canRunRecoveryManeuver`).
- **Landscape Tilt-to-Steer Axis & Coalescing Fix:**
  - Extend `extractRollFromOrientation(betaDeg, gammaDeg, screenAngleDeg = 0)` in `src/core/motion-gesture.ts` to compute sideways steering-wheel roll relative to the active portrait (`0°`/`180°`) or landscape (`90°`/`270°`/`-90°`) screen orientation while keeping `isInverted` screen-down detection unchanged.
  - Quantize continuous tilt steering to `2%` steps with strict single-in-flight latest-value coalescing and `window.orientation` fallback so rapid reversals and brake holds never back up behind stale queued turns.
- **Final 3-Step Vehicle Control Wizard (#69):**
  - **Step 1 (Connect & Setup):** Guide BLE hub connection; once connected, show hub name, curved battery `%` + voltage, temperature, saved battery type selector (`Alkaline`/`NiMH`), saved 10-color Hub LED selector, `Disconnect`, and `Next` (staying on Step 1 with an inline warning and disabled `Next` when effective battery is below `10%`).
  - **Step 2 (Calibration):** Responsive portrait/landscape view with `Back`, required session steering calibration populating a fixed-height summary slot, collapsible optional 1-meter distance calibration (`DistanceCalRuler`), and `Next` gated on steering calibration.
  - **Step 3 (Pre-Session Standby & Fullscreen Landscape Cockpit):**
    - Pre-session standby screen in responsive portrait/landscape layout showing readiness summary, visible top-right navigation menu, inactive tilt steering, and `Start`.
    - Active driving session locks into fullscreen landscape (`100%` viewport, zero scroll, no `VehicleStage`, no navigation menu) with fallback landscape-orientation enforcement when Fullscreen API is unavailable (e.g. iOS Safari / standalone PWA).
    - Pure read-only 3-pod sports car `InstrumentCluster` SVG inside a curved binnacle hood (etched warning telltale lamps, left `E`–`F` battery and `C`–`H` temperature wing pod, center `240°` radial speedometer dial with needle, `m/s` + `%` readout and gear window, right steering angle arc and rotating steering wheel).
    - Separated controls: left manual `E-STOP` + resized `BrakePedal` (hardened against mobile long-press `contextmenu`/stray `pointercancel` and superseding in-flight drive commands), right resized `GearBox`, and a fixed-height lower center-console `NextMoveConsole` strip holding compact icon `#67` actions (`fwd stall`: reverse + `L90°`/`180°`/`R90°`; `rev stall`: forward `L90°`/`R90°`; normal `READY`: `U-Turn L`/`R`). Completed console maneuvers auto-engage `1st` gear (`+20%` forward speed) in Step 3 while `trapped`/`max_legs`/aborted outcomes remain stopped in `READY` (Neutral). Continuous tilt steering pauses while an autonomous maneuver runs.
    - Exiting fullscreen (or portrait rotation on unsupported fullscreen devices) triggers Emergency Stop with a `Resume` overlay (no menu) offering **`Resume`** (re-enters fullscreen landscape) and **`Exit`** (exits fullscreen silently, disconnects BLE, and returns to Step 1). Unexpected disconnect or low-battery cutoff on Steps 2–3 overrides Emergency Stop with an error overlay and `Restart` (returning to Step 1).
- Sync `openspec/glossary.md` with the newly added recovery-maneuver and blocked-direction concepts during implementation.

## Capabilities

### New Capabilities

- `stall-recovery-maneuvers`: Closed-loop forward-stall reverse-and-turn escapes (`90°`/`180°`), reverse-stall forward `90°` pull-outs, instant manual/safety preemption, and session availability/logging.
- `vehicle-control-ui`: Root 3-step vehicle control wizard, isolated workspace hash routing with route-change disconnection, fullscreen landscape lock with safety overlays, read-only 3-pod automotive instrument cluster, landscape tilt/brake/gearbox controls, and center-console next-move switches with `1st`-gear auto-cruise.

### Modified Capabilities

- `drive-stall-detection`: Extend blocked condition reporting to expose stalled travel direction (`forward` or `reverse`) and clear both blocked state and direction on autonomous maneuver start as well as existing clearing triggers.
- `bench-test-ui`: Remove the internal `Hardware Bench | Motion Lab` workspace switcher requirement, replacing it with top-level workspace navigation that disconnects Bluetooth on every workspace switch.

## Impact

- **Core & Driver:** `src/core/constants.ts`, `src/core/contracts.ts`, `src/core/motion-gesture.ts`, `src/driver/maneuvers.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`.
- **UI & Shell:** `src/main.tsx`, `src/App.tsx`, `src/components/NavigationMenu.tsx`, `src/components/ConnectStep.tsx`, `src/components/CalibrateStep.tsx`, `src/components/DriveStep.tsx`, `src/components/InstrumentCluster.tsx`, `src/components/NextMoveConsole.tsx`, `src/components/BrakePedal.tsx`, `src/components/GearBox.tsx`, `src/hooks/use-cockpit-fullscreen.ts`, `src/hooks/use-cockpit-tilt.ts`, `src/bench/BenchApp.tsx`.
- **Tests:** Co-located `src/**/*.test.{ts,tsx}` unit tests and `src/__integration__/` end-to-end suites covering recovery maneuvers, route-change disconnection, fullscreen/orientation guards, stall direction flows, and `1st`-gear auto-cruise.
- **Safety & Compatibility:** Zero persistent hub property writes (`0x01` Set / `0x04` Reset), zero firmware changes, and `BenchApp` U-turns continue finishing stopped in `READY`.
