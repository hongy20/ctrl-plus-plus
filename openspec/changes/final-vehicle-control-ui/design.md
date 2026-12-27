# Design

## Context

See `proposal.md` (Why) for motivation. The codebase already implements BLE/LWP v3 transport (`src/lwp/*`), calibration, progressive braking, heading hold, kinematic drive stall detection, autonomous U-turns (`src/driver/maneuvers.ts`), `VehicleSession` (`src/session/vehicle-session.ts`), lifecycle guards (`src/lifecycle/mobile-guards.ts`), and reusable touch controls (`src/components/BrakePedal.tsx`, `src/components/GearBox.tsx`, `src/components/DistanceCalRuler.tsx`).

ESLint layer rules in `eslint.config.js` enforce:
- `src/App.tsx`, `src/components/**`, `src/hooks/**`, `src/lifecycle/**`, and `src/bench/**` import only `src/session/*`, `src/core/*`, `src/lifecycle/*`, and sibling UI modules (never `src/lwp/*` or `src/driver/*`).
- No TypeScript `enum` declarations and no explicit type annotations on `as const` declarations.
- Root builds are served under `base: '/ctrl-plus-plus/'` on GitHub Pages (`vite.config.ts`), so hash routing (`#/`, `#/bench`, `#/motion`) avoids 404s on refresh without changing Vite/workbox fallback rules.

The approved visual design lives in the prototype artifact (`final-ui-prototype.html` from design review) and establishes the 3-step wizard, Step 3 pre-session `Start` standby screen, pure read-only 3-pod automotive `InstrumentCluster`, and separated center-console `NextMoveConsole`.

## Goals / Non-Goals

**Goals:**
- Deliver the root 3-step wizard (`#/`) with route-change BLE disconnection across `#/`, `#/bench`, and `#/motion`.
- Support stall-direction-aware `#67` recovery maneuvers (`reverse_left_90`, `reverse_right_90`, `reverse_uturn_180`, `forward_left_90`, `forward_right_90`) reusing the existing closed-loop maneuver infrastructure.
- Make phone tilt-to-steer work cleanly in both landscape orientations (`90°` and `270°`/`-90°`) while pausing continuous tilt commands during autonomous maneuvers.
- Lock active Step 3 driving into fullscreen landscape (`100%` viewport, zero scroll, zero layout shift, no `VehicleStage`, no navigation menu) with a safe portrait-rotation fallback when Fullscreen API is unavailable.
- Keep `BenchApp` U-turns finishing stopped in `READY`, while Step 3 auto-engages `1st` gear (`+20%`) when a console maneuver reaches its target angle.

**Non-Goals:**
- Persisting Hub properties (`0x01` Set / `0x04` Reset) or changing LWP codec/hub firmware.
- Showing `VehicleStage` in Step 3 (only `MotionLab` keeps `VehicleStage`).
- Adding an on-screen Heading Hold toggle button in Step 3 (Heading Hold stays automatic at `0%` steering).
- Removing `BenchApp` or `MotionLab` debug capabilities or modifying `vite.config.ts` manifest orientation.

## Decisions

### 1. New Contracts & Constants (`src/core/contracts.ts`, `src/core/constants.ts`)
- `src/core/contracts.ts`:
  - `export const STALL_DIRECTIONS = ['forward', 'reverse'] as const;` → `export type StallDirection = (typeof STALL_DIRECTIONS)[number];`
  - `export const RECOVERY_MANEUVER_KINDS = ['reverse_left_90', 'reverse_right_90', 'reverse_uturn_180', 'forward_left_90', 'forward_right_90'] as const;` → `export type RecoveryManeuverKind = (typeof RECOVERY_MANEUVER_KINDS)[number];`
  - `export interface RecoveryManeuverResult { completed: boolean; reason: UTurnExitReason; kind: RecoveryManeuverKind; legsUsed: number; turnedDeg: number; durationMs: number; }` (reuses existing `UTurnExitReason`: `'target_reached' | 'trapped' | 'max_legs' | 'aborted'`).
