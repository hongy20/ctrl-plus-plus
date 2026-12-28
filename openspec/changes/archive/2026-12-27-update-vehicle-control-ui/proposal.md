# Proposal

## Why

Field testing of the Step 1–3 Vehicle Control UI surfaced 10 usability and visual polish issues (Issue #71): missing branding next to the navigation menu, bulky step boxes, no app-wide Hub LED theming, overly twitchy tilt steering near straight-ahead, an unclear speedometer that hides target vs. measured speed, a non-responsive gearbox that fails to track autonomous maneuvers, hard-to-read recovery icons, a generic E-STOP emoji, and an unwanted screen-down flip lock. Addressing these together makes driving straight easier, clarifies live vehicle behavior, and gives the cockpit a cohesive automotive feel.

## What Changes

- **Top-left `Ctrl++` header & inline stepper:** Show a `Ctrl++` brand header on the top-left whenever the top-right sandwich navigation menu is visible, and replace the 3-column `1 Connect` / `2 Calibrate` / `3 Drive` boxes with a compact inline progress-dot stepper (`●──●──○ · Step`) inside the header bar on Vehicle Control Steps 1–2 and Step 3 standby. Hide the entire top bar during active Step 3 driving and Emergency Stop overlays.
- **App-wide 10-color Hub LED theming:** Selecting any of the 10 named Hub LED colors (or connecting a hub with a saved LED color) switches the entire application theme (accents, glows, active states, primary buttons, and brand accents) to match that color, defaulting to cyan before selection.
- **Gentle ease-in tilt steering:** Replace the ease-out steering curve with a quadratic ease-in curve (`t^2`) paired with a wider `±7°` flat deadzone (`32°` max tilt) across both the cockpit and Motion Lab so holding near level produces minimal steering and straight driving feels effortless.
- **Remove screen-down `flip` entirely (**BREAKING**):** Remove screen-down inversion detection, the `0%` steering clamp, the `FLIP` telltale lamp, the `0° FLIP` cluster readout, and the `Screen Down — 0%` Motion Lab badge.
- **Target vs. measured speedometer:** Show the vehicle's current target speed as a blue-ish highlight arc and rim marker on the center speedometer, and show the current measured wheel speed with a red hand (needle) that aligns with the blue-ish highlight once wheel speed reaches the target.
- **Live target-speed gearbox & maneuver lockout:** Expose live target speed from the session so the vertical T-bar gearbox continuously tracks target speed—including forward, reverse, and stopped legs of autonomous U-turns and stall recoveries. Make the gearbox vertically responsive across available column height with aligned drag and tap targets. During active autonomous maneuvers, disable both the gearbox and brake pedal (while keeping the gearbox visually updated and `E-STOP` enabled).
- **Center-aligned 7-action road-sign console:** Always render all 7 pre-programmed maneuver icons center-aligned inside the fixed-height console strip (`U-Turn Left`, `Fwd Left 90°`, `Rev + Left 90°`, `Rev + 180°`, `Rev + Right 90°`, `Fwd Right 90°`, `U-Turn Right`) using bold road-sign turn-arrow SVGs. Enable only the actions valid for the current state (for example, hiding U-turns from active enablement during a forward stall) and render disabled actions with a red prohibition circle-and-slash overlay.
- **Octagonal `STOP` icon on `E-STOP`:** Replace the emoji on the manual `E-STOP` button with a custom octagonal road-sign `STOP` SVG.

## Capabilities

### New Capabilities

_(none)_

### Modified Capabilities

- `vehicle-control-ui`: Add top-left `Ctrl++` header and inline progress-dot stepper, app-wide 10-color Hub LED theme, blue target-speed highlight + red current-speed hand on the speedometer, removal of screen-down flip telltale/readout/lock, ease-in tilt steering with wider flat zone, vertically responsive gearbox tracking live target speed with both gearbox and brake disabled during autonomous maneuvers, octagonal `STOP` icon on `E-STOP`, and center-aligned 7-action console showing all maneuvers with prohibition overlays on disabled icons.
- `motion-debug-ui`: Replace ease-out tilt response with gentle ease-in response and wider flat deadzone, remove screen-down flip `0%` lock and badge, and make the vertical T-bar gearbox vertically responsive with aligned drag and tap targets.
- `vehicle-session`: Expose live target speed alongside measured wheel speed and maximum speed, notifying subscribers whenever target speed changes during manual driving, progressive braking, and autonomous maneuvers.

## Impact

- **Core & Session:** `src/core/constants.ts`, `src/core/led-theme.ts` (new), `src/core/motion-gesture.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`.
- **UI & Hooks:** `src/App.tsx`, `src/components/NavigationMenu.tsx`, `src/components/ConnectStep.tsx`, `src/components/CalibrateStep.tsx`, `src/components/DriveStep.tsx`, `src/components/InstrumentCluster.tsx`, `src/components/GearBox.tsx`, `src/components/NextMoveConsole.tsx`, `src/components/VehicleStage.tsx`, `src/hooks/use-cockpit-tilt.ts`, `src/bench/BenchApp.tsx`, `src/bench/MotionLab.tsx`.
- **Tests:** Co-located unit tests (`src/**/*.test.{ts,tsx}`) and integration suites (`src/__integration__/final-vehicle-control-ui.test.tsx`, `src/__integration__/motion-lab.test.tsx`).
- **Safety & Compatibility:** Zero persistent hub property writes (`0x01` Set / `0x04` Reset), zero firmware changes, and `E-STOP` remains always enabled while connected (including during autonomous maneuvers).
