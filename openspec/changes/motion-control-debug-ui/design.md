# Design

## Context

See `proposal.md` (Why) for motivation. Currently, `src/bench/BenchApp.tsx` is the live entry point mounted in `src/main.tsx`, wired directly to `VehicleSession`, and `vite.config.ts` does not specify a manifest `orientation`. Existing ESLint `no-restricted-imports` rules in `eslint.config.js` enforce that:

- `src/core/*` cannot import from `lwp/`, `driver/`, `session/`, or any UI module (`components/`, `hooks/`, `lifecycle/`, `bench/`, `App`).
- `src/bench/*` cannot import from `lwp/` or `driver/`.
- TypeScript `enum` declarations and annotated `as const` declarations are forbidden; use plain `as const` tuples/objects and derive union types.

This change builds a phone-testable **Motion Lab** sandbox alongside `BenchApp` using local simulated state so we can validate portrait locking and tune the combined roll+pitch gesture model on real hardware via the GitHub Pages HTTPS PR preview before integrating into `VehicleSession` or `mobile-cockpit-ui`.

## Goals / Non-Goals

**Goals:**
- Provide a pure, gimbal-lock-free 3D pitch/tilt projection and stop-latched gesture simulation engine in `src/core/motion-gesture.ts` reusable by future cockpit UI work.
- Test portrait orientation lock (`requestFullscreen()` + `screen.orientation.lock('portrait-primary')` + PWA manifest `orientation: 'portrait'`) with clean fallbacks and unexpected-rotation reset on mobile browsers.
- Give real-time visual feedback on a 2D bullseye pad with independent crosshair deadzone bands, active action badges, and live parameter tuning sliders.
- Keep Motion Lab completely isolated from Bluetooth/hub motor commands even when a hub is connected on the Bench workspace.

**Non-Goals:**
- Sending drive, brake, steering, or any BLE commands from Motion Lab.
- Modifying `src/lwp/*`, `src/driver/*`, `src/session/*`, or the existing `openspec/changes/mobile-cockpit-ui/` planning artifacts.
- Bypassing OS orientation restrictions on iOS WebKit (unsupported APIs fall back cleanly to unlocked status + rotation safety reset).

## Decisions

### 1. Module Layout & Layer Boundaries
- `src/core/constants.ts`: default tuning constants:
  - `MOTION_STEER_DEADZONE_DEG = 6`
  - `MOTION_STEER_MAX_DEG = 30`
  - `MOTION_PITCH_DEADZONE_DEG = 7`
  - `MOTION_PITCH_MAX_DEG = 30`
  - `MOTION_ACCEL_RATE_PCT_PER_SEC = 50`
  - `MOTION_BRAKE_RATE_PCT_PER_SEC = 90`
  - `MOTION_MAX_DT_SEC = 0.1`
- `src/core/motion-gesture.ts`: pure, DOM-free types (`as const` unions for `MotionPitchAction`, `MotionOrientationLockStatus`), default config object, 3D gravity vector baseline capture and relative angle extraction, crosshair deadzone normalization, and `stepMotionGesture(...)`. Zero imports from DOM/React/UI or higher layers.
- `src/bench/MotionLab.tsx`: standalone React sandbox component managing `DeviceOrientationEvent` permission/listener lifecycle, fullscreen + portrait lock, unexpected-rotation detection, `requestAnimationFrame` simulation loop, 2D bullseye + crosshair deadzone SVG/CSS visualizer, active-action badges, bidirectional speed gauge, `Set Flat Here`, `Zero Speed`, and live tuning sliders with `Reset Defaults`.
- `src/bench/BenchApp.tsx`: top-level `Bench` | `Motion Lab` segmented view switcher (`activeView: 'bench' | 'motion'`, default `'bench'`). `BenchApp` keeps its `session` subscriptions and lifecycle guards active while toggling which view renders; `MotionLab` accepts no `session` prop so motor isolation is enforced structurally.
- `vite.config.ts`: add `orientation: 'portrait'` to `VitePWA` `manifest` for installed standalone Android PWAs.