- `src/core/constants.ts`:
  - `RECOVERY_REVERSE_CLEARANCE_METERS = 0.25`
  - `TURN_90_TARGET_YAW_DEG = 90`
  - `TURN_90_YAW_TOLERANCE_DEG = 6` (`84°` effective threshold)
  - `STEER_COALESCE_INTERVAL_MS = 50` (limits continuous tilt BLE writes to `<= 20 Hz`)

### 2. Screen-Orientation-Aware Roll Extraction (`src/core/motion-gesture.ts`)
Extend `extractRollFromOrientation(betaDeg: number, gammaDeg: number, screenAngleDeg = 0): RollSample | null` (default `0` preserves existing portrait `MotionLab` callers):
```text
beta     = betaDeg * DEG_TO_RAD
gamma    = gammaDeg * DEG_TO_RAD
theta    = (((screenAngleDeg % 360) + 360) % 360) * DEG_TO_RAD

uxDev    = -cos(beta) * sin(gamma)
uyDev    = sin(beta)
uz       = cos(beta) * cos(gamma)

uxScreen     = uxDev * cos(theta) - uyDev * sin(theta)
rollRightDeg = -asin(clamp(uxScreen, -1, 1)) * RAD_TO_DEG || 0
isInverted   = uz < INVERTED_Z_THRESHOLD
```
- **Why:** In portrait (`0°`), `uxScreen = uxDev`, matching existing behavior identically. In landscape (`90°` or `270°`/`-90°`), tilting the phone like a steering wheel moves `beta` with opposite sign on left vs. right landscape, and rotating the device gravity vector by `screenAngleDeg` keeps left/right steering consistent without altering `isInverted` screen-down protection.
- **Alternative considered:** Hard-coding `beta` vs `-beta` branches — rejected in favor of the unified rotation formula, which handles `0°`, `90°`, `180°`, and `270°` seamlessly.

### 3. Blocked Stall Direction & Generalized Recovery Maneuvers (`src/driver/maneuvers.ts`, `src/driver/vehicle-driver.ts`, `src/session/vehicle-session.ts`)
- **Stall direction tracking:**
  - Add `private blockedDirection: StallDirection | null = null;` in `VehicleDriver`.
  - In `handleDriveStall`, capture `prevCommanded` before zeroing `commandedSpeedMps` and set `this.blockedDirection = prevCommanded > 0 ? 'forward' : prevCommanded < 0 ? 'reverse' : null;` alongside `this.blocked = true`.
  - Clear `this.blockedDirection = null` everywhere `this.blocked` clears (`setSpeed`, `brake`, `emergencyStop`, `runUTurn`, `runRecoveryManeuver`, `disconnect`, `handleUnexpectedDisconnect`).
  - Expose `getBlockedDirection(): StallDirection | null` on `VehicleDriver` and `VehicleSession.drive`.
