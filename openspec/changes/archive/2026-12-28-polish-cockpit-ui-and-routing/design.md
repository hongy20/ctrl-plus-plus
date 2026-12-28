# Design

## Context

See `proposal.md` for Issue #73 motivation and scope. Following `update-vehicle-control-ui`, several visual and ergonomic refinements remain: `NavigationMenu` uses Unicode `☰` and displays `#/` / `#/bench` / `#/motion`; `App.tsx` uses hash routing; `led-theme.ts` only emits accent variables while surfaces/backgrounds remain hardcoded `slate-950`/`slate-900`; `GearBox` renders 3D metallic gradients, an asymmetric SVG handle, and `+20%`..`-50%` percentage hints; `DriveStep` puts `E-STOP` above `BrakePedal`; `InstrumentCluster` shows pack voltage, numeric speed/percentage overlays, and a small side-mounted round wheel driven by phone tilt rather than actual vehicle steering telemetry.

## Goals / Non-Goals

**Goals:**
- Deliver all Issue #73 UI, theming, routing, and steering HUD tweaks cleanly within `eslint.config.js` layer boundaries.
- Keep zero external network/CDN icon dependencies (100% inline SVG).
- Keep fixed-height `NextMoveConsole` (`h-14`) and `E-STOP` always enabled while connected.
- Ensure clean URL reload support on GitHub Pages and `/pr-preview/pr-N/` without server-side rewrites.

**Non-Goals:**
- Changing BLE wire protocol, calibration algorithms, stall detection thresholds, or autonomous maneuver pathing.
- Persisting hub properties (`0x01` Set / `0x04` Reset) or modifying firmware.

## Decisions

### 1. Clean History API Routing & Subpath HTML Emitter (`src/App.tsx`, `vite.config.ts`)
- Replace hash routing (`#/`, `#/bench`, `#/motion`) with History API path helpers:
  - `resolveRoutePrefix(pathname, baseUrl)` detects whether `pathname` is mounted under `import.meta.env.BASE_URL` (e.g. `/ctrl-plus-plus` or `/ctrl-plus-plus/pr-preview/pr-N`) or root (`''` in jsdom tests).
  - `parsePathRoute(pathname, baseUrl)` maps `<prefix>/bench` → `'bench'`, `<prefix>/motion` → `'motion'`, otherwise `'control'`.
  - `buildRoutePath(targetRoute, pathname, baseUrl)` constructs `<prefix>/`, `<prefix>/bench`, or `<prefix>/motion`.
- Listen to `popstate` instead of `hashchange`, and call `window.history.pushState(null, '', targetPath)` inside `navigateTo`.
- Add inline Vite plugin `spaSubroutePages()` in `vite.config.ts` using `configResolved` + `closeBundle` to copy `<outDir>/index.html` into `<outDir>/bench/index.html` and `<outDir>/motion/index.html` so direct loads and reloads succeed on static GitHub Pages and PR previews.
- Note: Vite's `base` ensures asset URLs in the copied `index.html` remain absolute under `base` and resolve identically from `/bench` and `/motion`.

### 2. Centered SVG Sandwich Icon & Clean Navigation Drawer (`src/components/NavigationMenu.tsx`)
- Replace Unicode `☰` with a symmetric `<svg data-testid="nav-menu-icon" viewBox="0 0 24 24">` containing three horizontal lines at `y = 6, 12, 18` (`x1="4" x2="20"`), guaranteeing exact vertical centering across mobile and desktop fonts.
- Remove `hash` strings from `ROUTE_ITEMS` and display only workspace title and description.

### 3. Extended 15-Token Hub LED Theme (`src/core/led-theme.ts`, `index.html`, `src/App.tsx`)
- Extend `LedThemeTokens` with 7 surface/chrome tokens alongside the 8 existing accent tokens:
  - `bg`, `surface`, `surfaceElevated`, `headerBg`, `borderSubtle`, `track`, `textMuted`.
- Emit CSS variables `--theme-bg`, `--theme-surface`, `--theme-surface-elevated`, `--theme-header-bg`, `--theme-border-subtle`, `--theme-track`, `--theme-text-muted`.
- Add `<meta name="theme-color" content="#031017" />` in `index.html`.
- `App.tsx` applies all CSS variables on both `document.documentElement` and the root shell `div`, updates `document.body.style.backgroundColor`, and updates `meta[name="theme-color"]` to `LED_THEMES[activeThemeLed].bg`.

