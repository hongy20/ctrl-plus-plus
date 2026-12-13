# Design

## Context

This change builds the React 19 + Tailwind CSS v4 mobile PWA interface on top of the `reset-and-core-driver` layers (`src/core/*`, `src/session/*`), replacing the minimal `src/bench/BenchApp.tsx` mount in `src/main.tsx`. See `proposal.md` for motivation and capability boundaries.

## Goals / Non-Goals

**Goals:**
- Keep React components, custom hooks, and helper modules focused by responsibility, enforcing the UI ↔ `VehicleSession` boundary via ESLint `no-restricted-imports` (UI modules import only `src/session/*` and `src/core/*`, never `src/lwp/*` or `src/driver/*`).
- Make simultaneous two-thumb driving effortless on Android Chrome using pointer-captured touch pads instead of native `<input type="range">` elements.
- Support portrait and landscape Tilt driving with accessible emergency/progressive braking in every drive mode.

**Non-Goals:**
- Modifying `src/core/*`, `src/lwp/*`, `src/driver/*`, or `src/session/*` behavior defined in `reset-and-core-driver`.
- Implementing computer vision, camera streaming, or autonomous maneuvers (future milestones).

## Module Layout

```text
src/
├── main.tsx                      # Composition root: wires WebBleHubAdapter + DebugLogger -> VehicleSession & renders <App session={session} />
├── index.css
├── App.tsx                       # Tab routing, global banners, TopBar + BottomNav (receives session prop)
├── lifecycle/
│   └── mobile-guards.ts          # Screen Wake Lock + hidden E-STOP / pagehide disconnect failsafe
├── hooks/
│   ├── use-vehicle-driver.ts     # Driver subscription, throttled temp/speed readouts
│   └── use-tilt-control.ts       # Orientation permission, baseline, portrait/landscape mapping
└── components/
    ├── TopBar.tsx                # Nickname, LED swatch, state, battery, temp, E-STOP/Resume
    ├── TouchPad.tsx              # Pointer-captured 1D touch slider (vertical or horizontal)
    ├── ConnectTab.tsx            # BLE pairing, nickname, LED picker, remembered hubs
    ├── CalibrateTab.tsx          # Set preset, steering/speed cal (+ cancel), parameter inputs
    ├── DriveTab.tsx              # Gauges, Touch/Tilt toggle, Cruise Hold, Tap/Hold Brake
    └── DebugTab.tsx              # Actuators, live encoder telemetry, properties & I/O inspector
```

## Decisions

1. **Custom Pointer-Captured `TouchPad` vs. `<input type="range">`**
   - *Decision*: Build a dedicated `TouchPad` component (`vertical` for throttle, `horizontal` for steering) using Pointer Events (`onPointerDown` with `setPointerCapture(e.pointerId)`, `onPointerMove`, `onPointerUp`, `onPointerCancel`) and `touch-none select-none`.
   - *Rationale*: Native `<input type="range">` elements on mobile Android Chrome have small hit targets, trigger scroll/zoom heuristics, and frequently drop secondary thumb touches when two thumbs move simultaneously. Tracking `activePointerIdRef` per pad guarantees true independent multi-touch.

2. **Latest-Value Command Coalescing in UI**
   - *Decision*: Reuse a small `createLatestCoalescer` utility in UI hooks/components for continuous pointer drag and tilt `deviceorientation` events so at most one `setSpeed` or `setSteering` call is in flight per channel, dropping intermediate stale values while always delivering the latest setpoint, and resetting/clearing all UI coalescers whenever `VehicleDriver` exits `READY`/`DRIVING` (including `EMERGENCY_STOP` and disconnect).
   - *Rationale*: Prevents WebBLE GATT write queue congestion and lag spikes at 60–120 Hz touch/orientation event rates, `WebBleHubAdapter.send()` in `reset-and-core-driver` serializes outbound GATT writes across both channels in one shared FIFO queue, and clearing coalescers on `EMERGENCY_STOP`/disconnect ensures no retained throttle/steering setpoint can fire after `Resume` without fresh input.

3. **Always-Visible Brake Control in `DriveTab`**
   - *Decision*: Render the Tap-vs-Hold Brake button outside the `mode === 'touch'` branch so it remains accessible in both Touch and Tilt modes.
   - *Rationale*: Previously Tilt mode hid the Brake button, forcing users to toggle Tilt off or hit E-STOP just to slow down.

4. **Orientation-Aware Tilt Axis Mapping**
   - *Decision*: Extract pure `mapOrientationToDriveAxes(beta, gamma, baseline, orientationAngle)` reading `screen.orientation?.angle ?? 0` so portrait (`0°`/`180°`) and landscape (`90°`/`270°`) map forward pitch to throttle and side roll to steering consistently.

