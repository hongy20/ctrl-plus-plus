# Proposal

## Why

Follow-up review of the Vehicle Control UI (Issue #73) surfaced visual alignment, theming, navigation, and cockpit ergonomics gaps: an off-center sandwich icon, hash-anchor URLs exposed in navigation items, a Hub LED theme that only recolors accents instead of background and surfaces, a physical-style gearbox with redundant percentage readouts and an off-center grip icon, an `E-STOP` button occupying space above the brake pedal, redundant voltage and speed text overlays on the dashboard, and a small side-mounted traditional round steering wheel that hides raw phone tilt relative to steering thresholds. Fixing these together makes the cockpit cohesive, easier to read at a glance while tilting, and cleaner to navigate.

## What Changes

- **Clean path routing & centered SVG navigation icon:** Replace the off-center text sandwich character with a vertically centered inline three-bar SVG icon, remove `#/`, `#/bench`, and `#/motion` labels from the navigation drawer, and migrate routing from hash anchors (`#`) to clean History API paths (`/`, `/bench`, `/motion` under the configured base path) backed by static subpath entry pages for GitHub Pages and PR previews.
- **Expanded 10-color Hub LED theme:** Extend the app-wide Hub LED theme beyond accents to cover page background, card and elevated surfaces, translucent header background, subtle borders, recessed flat control tracks, muted text, and mobile browser theme color (`theme-color` meta tag).
- **Flat `GearBox` with centered grip icon & no percentages:** Restyle the vertical T-bar gearbox in a flat visual style matching the rest of the app, vertically center a symmetric handlebar grip icon inside the handle, and remove percentage speed readouts from the gear slot labels.
- **Bottom-tray kill-switch `E-STOP` & full-height brake pedal:** Move manual `E-STOP` out of the left column into the bottom console tray with an emergency power kill-switch SVG icon (keeping it enabled while connected, including during autonomous maneuvers), giving the progressive brake pedal full height on the left.
- **Re-ordered 3-section dashboard with center racing yoke & tilt-zone HUD:**
  - Left pod: battery and temperature gauges only (remove pack voltage from the dashboard).
  - Center widget: semi-transparent enclosure displaying a non-round GT/Formula racing steering yoke whose rotation syncs with actual vehicle steering telemetry, paired with a live raw phone-tilt needle sweeping across colored zones (center straight deadzone, left/right turn ramps, and left/right maximum-lock zones).
  - Right pod: `240°` radial speedometer with blue-ish target highlight, red current-speed hand aligned at target, and gear window (remove numeric speed and percentage overlays).
- **Live normalized vehicle steering on `VehicleSession`:** Expose the vehicle's current normalized steering position (`-1` full left to `+1` full right) derived from calibrated steering motor telemetry so the cockpit racing yoke stays synced with real steering motion (including autonomous turns).

## Capabilities

### New Capabilities

_(none)_

### Modified Capabilities

- `vehicle-control-ui`: Clean workspace path routing with centered SVG menu icon and no route strings in menu items; extended Hub LED theme covering background, surfaces, header, borders, tracks, muted text, and browser theme color; flat gearbox with centered grip icon and no percentages; bottom-tray kill-switch `E-STOP` with full-height brake pedal; and re-ordered dashboard with voltage/speed overlays removed and a center semi-transparent racing yoke + colored tilt-zone needle synced to vehicle steering.
- `motion-debug-ui`: Flat visual style, vertically centered handlebar grip icon, and gear labels without percentages on the vertical T-bar shifter.
- `vehicle-session`: Expose live normalized vehicle steering position derived from calibrated steering motor telemetry alongside target speed, measured speed, battery, and voltage.

## Impact

- **Build & HTML:** `index.html`, `vite.config.ts` (emit `bench/index.html` and `motion/index.html` from `index.html` on bundle close).
- **Core, Driver & Session:** `src/core/led-theme.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`.
- **Hooks & UI:** `src/hooks/use-cockpit-tilt.ts`, `src/App.tsx`, `src/components/NavigationMenu.tsx`, `src/components/ConnectStep.tsx`, `src/components/CalibrateStep.tsx`, `src/components/DriveStep.tsx`, `src/components/InstrumentCluster.tsx`, `src/components/GearBox.tsx`, `src/components/BrakePedal.tsx`, `src/components/NextMoveConsole.tsx`, `src/bench/BenchApp.tsx`.
- **Docs & Tests:** `openspec/glossary.md`, co-located unit tests (`src/**/*.test.{ts,tsx}`), and integration suites (`src/__integration__/final-vehicle-control-ui.test.tsx`, `src/__integration__/motion-lab.test.tsx`).
- **Safety & Compatibility:** Zero persistent hub property writes (`0x01` Set / `0x04` Reset), zero firmware changes, and `E-STOP` remains always enabled while connected.
