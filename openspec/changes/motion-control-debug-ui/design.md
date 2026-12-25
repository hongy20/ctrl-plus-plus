# Design

## Context

See `proposal.md` (Why) for motivation. After testing the initial Motion Lab preview on a real phone, we confirmed portrait locking (`requestFullscreen()` + `screen.orientation.lock('portrait-primary')` + PWA manifest `orientation: 'portrait'`) and tilt-to-turn steering work well, while pitch-based acceleration/deceleration feels unintuitive.

ESLint `no-restricted-imports` rules in `eslint.config.js` keep `src/core/*` free of DOM/UI/higher-layer imports and prevent `src/components/*` and `src/bench/*` from importing `src/lwp/*` or `src/driver/*`. TypeScript `enum` declarations and annotated `as const` declarations are forbidden; use plain `as const` tuples/objects and derive union types.

## Goals / Non-Goals

**Goals:**
- Replace pitch throttle, stop-latch, `Set Flat Here`, `Zero Speed`, bullseye graph, and tuning sliders with a clean, phone-ready control loop: **eased horizon-referenced roll steering**, a reusable **`GearBox`**, a reusable **`BrakePedal`**, and a reusable bird's-eye **`VehicleStage`**.
- Keep `GearBox`, `BrakePedal`, and `VehicleStage` purely prop-driven under `src/components/` so the final cockpit UI can reuse them directly without coupling to `MotionLab`.
- Keep Motion Lab completely isolated from Bluetooth/hub motor commands (`MotionLab` accepts no `VehicleSession` prop).

**Non-Goals:**
- Sending drive, brake, steering, or BLE commands from Motion Lab.
- Modifying `src/lwp/*`, `src/driver/*`, `src/session/*`, or `openspec/changes/mobile-cockpit-ui/`.

## Decisions

### 1. Module Layout
- `src/core/constants.ts`:
  - `MOTION_STEER_DEADZONE_DEG = 6`
  - `MOTION_STEER_MAX_DEG = 30`
  - `MOTION_MAX_DT_SEC = 0.1`
  - `MOTION_BRAKE_STEP_PCT = 20`
  - `MOTION_BRAKE_MIN_HOLD_PCT = 5`
  - `MOTION_FLOOR_TILE_PX = 64`
  - `MOTION_FLOOR_MAX_PX_PER_SEC = 240`
- `src/core/motion-gesture.ts`: pure TS engine exporting `DRIVE_GEARS`, `DRIVE_GEAR_META`, `MOTION_LOCK_STATUSES`, `MOTION_SENSOR_STATUSES`, `extractRollFromOrientation`, `computeEasedSteering`, `selectDriveGear`, `triggerBrakeStep`, `triggerBrakeFullStop`, `stepMotionDrive`, and `resetMotionDrive`.
- `src/components/GearBox.tsx`: reusable prop-driven gear selector (`3rd`, `2nd`, `1st`, `R`).
- `src/components/BrakePedal.tsx`: reusable prop-driven tap-vs-hold brake pedal (`BRAKE_TAP_MAX_MS = 250`).
- `src/components/VehicleStage.tsx`: reusable prop-driven bird's-eye SVG vehicle with scrolling textured floor pattern, dashed max-steering-angle wheel guides, explicit centered `0%` indicator, `✋` stop overlay, screen-down pill, and compact speed/gear/steering dashboard.
- `src/bench/MotionLab.tsx`: lightweight shell combining fullscreen portrait lock lifecycle, unexpected-rotation reset, `VehicleStage`, `GearBox`, and `BrakePedal`.
- `src/bench/BenchApp.tsx` & `vite.config.ts`: unchanged switcher and `orientation: 'portrait'` manifest field.

### 2. Horizon-Referenced Roll & Quadratic Ease-Out Steering
Compute the device-frame "up" vector's X and Z components from W3C `DeviceOrientationEvent` `(beta, gamma)`:

```text
ux = -cos(betaRad) * sin(gammaRad)
uz =  cos(betaRad) * cos(gammaRad)
isInverted   = uz < -0.15
rollRightDeg = -asin(clamp(ux, -1, 1)) * (180 / Math.PI) || 0
```