*Alternative considered:* Adding a separate HTML entry point or URL route for Motion Lab. Rejected because `BenchApp` already builds into GitHub Pages PR previews without router/fallback config changes, and a segmented switcher lets operators jump between Bench and Motion Lab in one tap without disconnecting a hub.

### 2. 3D Gravity-Vector Baseline & Gimbal-Lock-Free Tilt/Pitch Extraction
From W3C `DeviceOrientationEvent` `(beta, gamma)` (ignoring compass `alpha` to avoid magnetic drift), compute the device-frame unit "up" vector (inverse of `R_x(beta) * R_y(gamma)` applied to `(0, 0, 1)`):

```text
ux = -cos(betaRad) * sin(gammaRad)
uy =  sin(betaRad)
uz =  cos(betaRad) * cos(gammaRad)
```

- **Screen-down guard:** When `uz <= 0` (phone flipped face-down past vertical), mark `isInverted = true`, output `steerPct = 0`, and freeze speed ramping (`pitchAction = 'inverted'`).
- **Baseline capture (`captureMotionBaseline(beta, gamma)`):** Requires `uz > 0`. Stores the resting unit normal `u0 = (ux0, uy0, uz0)`.
- **Minimal Rodrigues rotation mapping `u0 -> zHat = (0, 0, 1)`:**
  - `v = u0 × zHat = (u0.y, -u0.x, 0)`, `c = u0.z` (`1 + c > 1` for all valid baselines where `u0.z > 0`).
  - `uRel = u + (v × u) + (v × (v × u)) / (1 + c)`.
  - `relPitchDownDeg = -asin(clamp(uRel.y, -1, 1)) * (180 / Math.PI)` (`> 0` pointing top edge downward = Forward; `< 0` pointing upward = Reverse).
  - `relRollRightDeg = -asin(clamp(uRel.x, -1, 1)) * (180 / Math.PI)` (`> 0` tilting right = Right steer; `< 0` tilting left = Left steer).

*Alternative considered:* Direct Euler subtraction (`beta - beta0`, `gamma - gamma0`). Rejected because `gamma` jumps wildly near steep `beta` angles (gimbal lock) and couples pitch with roll when the phone rests at a comfortable remote-controller tilt (`~30°–45°`).

### 3. Independent Crosshair Deadzone Normalization & Pitch Stop-Latch State Machine
Normalize each axis independently so steering stays active while pitch is flat (cruising or re-arming stop-latch):

```text
normalizeAxis(angleDeg, deadzoneDeg, maxDeg):
  if |angleDeg| <= deadzoneDeg -> 0
  else -> sign(angleDeg) * clamp((|angleDeg| - deadzoneDeg) / max(1, maxDeg - deadzoneDeg), 0, 1)
```

- `steerNorm = normalizeAxis(relRollRightDeg, config.steerDeadzoneDeg, config.steerMaxDeg)` (`steerPct = Math.round(steerNorm * 100)`).
- `pitchNorm = normalizeAxis(relPitchDownDeg, config.pitchDeadzoneDeg, config.pitchMaxDeg)`.
- State: `{ speedPct: number (-100..100), stopLatched: boolean, pitchAction, steerPct }`.
- `MotionPitchAction` values (`as const`): `'flat-idle'`, `'flat-cruise'`, `'accel-forward'`, `'accel-reverse'`, `'braking'`, `'stop-latched'`, `'inverted'`.
- Per step with `dt = clamp(dtSec, 0, MOTION_MAX_DT_SEC)`:
  1. If `isInverted`: `steerPct = 0`, `speedPct` unchanged, `pitchAction = 'inverted'` (keep `stopLatched` as-is).
  2. Else if `pitchNorm === 0`: `stopLatched = false`, `speedPct` unchanged, `pitchAction = speedPct === 0 ? 'flat-idle' : 'flat-cruise'`.
  3. Else if `stopLatched`: `speedPct = 0`, `pitchAction = 'stop-latched'` (ignores both `+` and `-` `pitchNorm` until a sample with `pitchNorm === 0` arrives).
  4. Else if `speedPct === 0` or `Math.sign(pitchNorm) === Math.sign(speedPct)`: accelerate by `pitchNorm * config.accelRatePctPerSec * dt`, clamped to `[-100, 100]`, `pitchAction = pitchNorm > 0 ? 'accel-forward' : 'accel-reverse'`.
  5. Else (`Math.sign(pitchNorm) !== Math.sign(speedPct)`): brake toward `0` by `pitchNorm * config.brakeRatePctPerSec * dt`; if the step reaches or crosses `0`, clamp `speedPct = 0`, set `stopLatched = true`, and set `pitchAction = 'stop-latched'`; otherwise set `pitchAction = 'braking'`.