- **Generalized closed-loop maneuver controller (`src/driver/maneuvers.ts`):**
  - Refactor/generalize `UTurnController` (keeping the existing `UTurnController` API intact or wrapping a shared `ManeuverController`) with optional config:
    - `targetSignedYawDeg`: `UTURN_TARGET_YAW_DEG - UTURN_YAW_TOLERANCE_DEG` (`172°`) for `180°` turns, or `TURN_90_TARGET_YAW_DEG - TURN_90_YAW_TOLERANCE_DEG` (`84°`) for `90°` turns.
    - `reverseClearanceMeters`: `RECOVERY_REVERSE_CLEARANCE_METERS` (`0.25 m`) for `reverse_left_90`, `reverse_right_90`, and `reverse_uturn_180`; `0` for `forward_left_90`, `forward_right_90`, and `runUTurn`.
    - `maxLegs`: `UTURN_MAX_LEGS` (`7`).
  - **Initial reverse-clearance phase (when `reverseClearanceMeters > 0`):**
    - Steer to `0` (center), settle `UTURN_STEER_SETTLE_MS`, drive at `-UTURN_SPEED_MPS` until travel distance `>= 0.25 m`, `UTURN_LEG_TIMEOUT_MS` (`6 s`), or leg stall (`UTURN_STALL_GRACE_MS` + `UTURN_STALL_WINDOW_MS`), then brake hold.
    - If the clearance phase stalls early with `< UTURN_TRAPPED_MIN_METERS` (`0.05 m`), increment `trappedCount` to `1` (do **not** abort on the first stall — immediately proceed to the forward full-lock turn leg so the vehicle still attempts to escape away from the front obstacle).
    - The subsequent turn legs (`leg = 1..7`) use the exact existing alternating full-lock forward/reverse logic, cumulative signed heading tracking, trapped guard (`trappedCount >= 2` with `< 5°` yaw and `< 0.05 m`), and `finish()` brake + center sequence in `READY`.
    - Note: `reverse_uturn_180` defaults turn direction to `'left'` (consistent with `runUTurn`).
  - **Driver & Session integration:**
    - Extract the shared maneuver startup helper inside `VehicleDriver` (on-demand IMU subscription, `UTURN_IMU_WAIT_MS` wait, precondition checks, `activeManeuver` reference, `abortManeuver()` wired to `setSpeed`, `setSteering`, `brake`, `emergencyStop`, `resetEmergencyStop`, low-battery cutoff, watchdog timeout, and disconnect).
    - Expose `session.drive.runRecoveryManeuver(kind: RecoveryManeuverKind): Promise<RecoveryManeuverResult>` and `session.getCapabilities().canRunRecoveryManeuver` (`state === 'READY' && connected && batteryOk && isSteeringReady() && !isManeuverActive()`).
    - Log `drive.runRecoveryManeuver` start and outcome when `debugLog.isEnabled()`.
- **Why keep `1st`-gear auto-cruise in Step 3 (`DriveStep`) instead of `VehicleDriver`:**
  - `BenchApp` U-turns are designed and tested to finish stopped in `READY` on a bench or tight floor. Keeping driver maneuvers ending stopped and centered in `READY` preserves `autonomous-u-turn` compatibility and lets `DriveStep` check `result.completed && result.reason === 'target_reached' && session.getState() === 'READY' && session.getCapabilities().canDrive` before calling `session.drive.setSpeed(0.20 * session.drive.getMaxSpeedMps())` and updating `activeGear = '1'`. Heading Hold then naturally locks onto the post-turn heading once `1st` gear accelerates with centered steering.

### 4. Hash Routing, Navigation Menu & Debug Logging Defaults (`src/main.tsx`, `src/App.tsx`, `src/components/NavigationMenu.tsx`, `src/bench/BenchApp.tsx`)
- `src/main.tsx`: construct `new DebugLogger({ enabled: true })` (temporarily enabled for Task `6.3` bench debugging; to be reverted to `false` before archive) and render `<App session={session} />`.
- `DebugLogger.exportTraceJson()` (`src/core/debug-logger.ts`): outputs minified single-line JSON (`JSON.stringify(trace)` without indentation) to keep pasted mobile debug traces compact.
- `VehicleSession.debugLog.record(...)` (`src/session/vehicle-session.ts`): forwards throttled UI diagnostics (such as `tilt:sample` snapshots) without breaking layer boundaries.
- `src/App.tsx`:
  - Parse `window.location.hash` into `type AppRoute = 'control' | 'bench' | 'motion'` (`'#/bench'` → `'bench'`, `'#/motion'` → `'motion'`, anything else / empty / `'#/'` → `'control'`).
  - Install `installMobileLifecycleGuards(session)` once at app level so tab-hidden E-STOP and `pagehide` fail-safe apply across all routes.
  - Maintain a `controlResetKey` counter incremented whenever navigating back to `'control'`, forcing the wizard to mount fresh at Step 1.
  - On route change (`navigate(next)` or `hashchange`):
    1. Set `suppressFullscreenEStop` guard if leaving active Step 3 so exiting fullscreen does not flash E-STOP.
    2. If `session.getState() !== 'DISCONNECTED'`, call `void session.hub.disconnect().catch(() => undefined)` (voluntary disconnect safely brakes/stops before closing BLE).
    3. Toggle `session.debugLog.setEnabled(next === 'control' || next === 'bench')` (temporary bench debugging keeps `#/` enabled and `#/motion` disabled; logs are preserved across `Exit`/`Restart`/route changes).
    4. Exit fullscreen if currently active when moving to `'bench'`, `'motion'`, or restarting `'control'`.
  - `handleCockpitExit()`: exits fullscreen silently, resets `wizardStep = 1` / `step3Started = false` / `controlResetKey += 1` synchronously before calling `session.hub.disconnect()` so the disconnect fault overlay never flashes.