- Removing pitch throttle removes the need for a custom baseline capture (`Set Flat Here`). The roll angle is naturally referenced to gravity's horizon (`0°` when level left-to-right).
- Quadratic ease-out beyond the `±6°` deadzone makes reaching near-max steering effortless:

```text
t     = clamp((|rollRightDeg| - 6) / (30 - 6), 0, 1)
eased = 1 - (1 - t)^2
steerNorm = sign(rollRightDeg) * eased   (0 inside ±6°)
steerPct  = Math.round(steerNorm * 100) || 0
```

Halfway between deadzone and max (`18°`), `t = 0.5` yields `eased = 0.75` (`75%`) instead of `50%`.

### 3. Speed-Holding Gear Box & Cubic Ease-Out Progressive Braking
- Gear targets (`DRIVE_GEAR_META`): `'3': +100%`, `'2': +65%`, `'1': +35%`, `'R': -50%`.
- Selecting a gear (including re-tapping an attenuated active gear) sets `activeGear = gear`, `speedPct = targetSpeedPct = gearSpeed`, and cancels any active brake ramp.
- **Tap brake (`< 250 ms`):** lowers `|targetSpeedPct|` by `MOTION_BRAKE_STEP_PCT` (`20%`) in the current travel direction; if remaining magnitude `< MOTION_BRAKE_MIN_HOLD_PCT` (`5%`), target snaps to `0%` and `activeGear` clears.
- **Hold brake (`>= 250 ms`):** fires immediately when the hold timer hits `250 ms`, sets `targetSpeedPct = 0`, clears `activeGear`, and ramps smoothly to `0%`.
- Both brake modes use the same cubic ease-out curve as `src/driver/braking.ts` over `BRAKE_FULL_STOP_DURATION_MS` (`800 ms`):
  `speedPct = target + (start - target) * (1 - u)^3`.

### 4. Bird's-Eye Vehicle Stage & Scrolling Textured Floor
- Floor texture uses an SVG `<pattern width="64" height="64" patternUnits="userSpaceOnUse">` with grid lines, center dashed lane stripe, and grit dots, shifted vertically by `patternTransform="translate(0 <floorOffsetPx>)"`.
- Scroll update per step (`dt = clamp(dtSec, 0, MOTION_MAX_DT_SEC)`):
  `floorOffsetPx = ((floorOffsetPx + (speedPct / 100) * 240 * dt) % 64 + 64) % 64`.
  Forward (`speedPct > 0`) increases `floorOffsetPx`, scrolling the floor downward under the upward-facing car; reverse scrolls upward; `0%` freezes motion and shows the `✋` badge.
- Front wheels pivot up to `±35°` proportional to `steerPct`, framed by dashed max-angle lines (`strokeDasharray="4 4"`) and a center straight guide highlighted in emerald when `isCentered` (`0%`).

### 5. Orientation Lock Lifecycle & Simulation Loop
- `Start Motion` keeps the exact user-activation flow: `DeviceOrientationEvent.requestPermission()` (when present) → `requestFullscreen?.()` → `screen.orientation?.lock?.('portrait-primary')` → attach `deviceorientation` + orientation-change listeners.
- Unexpected screen orientation change while unlocked resets `speedPct`, `activeGear`, and steering to stopped/centered and displays a warning cleared on the next gear selection or restart.
- Running the `20 ms` interval while `MotionLab` is mounted lets the user test `GearBox`, `BrakePedal`, and scrolling floor even on desktop browsers without motion sensors.

## Risks / Trade-offs

- **No calibration for skewed wrists when tilting:** Horizon-referenced roll assumes the user holds the phone reasonably level left-to-right; the `±6°` deadzone absorbs small posture drift without requiring a manual re-center button.
- **iOS WebKit lacks `screen.orientation.lock()`:** Retains `'unlocked-fallback'` badge and unexpected-rotation reset safety net.
- **`jsdom` PointerEvent capture quirks:** `BrakePedal` guards `el.setPointerCapture?.(e.pointerId)` so unit tests run cleanly without polyfills.
