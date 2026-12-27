# Design

## Context

See `proposal.md` for motivation and Issue #71 requirements. Today, `Ctrl++` renders a floating top-right `NavigationMenu` without a left brand header, duplicates 3-column step boxes inside `ConnectStep`, `CalibrateStep`, and `DriveStep`, uses hardcoded `sky-*` Tailwind accents rather than Hub LED theming, computes steering with quadratic ease-out (`1 - (1 - t)^2`) over `±5°`/`±6°` deadzones, keeps a screen-down `isInverted` flip clamp and `FLIP` telltale/badge, shows only measured wheel speed on `InstrumentCluster`, sizes `GearBox` with a fixed-aspect-ratio `<svg viewBox="0 0 156 206">` that leaves vertical dead space in tall columns, tracks only local button clicks for `activeGear` (missing autonomous maneuver speeds), and swaps between 2–3 text-arrow buttons in `NextMoveConsole`.

## Goals / Non-Goals

**Goals:**
- Deliver all 10 Issue #71 UI, steering, dashboard, icon, and theming updates cleanly within existing ESLint layer boundaries (`src/core/*` isolated from driver/session/UI; UI reads only `VehicleSession` and `src/core/*`).
- Keep zero external network/CDN icon dependencies (100% inline SVG for offline PWA reliability).
- Keep fixed-height `NextMoveConsole` (`h-14`) with zero layout shift across all states.
- Preserve `E-STOP` safety availability at all times while connected.

**Non-Goals:**
- Changing BLE wire protocol, calibration algorithms, stall detection thresholds, or autonomous maneuver pathing.
- Adding persistent hub property writes (`0x01` Set / `0x04` Reset) or firmware changes.

## Decisions

### 1. App-Wide Hub LED Theme via CSS Custom Properties (`src/core/led-theme.ts`)
- Define `LED_THEMES` (`as const satisfies Record<HubLedColor, LedThemeTokens>`) for all 10 `HUB_LED_COLORS` with tokens:
  - `accent`, `accentHover`, `accentSoft`, `accentBorder`, `accentText`, `accentGlow`, `onAccent`, `surfaceGlow`.
- Export `getLedThemeCssVars(color: HubLedColor): Record<string, string>` emitting `--theme-accent`, `--theme-accent-hover`, `--theme-accent-soft`, `--theme-accent-border`, `--theme-accent-text`, `--theme-accent-glow`, `--theme-on-accent`, `--theme-surface-glow`.
- Contrast guarantee: bright LED colors (`pink`, `light-blue`, `cyan`, `green`, `yellow`, `orange`, `white`) pair with dark text `#020617`; deeper LED colors (`purple`, `blue`, `red`) pair with light text `#f8fafc`.
- `App.tsx` tracks `themeLed` (default `'cyan'`, updated immediately whenever `session.hub.getProfile()?.ledColor` is present), applies `data-led-theme={themeLed}` and inline CSS custom properties on both the root shell `div` and `document.documentElement`, and renders a subtle radial ambient header glow using `var(--theme-surface-glow)`.
- Alternative considered: dynamic Tailwind class swapping — rejected because Tailwind v4 purges runtime-constructed utility strings and CSS vars apply instantaneously across inline SVGs and borders.

### 2. Header Bar with `Ctrl++` Brand & Option A Inline Stepper (`src/App.tsx`)
- When `!hideMenuForCockpit`, render a single fixed top bar (`data-testid="app-top-header"`):
  - Left: `Ctrl++` brand mark (`data-testid="app-header-brand"`) colored with `var(--theme-accent)`.
  - Center (only when `route === 'control'`): Option A inline progress-dot stepper (`data-testid="wizard-stepper"`, `data-step={wizardStep}`) showing three connected dots with the active step title (`Connect`, `Calibrate`, or `Drive`).
  - Right: `NavigationMenu`.
- Remove the 3-column `1 Connect` / `2 Calibrate` / `3 Drive` boxes from `ConnectStep.tsx`, `CalibrateStep.tsx`, and `DriveStep.tsx` standby. Add `pt-16` top padding on `#/`, `#/bench`, and `#/motion` root containers.

### 3. Quadratic Ease-In Steering & Full `flip` Removal (`src/core/constants.ts`, `src/core/motion-gesture.ts`, `src/hooks/use-cockpit-tilt.ts`)
- Update constants:
  - `TILT_DEADZONE_DEG = 7`, `TILT_MAX_DEG = 32`
  - `MOTION_STEER_DEADZONE_DEG = 7`, `MOTION_STEER_MAX_DEG = 32`
- In `computeEasedSteering`, switch from ease-out (`1 - (1 - t)^2`, slope `2` at deadzone edge) to quadratic ease-in (`t * t`, slope `0` at deadzone edge):
  - `±7°` → `0%`, `±19.5°` (midpoint) → `±25%`, `±32°`+ → `±100%`.
- Remove `INVERTED_Z_THRESHOLD` and `isInverted` completely from `RollSample`, `MotionDriveState`, `INITIAL_MOTION_DRIVE_STATE`, `extractRollFromOrientation`, `stepMotionDrive`, `useCockpitTilt`, `InstrumentCluster` (`telltale-flip`, `'0° FLIP'`), `VehicleStage` (`vehicle-inverted-badge`), and `MotionLab`.
- Evenly re-space the 5 remaining telltale lamps in `InstrumentCluster` (`HUB`, `HOLD`, `(!)`, `⚠ STL/FWD/REV`, `↻ AUTO`) at `x = 76, 157, 238, 319, 400`.