- `src/components/NavigationMenu.tsx`: fixed-position top-right sandwich icon (`☰`) drawer listing `Vehicle Control (#/)`, `Hardware Bench (#/bench)`, and `Motion Lab (#/motion)` with a concise note that switching routes disconnects BLE. Rendered by `App` on `'bench'`, `'motion'`, and by Wizard Steps 1, 2, and 3 pre-session standby — **never** rendered once Step 3 driving starts (including the Step 3 E-STOP `Resume` overlay).
- `src/bench/BenchApp.tsx`: remove the internal `Hardware Bench | Motion Lab` workspace switcher (`WORKSPACE_VIEWS`, `activeView`, and `<MotionLab />` embed). Keep the `DebugLogger` auto-enabled on mount inside `BenchApp` as a safety net when `BenchApp` is rendered directly in unit/integration tests.

### 5. Fullscreen Landscape Lock & Safety Hook (`src/hooks/use-cockpit-fullscreen.ts`)
- Manages:
  - `enterCockpit()`: synchronously invoked inside the `Start` or `Resume` click/tap user-gesture handler; calls `document.documentElement.requestFullscreen?.()` (swallowing rejections) and `screen.orientation?.lock?.('landscape').catch(() => undefined)`.
  - `exitCockpitSilently()`: sets a ref flag before calling `document.exitFullscreen?.()` and `screen.orientation?.unlock?.()` so deliberate exits (`Exit`, `Restart`, or route change) do not fire the fullscreen-exit E-STOP callback.
  - `fullscreenchange` listener: when active session is running and `document.fullscreenElement` transitions to `null` (without `exitCockpitSilently`), triggers `onGuardViolation('Exited fullscreen mode')` → `session.drive.emergencyStop()`.
  - **Unsupported Fullscreen fallback** (iOS Safari / installed standalone PWA where `document.fullscreenEnabled !== true` or `requestFullscreen` is absent/rejected): monitors `window.matchMedia('(orientation: landscape)')` / `resize` aspect ratio (`window.innerWidth >= window.innerHeight`). Rotating to portrait during an active driving session fires `onGuardViolation('Rotate to landscape to drive')`, and `Resume` stays gated with an inline landscape prompt until landscape returns.
- Clean up listeners and release orientation lock on unmount without leaving stale E-STOP triggers.

### 6. Landscape Tilt-Steering Hook & Driver Steer Guard (`src/hooks/use-cockpit-tilt.ts`, `src/driver/vehicle-driver.ts`)
- Active **only** while Step 3 driving session is active, state is `READY` or `DRIVING`, not in E-STOP, and no fault overlay is shown.
- On the `Start` / `Resume` user gesture, requests `DeviceOrientationEvent.requestPermission()` once if present (iOS WebKit).
- Reads `window.screen.orientation?.angle` with non-zero fallback to legacy `window.orientation` (avoiding `0°` mismatches on browsers where `screen.orientation.angle` stays `0`), runs `extractRollFromOrientation(beta, gamma, angle)` and `computeEasedSteering(roll.rollRightDeg, TILT_DEADZONE_DEG, TILT_MAX_DEG)`.
- Exposes live display `{ steerPct, isCentered, isInverted }` to `InstrumentCluster` on every tick, while **suppressing** `session.drive.setSteering(...)` whenever `session.drive.isManeuverActive()` is `true` so slight hand tilt never aborts an autonomous maneuver.
- Quantizes steering output to `2%` (`0.02`) steps and enforces **strict single-in-flight latest-value coalescing** (`inFlightRef` + `desiredNormRef`) plus `STEER_COALESCE_INTERVAL_MS` (`50 ms`) spacing so slow BLE GATT writes never accumulate a stale `ordinaryQueue` backlog; sign reversals and `0%` deadzone/flip flush immediately when no write is in flight.
- Records throttled `tilt:sample` snapshots via `session.debugLog.record(...)` when logging is enabled (`>= 10%` delta, center return, or sign flip).
- `VehicleDriver` tracks `manualSteerInFlightCount` and `steerCorrectionInFlight` so `maybeCorrectSteerTarget` never queues competing corrections behind an active manual steering write.

