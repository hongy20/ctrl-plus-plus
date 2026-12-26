# Design

## Context

See `proposal.md` (Why) for motivation. After live phone testing, the finalized Motion Lab retains the bird's-eye tubular off-road buggy `VehicleStage` (with 4-wheel animated treads, 2D rotating floor, and 3-column dashboard), the **Ribbed Rubber** `BrakePedal` on the left, and the **Sequential T-Bar** vertical slider `GearBox` on the right with automatic forward-gear downshifting on short brake taps. The rejected `hgate` shifter, `metal` brake pedal, and top `Start Motion` / lock / sensor status bar are removed.

ESLint rules in `eslint.config.js` prohibit DOM/UI imports in `src/core/*`, prohibit `lwp/`/`driver/` imports in UI modules, prohibit TypeScript `enum`, and prohibit explicit type annotations on `as const` declarations.

## Goals / Non-Goals

**Goals:**
- Animate tread marks across all four wheels (front and rear) in sync with simulated speed/direction, freezing at `0%`.
- Translate and rotate the textured asphalt floor in 2D world coordinates whenever the vehicle turns while moving, freezing completely at `0%` even if steering is turned.
- Provide clean single-style reusable `BrakePedal` (left: ribbed rubber spring pedal + 5-segment force arc) and `GearBox` (right: sequential vertical T-bar slider across `5, 4, 3, 2, 1, N, R`) components with zero style-switcher chrome.
- Automatically listen for `deviceorientation` while `MotionLab` is mounted (detaching on unmount), with no `Start Motion`, fullscreen, orientation-lock, or status-badge bar.
- Keep `MotionLab` isolated from Bluetooth/hub motor commands (no `VehicleSession` prop).

**Non-Goals:**
- Sending BLE commands from `MotionLab` or adding fake decorative telemetry (such as tire temperatures).
- Modifying `vite.config.ts`, `src/lwp/*`, `src/driver/*`, `src/session/*`, or `openspec/changes/mobile-cockpit-ui/`.

## Decisions

### 1. Constants (`src/core/constants.ts`)
- `MOTION_STEER_DEADZONE_DEG = 6`, `MOTION_STEER_MAX_DEG = 30`, `MOTION_MAX_DT_SEC = 0.1`
- `MOTION_BRAKE_STEP_PCT = 20`, `MOTION_BRAKE_MIN_HOLD_PCT = 5`
- `MOTION_FLOOR_TILE_PX = 64`, `MOTION_FLOOR_MAX_PX_PER_SEC = 240`, `MOTION_FLOOR_MAX_YAW_DEG_PER_SEC = 85`
- `MOTION_WHEEL_TREAD_PITCH_PX = 10`, `MOTION_WHEEL_TREAD_MAX_PX_PER_SEC = 180`

### 2. 2D World-Frame Rotating Floor & 4-Wheel Tread Kinematics (`src/core/motion-gesture.ts`)
```text
speedRatio    = speedPct / 100
steerRatio    = steerPct / 100
yawDeltaDeg   = speedRatio * steerRatio * MOTION_FLOOR_MAX_YAW_DEG_PER_SEC * dt
midHeadingRad = (floorHeadingDeg + 0.5 * yawDeltaDeg) * (PI / 180)
travelPx      = speedRatio * MOTION_FLOOR_MAX_PX_PER_SEC * dt

floorX             = wrap(floorX + travelPx * sin(midHeadingRad), MOTION_FLOOR_TILE_PX)
floorY             = wrap(floorY - travelPx * cos(midHeadingRad), MOTION_FLOOR_TILE_PX)
floorHeadingDeg    = wrap(floorHeadingDeg + yawDeltaDeg, 360)
wheelTreadOffsetPx = wrap(wheelTreadOffsetPx + speedRatio * MOTION_WHEEL_TREAD_MAX_PX_PER_SEC * dt, MOTION_WHEEL_TREAD_PITCH_PX)
```

- Rendering via SVG pattern transform centered around the car (`(120, 150)`):
  `patternTransform="translate(120 150) rotate(${(-floorHeadingDeg).toFixed(2)}) translate(${(-floorX).toFixed(2)} ${(-floorY).toFixed(2)})"`.
- When `speedPct === 0`, `yawDeltaDeg === 0`, `travelPx === 0`, and tread delta is `0`, freezing floor translation, floor rotation, and all four wheel tread patterns cleanly even if the user tilts sideways.
- Removed unused `BRAKE_PEDAL_VARIANTS`, `GEAR_BOX_VARIANTS`, `MOTION_LOCK_STATUSES`, `MOTION_SENSOR_STATUSES`, their derived types, and `resetMotionDrive`.

