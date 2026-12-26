# Design

## Context

See `proposal.md` (Why) for motivation. After reviewing the Option B vehicle stage mockup, we are keeping Option B's tubular off-road buggy, 3-column motorsport dashboard, 4-wheel animated tread marks, and a 2D rotating/scrolling floor during turns, while swapping the control layout (**Brake on the left**, **Gearbox on the right**) and implementing **both** Option A and Option B styles for Brake and Gearbox with live `A | B` toggles so the user can compare them directly on a phone.

ESLint rules in `eslint.config.js` prohibit DOM/UI imports in `src/core/*`, prohibit `lwp/`/`driver/` imports in UI modules, prohibit TypeScript `enum`, and prohibit explicit type annotations on `as const` declarations.

## Goals / Non-Goals

**Goals:**
- Animate tread marks across all four wheels (front and rear) in sync with simulated speed/direction, freezing at `0%`.
- Translate and rotate the textured asphalt floor in 2D world coordinates whenever the vehicle turns while moving, freezing completely at `0%` even if steering is turned.
- Provide two polished, prop-driven variants of both `BrakePedal` (`'metal' | 'rubber'`) and `GearBox` (`'tbar' | 'hgate'`) with live toggles in `MotionLab` (Brake left, Gearbox right).
- Support both tap and pointer-drag gear selection across `3`, `2`, `1`, `N` (Neutral → smooth stop), and `R` in both shifter styles.
- Keep `MotionLab` isolated from Bluetooth/hub motor commands (no `VehicleSession` prop).

**Non-Goals:**
- Sending BLE commands from `MotionLab` or adding fake decorative telemetry (such as tire temperatures).
- Modifying `src/lwp/*`, `src/driver/*`, `src/session/*`, or `openspec/changes/mobile-cockpit-ui/`.

## Decisions

### 1. New Constants & Style Types (`src/core/constants.ts`, `src/core/motion-gesture.ts`)
- Add:
  - `MOTION_FLOOR_MAX_YAW_DEG_PER_SEC = 85`
  - `MOTION_WHEEL_TREAD_PITCH_PX = 10`
  - `MOTION_WHEEL_TREAD_MAX_PX_PER_SEC = 180`
- Add `as const` variant unions:
  - `BRAKE_PEDAL_VARIANTS = ['metal', 'rubber'] as const` (`BrakePedalVariant`)
  - `GEAR_BOX_VARIANTS = ['tbar', 'hgate'] as const` (`GearBoxVariant`)

### 2. 2D World-Frame Rotating Floor & 4-Wheel Tread Kinematics
Replace the 1D `floorOffsetPx` with periodic 2D world-frame floor coordinates plus a repeating tire tread phase:

```text
speedRatio    = speedPct / 100
steerRatio    = steerPct / 100
yawDeltaDeg   = speedRatio * steerRatio * MOTION_FLOOR_MAX_YAW_DEG_PER_SEC * dt
midHeadingRad = (floorHeadingDeg + 0.5 * yawDeltaDeg) * (PI / 180)
travelPx      = speedRatio * MOTION_FLOOR_MAX_PX_PER_SEC * dt

floorX          = wrap(floorX + travelPx * sin(midHeadingRad), MOTION_FLOOR_TILE_PX)
floorY          = wrap(floorY - travelPx * cos(midHeadingRad), MOTION_FLOOR_TILE_PX)
floorHeadingDeg = wrap(floorHeadingDeg + yawDeltaDeg, 360)
wheelTreadOffsetPx = wrap(wheelTreadOffsetPx + speedRatio * MOTION_WHEEL_TREAD_MAX_PX_PER_SEC * dt, MOTION_WHEEL_TREAD_PITCH_PX)
```

- Rendering via SVG pattern transform centered around the car (`(120, 150)`):
  `patternTransform="translate(120 150) rotate(${(-floorHeadingDeg).toFixed(2)}) translate(${(-floorX).toFixed(2)} ${(-floorY).toFixed(2)})"`.
- Notice when `speedPct === 0`, `yawDeltaDeg === 0`, `travelPx === 0`, and tread delta is `0` — so floor translation, floor rotation, and all 4 wheel tread patterns freeze cleanly even if the user tilts sideways.
- In `resetMotionDrive(state)`, preserve `floorX`, `floorY`, `floorHeadingDeg`, and `wheelTreadOffsetPx` so stopping never causes a jarring visual snap.

### 3. Option B Bird's-Eye Vehicle Stage & 3-Column Dashboard (`src/components/VehicleStage.tsx`)
- Render tubular off-road buggy with wishbone suspension arms, coil-over springs, roll-cage X-frame, seats, rear spare tire, headlights, and glowing taillights.
- Clip repeating chevron/lug tread bars inside all 4 tires (`front-wheel-left`, `front-wheel-right`, `rear-wheel-left`, `rear-wheel-right`), each shifted by `translate(0 ${wheelTreadOffsetPx})`.
- Render a glowing sky-blue curved trajectory ribbon ahead of the front axle scaled by `steerPct` when turning, swapping to a crisp emerald straight line (`steer-center-guide`) when `isCentered`.
- Keep dashed max-angle front-wheel guides (`strokeDasharray="4 4"`), `CENTERED · 0%` pill, `✋ STOP` badge, and screen-down badge.
- 3-column Option B dashboard: `GEAR` (+ `ACTIVE` / `BRAKING` / `STOPPED` status dot), `SPEED` (+ framed bidirectional center-zero bar with side arrows), and `STEERING` (+ segmented chevron progress bar).