### 7. Wizard Components & Reusable Control Sizing
- `src/components/CopyLogsButton.tsx`: temporary bench-debugging button exporting minified JSON trace with device orientation/viewport metadata via Clipboard API + hidden-textarea `execCommand('copy')` + selectable read-only fallback input.
- `src/components/ConnectStep.tsx` (Step 1): portrait/landscape responsive card using `session.hub`, displaying hub name, curved battery `%` + `V`, temp `°C`, `Alkaline`/`NiMH` selector, 10-color LED swatch grid, `Disconnect`, and `Next`. When `session.drive.isLowBatteryCutoff()` or `batteryPct < LOW_BATTERY_CUTOFF_PCT` on Step 1, renders an inline low-battery warning, disables `Next`, and leaves chemistry switching + `Disconnect` enabled (no `Restart` overlay on Step 1).
- `src/components/CalibrateStep.tsx` (Step 2): `Back` (to Step 1), required `Calibrate Steering` with a reserved summary slot (`Steering Cal: --` when empty), collapsible `Optional: 1m Distance Cal` section (collapsed by default) reusing `DistanceCalRuler`, `Start 1m Drive`, and `Save`, and `Next` disabled until `session.drive.isSteeringReady()`.
- `src/components/DriveStep.tsx` (Step 3):
  - **Pre-session standby** (`!sessionStarted`): responsive portrait/landscape card matching the `Resume` overlay style, top-right `NavigationMenu`, readiness summary (LED dot, name, battery `%`, temp `°C`, steering check), inactive tilt steering, large `▶ Start` CTA, and temporary `Copy Logs` button.
  - **Active landscape cockpit** (`sessionStarted`): `h-dvh w-screen overflow-hidden grid grid-cols-[20%_60%_20%] gap-2 p-2` with zero scrolling and zero `NavigationMenu`:
    - Left: manual `🛑 E-STOP` button + `<BrakePedal compact ... />`.
    - Center: read-only `<InstrumentCluster ... />` (`flex-1 min-h-0 pointer-events-none`) + separated `<NextMoveConsole ... />` (`shrink-0 h-14`).
    - Right: `<GearBox compact ... />`.
  - **Overlays:**
    - Unrecoverable fault (`state === 'DISCONNECTED'` or `session.drive.isLowBatteryCutoff()`) ALWAYS takes precedence over the recoverable E-STOP `Resume` overlay on Steps 2 and 3, displaying the fault message, `Restart` (exits fullscreen silently and resets to Step 1), and temporary `Copy Logs`.
    - Recoverable E-STOP (`state === 'EMERGENCY_STOP' && !isLowBatteryCutoff && connected`) shows the overlay (no menu) with side-by-side **`Exit`** (exits fullscreen silently, disconnects BLE, returns to Step 1) and **`▶ Resume`** (calls `enterCockpit()` and `session.drive.resetEmergencyStop()`), plus temporary `Copy Logs`.