5. **Throttled Telemetry Display Updates**
   - *Decision*: Throttle UI re-renders for fast-changing numeric displays (speed `m/s` at 200 ms, Hub temperature at 2000 ms, always flushing `0` immediately on stop) while passing state changes immediately.

## Constants & Platform API Details

- **Cockpit & Lifecycle Constants (`src/core/constants.ts` / `src/lifecycle/mobile-guards.ts`):**
  - `BRAKE_TAP_MAX_MS = 250`
  - `BRAKE_TAP_STEP_RATIO = 0.2`
  - `TILT_DEADZONE_DEG = 5`
  - `TILT_MAX_DEG = 30`
  - `LIFECYCLE_STOP_TIMEOUT_MS = 1500` (`3 * GATT_WRITE_TIMEOUT_MS`)
- **Browser & Lifecycle Fail-Safe Contracts (`src/lifecycle/mobile-guards.ts`, `src/App.tsx`):**
  - Screen Wake Lock requests `navigator.wakeLock.request('screen')` while `document.visibilityState === 'visible'`, re-acquires on returning to `'visible'`, releases on unmount, and ignores unsupported/denied requests.
  - `visibilitychange` (`'hidden'`) calls `session.drive.emergencyStop()` when in `READY`, `DRIVING`, or `CALIBRATING` without `disconnect()`, skipping `DISCONNECTED`, `CONNECTING`, and `EMERGENCY_STOP`.
  - `pagehide` shares one single in-flight stop operation and `LIFECYCLE_STOP_TIMEOUT_MS` deadline (reusing any in-flight `visibilitychange` stop and deduplicating repeated `pagehide` events) before calling `session.hub.disconnect()`.
  - Global banners check `navigator.bluetooth` availability (disabling Connect when absent), `LOW_BATTERY_CUTOFF_PCT` (`10`), and `driver.hasUnexpectedDisconnect()`.
- **Session & Component Integration Contracts:**
  - `TopBar`: displays active hub nickname (or app title), `ledColor` swatch, driver state badge, Battery `%` (warning below `LOW_BATTERY_WARNING_PCT = 20`), Hub Temp in `°C` (`raw / 10`), and `E-STOP` / `Resume` (`Resume` disabled unless connected and `>= LOW_BATTERY_CUTOFF_PCT`).
  - `DriveTab`: multi-touch `TouchPad` (`pointerId` capture), `Cruise Hold`, `Tilt` mode (`DeviceOrientationEvent.requestPermission()`, `screen.orientation.angle`, Re-Center Tilt), and latest-token Tap-vs-Hold Brake gate (`brake(undefined, nextTargetMps)` on tap; full `brake()` on hold; Touch requires fresh pointer interaction and Tilt requires fresh post-completion/post-recovery deadzone sample before regaining throttle; `EMERGENCY_STOP` recovery clears canceled gate once Brake is released). Leaving `DriveTab` cancels queued steering and calls `setSteering(0)` if non-zero (even with Cruise Hold ON), and cancels queued throttle + calls `brake()` when Touch throttle is active with Cruise Hold OFF or Tilt mode is active.
  - `ConnectTab`: BLE pairing, inline nickname edit, 10-color `HUB_LED_COLORS` picker calling `session.hub.setLed(color)` (persisting `ledColor` + volatile command), "Tweak / Calibrate" CTA to `CalibrateTab`, Remembered Hubs (`Reset Calibration`, `Forget`).
  - `CalibrateTab`: vehicle preset selector, `Auto-Calibrate Steering`, 1m Speed Calibration (`Start Run`, `Save Measured` / `SpeedCalRuler`, `Cancel Run` while calibrating), validated `tireDiameterMm`, `steeringClampRatio`, and `defaultBrakeIntensity`.
  - `DebugTab`: Forward/Reverse presets, `canSteer`-gated steering slider, Brake, live encoder telemetry, Hub Properties (`0x01..0x0D`) & Attached I/O (`0x04`) tables, `session.debugLog` toggle/JSON trace export; leaving `DebugTab` cancels pending commands and calls `brake()` + `setSteering(0)` (when steering is ready) keeping BLE connected.

## Risks / Trade-offs

- **iOS/Safari `DeviceOrientationEvent.requestPermission()`** → Triggered synchronously inside the Tilt button click handler before enabling the listener; non-iOS browsers skip cleanly.
- **`jsdom` PointerEvent / `setPointerCapture` quirks in unit tests** → Guard `setPointerCapture` with feature detection (`el.setPointerCapture?.(id)`) and test `TouchPad` pointer lifecycle cleanly in `jsdom`.