### 4. Fullscreen, Portrait Orientation Lock & Rotation Safety Net
- Inside the `Start Motion` click handler (preserving transient user activation):
  1. Check `DeviceOrientationEvent` availability; if `requestPermission` exists (iOS/Bluefy), await it and abort with an error badge if denied.
  2. Call `document.documentElement.requestFullscreen?.()` (catching/ignoring rejection so unsupported browsers continue cleanly). Track whether Motion Lab initiated fullscreen.
  3. Call `screen.orientation?.lock?.('portrait-primary')`, setting lock status to `'locked'` on resolve or `'unlocked-fallback'` when absent/rejected.
  4. Capture the current `screen.orientation?.angle ?? 0` as the session baseline angle and attach `deviceorientation` + orientation-change (`screen.orientation` `'change'` / `window` `'orientationchange'`) listeners.
- If the orientation angle changes while the session runs without a lock, zero `speedPct` and `steerPct`, clear `stopLatched`, clear the flat baseline so the next posture can re-center cleanly, and display a rotation warning until `Set Flat Here` or restart.
- On `Stop Motion` or `MotionLab` unmount: cancel `requestAnimationFrame`, detach listeners, call `screen.orientation?.unlock?.()`, and call `document.exitFullscreen?.()` only if Motion Lab entered fullscreen and `document.fullscreenElement` is active.

### 5. 2D Bullseye Coordinate Convention
- Dot normalized position:
  - `x = clamp(relRollRightDeg / Math.max(1, config.steerMaxDeg), -1.15, 1.15)`
  - `y = -clamp(relPitchDownDeg / Math.max(1, config.pitchMaxDeg), -1.15, 1.15)`
  (Pointing downward / `+Forward` moves the dot UP toward `FWD`; pointing upward / `-Reverse` moves the dot DOWN toward `REV`.)
- Render full-span horizontal pitch-flat band (`|relPitchDownDeg| <= pitchDeadzoneDeg`), vertical steering-straight band (`|relRollRightDeg| <= steerDeadzoneDeg`), center flat intersection circle/ellipse, and outer maximum-tilt border. Highlight the horizontal pitch-flat band and pitch badge distinctly when `pitchAction === 'stop-latched'`.

## Risks / Trade-offs

- **iOS WebKit lacks `screen.orientation.lock()` and ignores manifest `orientation`** → Fall back gracefully to `'unlocked-fallback'` status badge plus unexpected-rotation reset; users on iOS can enable Control Center Portrait Lock manually.
- **`requestFullscreen()` rejected or exited by system gesture on Android** → Keep motion session running in `'unlocked-fallback'` status instead of aborting, and surface the current lock state clearly so the operator knows whether lock held.
- **Noisy or infrequent `deviceorientation` events when phone rests still** → Integrate speed using `requestAnimationFrame` with the latest sensor sample and clamp `dt <= MOTION_MAX_DT_SEC` (`0.1 s`) to prevent sudden jumps after tab stalls.
- **Co-existing `mobile-cockpit-ui` change still plans direct-angle tilt** → Kept completely untouched in this change; once Motion Lab feel is validated on-phone, a follow-up update/change can fold the proven constants and `src/core/motion-gesture.ts` into the cockpit `DriveTab`.