### 4. Live Target Speed Exposure (`src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`)
- Add `VehicleDriver.getTargetSpeedMps()` returning `Math.abs(this.commandedSpeedMps) < SPEED_ZERO_DEADBAND_MPS ? 0 : this.commandedSpeedMps`.
- Ensure `this.notify()` fires immediately whenever `this.commandedSpeedMps` changes in:
  - `executeClosedLoopManeuver` (`sendDriveSpeed` and `sendBrakeHold`),
  - `setSpeed` (before awaiting BLE write when `prevCommanded !== this.commandedSpeedMps`),
  - `brake` (`sendDriveSpeed` when `prevCommanded !== this.commandedSpeedMps`).
- Expose `session.drive.getTargetSpeedMps()` delegating to `this.driver.getTargetSpeedMps()`.

### 5. Speedometer Blue Target Highlight + Red Measured Hand (`src/components/InstrumentCluster.tsx`)
- Accept optional `targetSpeedMps?: number` (default `0`).
- On the `240°` arc (`150°`..`390°`):
  - `targetRatio = clamp(Math.abs(targetSpeedMps) / safeMax, 0, 1)`, `targetDeg = 150 + targetRatio * 240`.
  - Render a blue-ish highlight arc (`data-testid="cluster-target-highlight"`, stroke `#38bdf8`/`#0ea5e9` with soft glow) from `150°` to `targetDeg` when `targetRatio > 0.005`, plus a crisp blue rim marker (`data-testid="cluster-target-marker"`, `transform="translate(270 142) rotate(${targetDeg.toFixed(1)})"`).
  - Render the current measured speed needle (`data-testid="cluster-speed-needle"`, vivid red `#ef4444` needle and cap) at `needleDeg = 150 + speedRatio * 240`. When measured speed matches target speed, both angles are identical (`needleDeg === targetDeg`).

### 6. Vertically Responsive `GearBox` & Maneuver Lockout (`src/components/GearBox.tsx`, `src/components/DriveStep.tsx`)
- Replace the full-container aspect-ratio-locked `<svg viewBox="0 0 156 206">` in `GearBox.tsx` with a CSS-percentage-positioned vertical track (`relative mx-auto w-full max-w-40 flex-1 min-h-0` in compact mode, `min-h-48` in default mode):
  - CSS gradient vertical slot bezel & dark channel stretching from `top-[3%]` to `bottom-[3%]`.
  - All 7 slots positioned at `yPct = (slot.y / 206) * 100` (`10.68%`..`89.32%`) and 6 sub-ticks at `(ty / 206) * 100%`.
  - Sculpted T-bar handle (`data-testid="tbar-handle"`) positioned via `style={{ top: `${handlePct.toFixed(2)}%`, transition: ... }}` (`-translate-y-1/2`) using a fixed-aspect inline grip SVG (`viewBox="0 0 96 32"`), keeping crisp unstretched proportions at any height.
  - `tbar-track` (`role="slider"`) and `gear-btn-${slot.id}` buttons remain aligned with every detent at all heights.
- In `DriveStep.tsx`:
  - Derive `targetGear = resolveGearForSpeedPct(targetSpeedPct)` where `targetSpeedPct = maxSpeedMps > 0 ? Math.round((targetSpeedMps / maxSpeedMps) * 100) : 0`.
  - Compute `displayedGear = isManeuverActive || targetGear !== null ? targetGear : activeGear`, clearing `activeGear` on maneuver start, stall, E-STOP, disconnect, or returning stopped to `READY`.
  - Lock out both `GearBox` and `BrakePedal` during active maneuvers via `const controlDisabled = !caps.canDrive || isManeuverActive;`, keeping `GearBox` visibly tracking `displayedGear` and keeping `cockpit-estop-btn` enabled.

### 7. Center-Aligned 7-Action Road-Sign `NextMoveConsole` & Octagonal `E-STOP`
- Always render all 7 pre-programmed actions centered (`justify-center`) inside `h-14` in symmetric order:
  `U-Turn Left`, `Fwd Left 90°`, `Rev + Left 90°`, `Rev + 180°`, `Rev + Right 90°`, `Fwd Right 90°`, `U-Turn Right`.
- Custom inline SVG road-sign arrows clearly differentiate forward turns, reverse-backoff turns (short reverse arrow stem + turn arc), and `180°` U-turns.
- Enable only valid actions for the current state (`READY` stopped no stall → 2 U-turns; `forward` stall → 3 reverse escapes; `reverse` stall → 2 forward pull-outs; driving/braking/active maneuver → none).
- Disabled buttons render `data-prohibited="true"` with a crisp red prohibition circle-and-slash SVG overlay (`#ef4444`). Active maneuver keeps all 7 icons centered and highlights the active status subtly without layout shift.
- Replace the emoji inside `cockpit-estop-btn` with a custom octagonal road-sign `STOP` SVG (`data-testid="estop-icon"`).

## Risks / Trade-offs

- **Light LED colors (`white`, `yellow`, `light-blue`) losing button contrast** → Each LED theme explicitly sets a dark `onAccent` (`#020617`) for bright hues and light `onAccent` (`#f8fafc`) for deeper hues (`purple`, `blue`, `red`).
- **7 buttons fitting comfortably on narrow landscape viewports (~568–667 px wide)** → Each icon switch is compact (`min-w-[2.5rem]` / `w-10 h-10` with tight `gap-1.5`), totaling ~310 px centered inside the center column.
- **No-op `setSpeed` mocks in unit tests** → `displayedGear` falls back to optimistic `activeGear` when `!isManeuverActive && targetGear === null`, so existing interaction unit tests continue passing while real driving & autonomous maneuvers always track live `commandedSpeedMps`.
- **Removing `isInverted` breaks callers/tests expecting the old prop** → Cleanly update all callers (`DriveStep`, `MotionLab`) and tests in the same change.