### 4. Live Normalized Vehicle Steering & Raw Phone Tilt (`src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`, `src/hooks/use-cockpit-tilt.ts`)
- Add `VehicleDriver.getCurrentSteerNorm()`:
  - Returns `0` when `this.sessionSteering === null`.
  - When calibrated steering motor telemetry exists (`this.getSteerTelemetry()`), returns `this.computeActualSteerNorm(steerTel.angleDeg, cal) ?? 0`.
  - Otherwise falls back to `this.computeActualSteerNorm(this.lastSteerTargetPos, cal) ?? 0` if a target was commanded, else `0`.
  - Notify subscribers in `setSteering` and maneuver `sendSteer` when `lastSteerTargetPos` changes so UI updates promptly even if encoder frames have not arrived yet.
- Expose `session.drive.getCurrentSteerNorm()`.
- Add `VehicleDriver.getTargetSteerNorm()` returning `this.computeActualSteerNorm(this.lastSteerTargetPos, cal) ?? 0` when `this.sessionSteering` and `this.lastSteerTargetPos` are non-null (otherwise `0`), exposed as `session.drive.getTargetSteerNorm()`.
- Extend `useCockpitTilt` return state with `tiltDeg: number` (raw signed roll rounded to `0.1°`, `-0` normalized to `0`), updating React state whenever `tiltDeg` changes (including inside the `±12°` deadzone) without sending duplicate `0` BLE commands.

### 5. Flat `GearBox` with Centered Handlebar Icon & No Percentages (`src/components/GearBox.tsx`)
- Remove `DRIVE_GEAR_META` import and percentage speed hints (`+20%`..`-50%`).
- Mark card `data-style="flat"` using flat `var(--theme-surface)` background, `var(--theme-border-subtle)` border, and a flat vertical track (`var(--theme-track)`) with zero 3D metallic `<linearGradient>` elements.
- Replace the asymmetric 3D SVG handle with a flat pill handle (`var(--theme-surface-elevated)`, `border` tinted to active slot) wrapping a symmetric `<svg data-testid="tbar-handle-icon" viewBox="0 0 36 16">` with three bars at `y = 4, 8, 12` centered mathematically on `y = 8`.
- Match `BrakePedal.tsx` resting background and border to `var(--theme-surface)` / `var(--theme-border-subtle)`.

### 6. Bottom-Tray Kill-Switch `E-STOP` & Full-Height `BrakePedal` (`src/components/NextMoveConsole.tsx`, `src/components/DriveStep.tsx`)
- Make `canEmergencyStop: boolean` and `onEmergencyStop: () => void` required props on `NextMoveConsole`.
- Render `data-testid="cockpit-estop-btn"` on the left of the fixed `h-14` console tray with a custom IEC emergency power-cutoff SVG (`data-testid="estop-icon"`), subtle vertical divider, and the 7 center-aligned road-sign maneuver buttons occupying the remaining width (`flex-1 flex items-center justify-center`).
- `cockpit-estop-btn` never receives `data-prohibited` and stays enabled whenever `canEmergencyStop` is true.
- Remove `StopSignIcon` and `cockpit-estop-btn` from the left column of `DriveStep.tsx` so `BrakePedal` fills the full column height matching `GearBox`.