### 3. Bird's-Eye `VehicleStage` & 3-Column Dashboard (`src/components/VehicleStage.tsx`)
- Render tubular off-road buggy with wishbone suspension arms, coil-over springs, roll-cage X-frame, seats, rear spare tire, headlights, and glowing taillights.
- Clip repeating chevron/lug tread bars inside all four tires (`front-wheel-left`, `front-wheel-right`, `rear-wheel-left`, `rear-wheel-right`), each shifted by `translate(0 ${wheelTreadOffsetPx})`.
- Render a glowing sky-blue curved trajectory ribbon ahead of the front axle scaled by `steerPct` when turning, swapping to a crisp emerald straight line (`steer-center-guide`) when `isCentered`.
- Keep dashed max-angle front-wheel guides (`strokeDasharray="4 4"`), `CENTERED · 0%` pill, `✋ STOP` badge, and screen-down badge.
- 3-column dashboard: `GEAR` (+ `ACTIVE` / `BRAKING` / `STOPPED` status dot), `SPEED` (+ framed bidirectional center-zero bar with side arrows), and `STEERING` (+ segmented chevron progress bar).

### 4. Ribbed Rubber `BrakePedal` (`src/components/BrakePedal.tsx`)
- Pointer-captured + keyboard `< 250 ms` tap (`onBrakeStep`) vs `>= 250 ms` hold (`onBrakeStop`) logic on `data-testid="brake-pedal"`.
- Computes brake attenuation level (`0..5` lit segments) from `holdTriggered` / `activeGear` speed drop in `20%` steps.
- Renders only the winning ribbed rubber design: 5-segment radial glowing rose-red force arc overarching a bolted spring-housing frame with compressing top coil spring, wide matte-rubber foot pad with diagonal grip ribs, and `FULL STOP` lock badge.

### 5. Sequential Vertical T-Bar `GearBox` & Brake Tap Auto-Downshift (`src/components/GearBox.tsx`, `src/core/motion-gesture.ts`)
- Supports five forward gears (`'5': +100%`, `'4': +80%`, `'3': +60%`, `'2': +40%`, `'1': +20%`), Reverse (`'R': -50%`), and Neutral (`'N'` → `onSelectNeutral?.()` smooth stop).
- Full-panel SVG machined sequential slot shifter: brushed-steel vertical pill bezel (`y = 6`, `height = 194`), dark inner channel (`y = 14`, `height = 178`), sculpted 3D T-bar grip with metallic silver end-caps, vertical stalk, glowing top LED strip, detent ticks + intermediate sub-ticks, and highlighted active gear box (`TBAR_VIEW_H = 206`, symmetric slot `y` from `22` to `184`).
- Direct vertical `clientY` `role="slider"` track (`data-testid="tbar-track"`, `left-0 w-[59%]`, `touch-action: none`) handles pointer events, touch fallback, and keyboard (`ArrowUp`/`ArrowDown`/`Home`/`End`), mapping `svgY = clamp(((clientY - rect.top) / rect.height) * 206, 22, 184)` for live 1:1 handlebar tracking while dragging and `slotIdx = clamp(Math.round((svgY - 22) / 27), 0, 6)` across `TBAR_SLOTS`, snapping cleanly on release. Accessible tap buttons `gear-btn-*` live strictly in the right-side label column (`left-[60%] right-0`).
- `triggerBrakeStep` assigns `activeGear = resolveGearForSpeedPct(nextTarget)` so forward `-20%` steps downshift cleanly (`80% -> '4'`, `60% -> '3'`, `40% -> '2'`, `20% -> '1'`, `0% -> null`), while reverse stays `'R'` across `-30%` and `-10%` until reaching `0%`.

### 6. Automatic `MotionLab` Orientation Subscription (`src/bench/MotionLab.tsx`)
- On mount, subscribe `window.addEventListener('deviceorientation', onDeviceOrientation)` and run the `SIM_TICK_MS` (`20 ms`) `stepMotionDrive` loop; on unmount, clear the interval and detach the listener.
- On first pointer interaction inside `<div data-testid="motion-lab">`, silently call `DeviceOrientationEvent.requestPermission()` once if present (iOS WebKit), swallowing rejections without displaying status badges or error banners.
- Fullscreen, portrait orientation lock, unexpected-rotation warnings, and the `Start Motion` / `Stop Motion` bar are removed so the sandbox opens directly on the vehicle stage and controls.
