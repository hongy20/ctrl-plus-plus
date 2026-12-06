# Proposal

## Why

With the core driver and LWP transport rebuilt cleanly in `reset-and-core-driver`, the mobile cockpit UI must be rebuilt from scratch to fix the root causes of poor usability and unreliable teleop: single-touch `<input type="range">` sliders that break simultaneous two-thumb steering and throttle, missing portrait/landscape tilt orientation adaptation, hidden brake controls in tilt mode, and inconsistent UI locking when uncalibrated or disconnected.

## What Changes

- Build a clean, modular mobile-first React 19 SPA shell (`src/App.tsx`, `src/main.tsx`, `src/index.css`) preserving a shared `VehicleDriver` singleton across client-side tabs (`Connect`, `Calibrate`, `Drive`, `Debug`).
- Implement mobile device lifecycle guards (`src/lifecycle/mobile-guards.ts`) for Screen Wake Lock acquisition/re-acquisition, background tab-switch E-STOP (`visibilitychange` `'hidden'` latches `emergencyStop()` while keeping BLE connected until Resume), and `pagehide` disconnect fail-safe (awaiting any in-flight stop or invoking `emergencyStop()`, then calling `disconnect()` once it settles, rejects, or hits the `1500` ms shared overall stop deadline).
- Build setup and diagnostic views (`Connect`, `Calibrate`, `Debug`) including WebBLE compatibility alerts, Hub nickname and LED personalization, calibration routines with cancel support, parameter tuning, and live LWP telemetry/property inspection.
- Build the `Drive` Cockpit HUD featuring custom pointer-captured multi-touch controls for simultaneous two-thumb steering and throttle, Cruise Hold, orientation-aware Tilt steering/throttle, live speed/throttle/steering gauges, and Tap-vs-Hold progressive braking accessible in both Touch and Tilt modes.

## Capabilities

### New Capabilities
- `pwa-shell`: Multi-tab SPA shell, shared `VehicleDriver` lifecycle, pinned safety/telemetry top header, Screen Wake Lock management, foreground-leave fail-safe, and global alert banners.
- `hub-setup-views`: `Connect`, `Calibrate`, and `Debug` views for BLE pairing, hub personalization, steering and speed calibration (including cancel), parameter overrides, and live LWP debugging.
- `drive-cockpit`: `Drive` Cockpit HUD with live gauges, simultaneous two-thumb multi-touch controls, Cruise Hold, orientation-aware Tilt mode, and Tap-vs-Hold progressive braking in both Touch and Tilt modes.

### Modified Capabilities
<!-- None: depends on capabilities introduced by reset-and-core-driver without modifying them. -->

## Impact

- **Added Source Files**: `src/App.tsx`, `src/main.tsx` (replacing the temporary `BenchApp` mount), `src/index.css`, `src/lifecycle/mobile-guards.ts`, `src/hooks/*`, and focused `src/components/*` modules organized by responsibility.
- **Added Tests**: Co-located unit/component tests (`src/**/*.test.{ts,tsx}`) plus end-to-end integration tests under `src/__integration__/cockpit-flows.test.tsx` using `jsdom` and `MockHubAdapter` covering lifecycle guards, shell safety bar, setup views, and `Drive` HUD interactions.
- **Dependencies**: Depends on `reset-and-core-driver` being applied first; uses existing React 19, Tailwind CSS v4, and `lucide-react` dependencies.
