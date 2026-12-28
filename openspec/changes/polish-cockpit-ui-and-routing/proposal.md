# Proposal

## Why

Follow-up review of the Vehicle Control UI (Issue #73 and PR #74) surfaced visual alignment, theming, navigation, and cockpit ergonomics gaps: an off-center sandwich icon, hash-anchor URLs exposed in navigation items, a Hub LED theme that only recolors accents instead of background and surfaces, a physical-style gearbox with redundant percentage readouts and an off-center grip icon, an `E-STOP` button occupying space above the brake pedal, redundant voltage and speed text overlays on the dashboard, a small side-mounted traditional round steering wheel that hides raw phone tilt relative to steering thresholds, a narrow straight zone with sluggish ease-in steering past center, and a coarse battery bar color scale. Fixing these together makes the cockpit cohesive, effortless to steer, and easier to read at a glance.

## What Changes

- **Clean path routing & centered SVG navigation icon:** Replace the off-center text sandwich character with a vertically centered inline three-bar SVG icon, remove `#/`, `#/bench`, and `#/motion` labels from the navigation drawer, and migrate routing from hash anchors (`#`) to clean History API paths (`/`, `/bench`, `/motion` under the configured base path) backed by static subpath entry pages for GitHub Pages and PR previews.
- **Expanded 10-color Hub LED theme:** Extend the app-wide Hub LED theme beyond accents to cover page background, card and elevated surfaces, translucent header background, subtle borders, recessed flat control tracks, muted text, and mobile browser theme color (`theme-color` meta tag).
- **Flat `GearBox` with centered grip icon & no percentages:** Restyle the vertical T-bar gearbox in a flat visual style matching the rest of the app, vertically center a symmetric handlebar grip icon inside the handle, and remove percentage speed readouts from the gear slot labels.
- **Bottom-tray kill-switch `E-STOP` & full-height brake pedal:** Move manual `E-STOP` out of the left column into the bottom console tray with an emergency power kill-switch SVG icon (keeping it enabled while connected, including during autonomous maneuvers), giving the progressive brake pedal full height on the left.
- **Re-ordered 3-section dashboard with enlarged center racing yoke & tilt-zone HUD:**
  - Left pod: battery and temperature gauges only (remove pack voltage from the dashboard), with a color-coded 5-band battery bar (red when low, orange/amber/lime in between, green when full).
  - Center widget: semi-transparent enclosure displaying an enlarged non-round GT/Formula racing steering yoke whose rotation syncs with actual vehicle steering telemetry, paired with a live raw phone-tilt needle sweeping across colored zones (`-12°` to `+12°` center straight deadzone, left/right turn ramps, and left/right maximum-lock zones at `±32°`).
  - Right pod: `240°` radial speedometer with blue-ish target highlight, red current-speed hand aligned at target, and gear window (remove numeric speed and percentage overlays).
- **Wide straight zone & responsive ease-out steering:** Widen the flat center straight zone to `-12°`..`+12°` and switch tilt-to-steering past the deadzone from ease-in to responsive ease-out (`1 - (1 - t)^2` up to `32°` max tilt) across both Vehicle Control and Motion Lab so turning feels crisp and effortless.
- **Color-coded battery bar on Step 1 & cockpit:** Use the shared 5-band battery color ramp (red at low battery through orange, amber, and lime to green at full battery) on both Step 1's battery bar and the cockpit `E`–`F` battery arc.
- **Live normalized vehicle steering & target steering on `VehicleSession`:** Expose the vehicle's current normalized steering position (`-1` full left to `+1` full right) derived from calibrated steering motor telemetry and the latest commanded target steering position so the cockpit racing yoke stays synced during both manual driving and autonomous turns.
- **Auto-maneuver steering sync & tilt lockout:** During autonomous maneuvers the racing yoke follows each leg's commanded steering (left lock, center, right lock) like the gearbox follows target speed, and phone tilt sensing turns off with a dimmed `TILT OFF` indicator until the maneuver ends.

## Capabilities

### New Capabilities

_(none)_

### Modified Capabilities

- `vehicle-control-ui`: Clean workspace path routing with centered SVG menu icon and no route strings in menu items; extended Hub LED theme covering background, surfaces, header, borders, tracks, muted text, and browser theme color; flat gearbox with centered grip icon and no percentages; bottom-tray kill-switch `E-STOP` with full-height brake pedal; re-ordered dashboard with voltage/speed overlays removed and an enlarged center semi-transparent racing yoke + colored tilt-zone needle synced to vehicle steering; wide `-12°`..`+12°` straight zone with responsive ease-out steering; 5-band red-to-green color-coded battery bars on Step 1 and the cockpit gauge; and auto-maneuver commanded steering sync with phone tilt lockout (`TILT OFF`) until the maneuver ends.
- `motion-debug-ui`: Wide `-12°`..`+12°` straight deadzone with responsive ease-out tilt steering, plus flat visual style, vertically centered handlebar grip icon, and gear labels without percentages on the vertical T-bar shifter.
- `vehicle-session`: Expose live normalized vehicle steering position derived from calibrated steering motor telemetry and commanded target steering position alongside target speed, measured speed, battery, and voltage.

## Impact

- **Build & HTML:** `index.html`, `vite.config.ts` (emit `bench/index.html` and `motion/index.html` from `index.html` on bundle close).
- **Core, Driver & Session:** `src/core/constants.ts`, `src/core/motion-gesture.ts`, `src/core/battery-curves.ts`, `src/core/led-theme.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`.
- **Hooks & UI:** `src/hooks/use-cockpit-tilt.ts`, `src/App.tsx`, `src/components/NavigationMenu.tsx`, `src/components/ConnectStep.tsx`, `src/components/CalibrateStep.tsx`, `src/components/DriveStep.tsx`, `src/components/InstrumentCluster.tsx`, `src/components/GearBox.tsx`, `src/components/BrakePedal.tsx`, `src/components/NextMoveConsole.tsx`, `src/bench/BenchApp.tsx`.
- **Docs & Tests:** `openspec/glossary.md`, co-located unit tests (`src/**/*.test.{ts,tsx}`), and integration suites (`src/__integration__/final-vehicle-control-ui.test.tsx`, `src/__integration__/motion-lab.test.tsx`).
- **Safety & Compatibility:** Zero persistent hub property writes (`0x01` Set / `0x04` Reset), zero firmware changes, and `E-STOP` remains always enabled while connected.