### 7. Re-ordered Dashboard with Enlarged Semi-Transparent Racing Yoke & Colored Tilt Zones (`src/components/InstrumentCluster.tsx`)
- Remove `voltageMv` prop and `cluster-voltage` element; add `tiltDeg?: number` (default `0`) and `tiltDisabled?: boolean` (default `false`).
- In `DriveStep.tsx`, feed the yoke from `isManeuverActive ? session.drive.getTargetSteerNorm() : session.drive.getCurrentSteerNorm()`, pass `enabled: cockpitActive && !isManeuverActive` to `useCockpitTilt` (detaching the `deviceorientation` listener and resetting tilt state to `0` during maneuvers), and pass `tiltDisabled={isManeuverActive}` to `InstrumentCluster`.
- When `tiltDisabled` is true, `InstrumentCluster` wraps the 5 `tilt-zone-*` paths, tick group, and `cluster-tilt-needle` in `<g data-testid="cluster-tilt-indicator" data-disabled="true" opacity={0.28}>`, sets the needle to `rotate(0.0)` with muted `#64748b`, and renders `TILT OFF` in `cluster-tilt-deg` (and `phone tilt off` in `aria-label`). When false, `data-disabled="false"` at full opacity.
- Layout inside `viewBox="0 0 540 246"` keeping the 5 top telltales fixed:
  - **Left pod (`cx=82, cy=148, r=64, lArcR=50`):** `E`–`F` 5-band color-coded battery (`BATTERY_COLOR_BANDS` faint background bands + `cluster-battery-bar` filled in `getBatteryBarColor(battSafe)`) and `C`–`H` temperature (`cluster-temp`).
  - **Center widget (`x=158, y=44, width=224, height=188`, `scx=270, scy=149`):** semi-transparent enclosure (`data-testid="cluster-steering-backdrop"`) with:
    - Colored tilt-zone arc (`r=88`, `210°..330°` mapping `-40°..+40°` at `1.5°` per degree):
      - `tilt-zone-left-max` (`-40°..-32°`, rose)
      - `tilt-zone-left` (`-32°..-12°`, sky blue)
      - `tilt-zone-center` (`-12°..+12°`, emerald)
      - `tilt-zone-right` (`+12°..+32°`, sky blue)
      - `tilt-zone-right-max` (`+32°..+40°`, rose)
    - Raw phone-tilt needle (`data-testid="cluster-tilt-needle"`) rotating by `clamp(tiltDeg, -40, 40) * 1.5` degrees, plus bottom-corner readouts `cluster-tilt-deg` (`x=208, y=222`) and `cluster-steer` (`x=332, y=222`) clear of yoke rotation.
    - Enlarged non-round semi-transparent GT/Formula racing yoke (`data-testid="cluster-steering-wheel"`, `data-yoke-width="124"`, `124×74` SVG units) built from `<path>` butterfly/yoke geometry (no full `<circle r="30">` round rim), rotating by `clamp(steerPct, -100, 100) * 0.9` synced to live vehicle steering during manual driving and commanded target steering during autonomous maneuvers.
  - **Right pod (`cx=458, cy=148, r=64, rArcR=52`):** `240°` radial speedometer with `cluster-target-highlight`, `cluster-target-marker`, vivid red `cluster-speed-needle`, and `cluster-gear` window — omitting `cluster-speed-mps` and `cluster-speed-pct`.

### 8. Wide Straight Zone (`±12°`), Ease-Out Steering & 5-Band Battery Bar Colors
- Update `TILT_DEADZONE_DEG = 12` and `MOTION_STEER_DEADZONE_DEG = 12` in `src/core/constants.ts` (keeping `32°` max lock).
- Switch `computeEasedSteering()` in `src/core/motion-gesture.ts` from quadratic ease-in (`t * t`) to quadratic ease-out (`1 - (1 - t)^2`) so midpoint tilt (`22°`) outputs `75%` steering and turning past `±12°` feels responsive.
- Export `BATTERY_COLOR_BANDS` and `getBatteryBarColor(pct)` from `src/core/battery-curves.ts`:
  - `< 15%`: `#ef4444` (red)
  - `15–34%`: `#f97316` (orange)
  - `35–54%`: `#eab308` (amber)
  - `55–79%`: `#84cc16` (lime)
  - `80–100%`: `#22c55e` (green)
- Share `getBatteryBarColor()` across Step 1 (`ConnectStep.tsx`, `data-testid="step1-battery-bar"`) and Step 3 cockpit (`InstrumentCluster.tsx`, `data-testid="cluster-battery-bar"`).

## Risks / Trade-offs

- **Copied `bench/index.html` & `motion/index.html` with PWA service worker:** Workbox `navigateFallbackDenylist` is unaffected for direct subpath files; verify `dist/bench/index.html` and `dist/motion/index.html` exist after `npm run build`.
- **8 buttons in `h-14` tray on narrow landscape viewports (~568 px):** Compact `STOP` text hidden below `sm` breakpoint (`hidden sm:inline`), leaving icon-only `E-STOP` + divider + 7 tight `w-9`/`w-10` maneuver switches fitting cleanly inside the center column.
- **Steering encoder lag on mock adapters & maneuvers:** Returning calibrated `steerTel.angleDeg` whenever `steerTel !== null` is physically faithful on real `42124` hardware during manual driving. During autonomous maneuvers, `UTurnController` commands steering while brake-held/parked and only polls the drive port (`0x00`), so `0x01` encoder feedback lags or stays short under tire scrub; reading `getTargetSteerNorm()` while `isManeuverActive()` is true keeps the racing yoke authoritative just like `GearBox` tracks `getTargetSpeedMps()`.
- **Enlarged yoke clearance during `±90°` rotation:** Expanding the center frame to `224×188` and positioning `TILT` / `STEER` at bottom corners (`y=222`) prevents the rotating `124×74` yoke from clipping side pods or bottom text.