- `src/components/InstrumentCluster.tsx`: pure read-only SVG (`viewBox="0 0 540 246"`, zero buttons, zero `VehicleStage`) rendering the curved binnacle hood, hub-LED ambient brow glow, 6 permanently etched top warning telltale lamps (`HUB`, `HOLD`, `(!)`, `⚠ FWD/REV/STL`, `↻ AUTO`, `FLIP`), left `E–F` battery + `C–H` temperature arc pod with numeric readouts, center `240°` radial speedometer dial with needle + `m/s` & `%` digital backing pill + gear window (`R`, `N`, `1`–`5`), and right steering angle arc with rotating 3-spoke sport steering wheel.
- `src/components/NextMoveConsole.tsx`: fixed `h-14` switch strip rendering compact icon buttons with clear `aria-label` / `title`:
  - `blockedDirection === 'forward'`: `↶ 90°` (`reverse_left_90`), `↺ 180°` (`reverse_uturn_180`), `↷ 90°` (`reverse_right_90`).
  - `blockedDirection === 'reverse'`: `↰ 90°` (`forward_left_90`), `↱ 90°` (`forward_right_90`).
  - Stopped `READY` with no block: `↺ 180°` (`runUTurn('left')`), `↻ 180°` (`runUTurn('right')`).
  - Maneuver active: compact spinner + override hint.
  - Driving / braking without stall: quiet placeholder keeping the exact `h-14` height.
- `src/components/BrakePedal.tsx` & `src/components/GearBox.tsx`: add optional `compact?: boolean` prop switching outer min-height (`min-h-52` default for `MotionLab` vs. `min-h-0 flex-1` for Step 3 fullscreen columns) and scaling internal SVG containers with `h-full min-h-0` so neither overflows a short landscape phone screen (e.g. `390px` tall). `BrakePedal` additionally suppresses long-press `contextmenu`/callout, calls `preventDefault()` on `pointerdown`, filters `pointercancel` by `pointerId`, and provides a touch-only fallback. `VehicleDriver.brake()` bumps `commandEpoch` so in-flight `setSpeed()` writes cannot revert a stop back to `DRIVING`, and `BrakeController` still attempts `sendBrakeHold()` + `onStopped()` if a full-stop ramp write rejects.

### 8. Layer & Error-State Precedence Summary
```text
Priority 1 (Step 2 & 3): DISCONNECTED or Low-Battery Cutoff -> Fault Overlay ("Restart" -> Step 1 + temp Copy Logs)
Priority 2 (Step 1):     Low-Battery Cutoff                 -> Inline warning, Next disabled, Chemistry active
Priority 3 (Step 3):     EMERGENCY_STOP (recoverable)       -> E-STOP Overlay ("Exit" -> Step 1 disconnect, "Resume" -> fullscreen + READY + temp Copy Logs)
Priority 4 (Step 3):     !sessionStarted                    -> Pre-Session Standby ("Start" + Sandwich Menu + temp Copy Logs)
Priority 5 (Step 3):     Active Fullscreen Landscape        -> 3-Pod Binnacle + NextMoveConsole + Brake/Gear (no Menu)
```

## Risks / Trade-offs

- **iOS / Standalone PWA lacks Fullscreen API & Orientation Lock:** → Mitigated by the `matchMedia` landscape-aspect guard triggering E-STOP on portrait rotation and keeping `Resume` gated until rotated back to landscape.
- **BLE write saturation from `60 Hz` deviceorientation events:** → Mitigated by `STEER_COALESCE_INTERVAL_MS` (`50 ms`) throttling plus deadzone deduplication, and pausing outbound steering completely while `isManeuverActive()` is true.
- **In-flight `requestFullscreen()` rejection on desktop/embedded webviews:** → Swallowed gracefully so entering Step 3 driving still functions in landscape viewports without crashing, while falling back to the orientation guard if no `fullscreenElement` becomes active.
- **Short landscape phones (e.g., `667×375`):** → Using `h-dvh`, `overflow-hidden`, `min-h-0`, `compact` prop on `BrakePedal`/`GearBox`, and `viewBox` SVG scaling keeps all controls and the 3-pod binnacle inside `100%` height with zero scrollbars.
- **Initial reverse-clearance wall bump:** → A rear obstacle during the `0.25 m` clearance phase increments `trappedCount` to `1` and immediately advances to the forward full-lock turn leg rather than aborting prematurely; only a second consecutive low-progress stall triggers the trapped abort.
- **Test-suite breakage from removing `BenchApp` workspace tabs:** → Existing `BenchApp.test.tsx` and `src/__integration__/motion-lab.test.tsx` tests will be updated to exercise top-level `App` hash routing (including verifying BLE disconnect on every route switch).