### 4. Dual-Style `BrakePedal` (`src/components/BrakePedal.tsx`)
- Shares identical pointer-captured + keyboard `< 250 ms` tap (`onBrakeStep`) vs `>= 250 ms` hold (`onBrakeStop`) logic on `data-testid="brake-pedal"` (`data-variant={variant}`).
- Computes brake attenuation level (`0..5` lit segments) from `holdTriggered` / `activeGear` speed drop in `20%` steps.
- **`'metal'` (Option A):** Brushed-aluminum perforated pedal plate with circular machined holes and ergonomic left-foot contour mounted on a recessed vertical track alongside a glowing crimson hydraulic pressure bar (`-20%` notches + `HOLD STOP` chamber).
- **`'rubber'` (Option B):** 5-segment radial glowing rose-red force arc (`-20%` labels) overarching a bolted spring-housing frame with top coil spring, wide matte-rubber foot pad with diagonal grip ribs, and `FULL STOP` lock badge.

### 5. Dual-Style `GearBox` (`src/components/GearBox.tsx`)
- Supports five forward gears (`'5': +100%`, `'4': +80%`, `'3': +60%`, `'2': +40%`, `'1': +20%`), Reverse (`'R': -50%`), and Neutral (`'N'` → `onSelectNeutral?.()` smooth stop).
- Preserves `data-testid="gear-btn-5"`..`"gear-btn-1"`, `"gear-btn-N"`, `"gear-btn-R"` in both styles.
- **`'tbar'` (Option A):** Full-panel SVG matching the Option A mockup: brushed-steel vertical pill slot bezel (`y = 6`, `height = 194`), deep dark inner channel (`y = 14`, `height = 178`), sculpted 3D T-bar grip with metallic silver end-caps, vertical stalk entering the slot, glowing top LED strip, detent ticks + intermediate sub-ticks, and highlighted active gear box (`TBAR_VIEW_H = 206`, symmetric slot `y` from `22` to `184`). Interaction uses a direct vertical `clientY` `role="slider"` track (`data-testid="tbar-track"`, `left-0 w-[59%]`, `touch-action: none`) handling pointer events, touch fallback, and keyboard (`ArrowUp`/`ArrowDown`/`Home`/`End`), mapping `svgY = clamp(((clientY - rect.top) / rect.height) * 206, 22, 184)` for live 1:1 handlebar tracking while dragging and `slotIdx = clamp(Math.round((svgY - 22) / 27), 0, 6)` across `TBAR_SLOTS` (`5, 4, 3, 2, 1, N, R`), snapping cleanly on release. Accessible tap buttons `gear-btn-*` live strictly in the right-side label column (`left-[60%] right-0`) so no overlay button blocks dragging.
- **`'hgate'` (Option B):** Brushed dark-titanium bolted gate plate with three vertical slot channels (`x = 22, 50, 78` from `y = 28` to `y = 72`) joined by the center Neutral crossbar (`y = 50` from `x = 22` to `x = 78`), clean recessed circular gear pockets, and engraved labels rendered outside the tracks (`y = 10` for `1, 3, 5`, `y = 90` for `2, 4, R`, and `(8, 50)` for `N`). The metallic spherical shift knob (clean circle with inner specular highlight and glowing halo, no interior text) animates strictly along the orthogonal H channels via `computeHgateTrackPath(from, to)` using a `requestAnimationFrame` (`Date.now()`-based) eased arc-length loop (`120..240 ms`) that stays inside the channels even when retargeted mid-shift. Supports tapping any pocket (including re-tapping an active gear) and pointer-dragging across `data-testid="hgate-plate"` (even when starting a drag on a pocket button).
- **Brake Tap Auto-Downshift (`src/core/motion-gesture.ts`):** `triggerBrakeStep` assigns `activeGear = resolveGearForSpeedPct(nextTarget)` so forward `-20%` steps downshift cleanly (`80% -> '4'`, `60% -> '3'`, `40% -> '2'`, `20% -> '1'`, `0% -> null`), while reverse stays `'R'` across `-30%` and `-10%` until reaching `0%`.

### 6. Fullscreen Exit Auto-Stop (`src/bench/MotionLab.tsx`)
- When `Start Motion` successfully enters fullscreen (`enteredFullscreenRef.current = true`), subscribe to `document` `'fullscreenchange'`. If `!document.fullscreenElement` fires while `runningRef.current` and `enteredFullscreenRef.current` are true, automatically invoke `handleStopMotion()` so portrait lock, sensors, and simulated travel stop together. Ignore `fullscreenchange` if fullscreen was never entered (e.g., unsupported/rejected fallback browsers).

## Risks / Trade-offs

- **Continuous floor rotation while cruising straight after a turn:** Desired — the car remains oriented along its last world heading until turned again, so the floor stays naturally rotated at that heading until steering bends it further.
- **`jsdom` bounding rect zeroes during pointer drag tests:** Pointer-drag handlers compute normalized coordinates safely against `getBoundingClientRect()` and guard `setPointerCapture?.()`, allowing deterministic drag tests in `jsdom` via mocked `getBoundingClientRect`.
