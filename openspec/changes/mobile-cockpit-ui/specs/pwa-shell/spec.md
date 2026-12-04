# Spec Delta

## Purpose

Defines the mobile single-page application shell, shared driver lifecycle, persistent safety header, screen wake lock handling, background disconnect fail-safe, and global alert banners.

## ADDED Requirements

### Requirement: Client-side multi-tab navigation shell
The application SHALL provide bottom tab navigation across `Connect`, `Calibrate`, `Drive`, and `Debug` without triggering browser page reloads, preserving the shared `VehicleDriver` singleton and active WebBLE connection across tab switches.

#### Scenario: Switching tabs preserves active BLE session
- **WHEN** the user connects a hub on `Connect` and navigates to `Calibrate`, `Drive`, and `Debug`
- **THEN** the shared `VehicleDriver` instance and connected `HubAdapter` remain active with no page reload

### Requirement: Persistent safety and telemetry top header
The application SHALL render a pinned top bar showing the active Hub nickname (or app title when disconnected), `ledColor` swatch, driver state badge, Battery `%` (warning styling below `LOW_BATTERY_WARNING_PCT`), Hub Temperature in `°C` (decoded as `raw / 10`), and an E-STOP / Resume button whose Resume action is disabled unless connected and battery is at or above `LOW_BATTERY_CUTOFF_PCT`.

#### Scenario: Top bar highlights low battery warning and E-STOP control
- **WHEN** Hub Battery is `18%` (`< LOW_BATTERY_WARNING_PCT`) and Temperature telemetry is `245`
- **THEN** the top bar displays `18%` with warning emphasis, `24.5°C` (or rounded `25°C`), and an active `E-STOP` button

#### Scenario: Resume button disabled when disconnected or under low-battery cutoff
- **WHEN** `VehicleDriver` is in `EMERGENCY_STOP` while BLE is disconnected or battery is below `LOW_BATTERY_CUTOFF_PCT`
- **THEN** the Resume button is disabled or rejects until connection and battery requirements are met

#### Scenario: Resume is available at the low-battery cutoff
- **WHEN** `VehicleDriver` is in `EMERGENCY_STOP`, BLE is connected, and battery equals `LOW_BATTERY_CUTOFF_PCT`
- **THEN** the Resume action is enabled and can return the driver to `READY`

### Requirement: Screen wake lock lifecycle management
While the application is visible in the foreground (`document.visibilityState === 'visible'`), it SHALL request `navigator.wakeLock.request('screen')`, re-acquire it when returning to `'visible'`, and release any active sentinel on unmount while ignoring unsupported or denied requests.

#### Scenario: Wake lock acquired on mount and re-acquired on visibility restore
- **WHEN** the app mounts in a visible document and later returns from `'hidden'` to `'visible'`
- **THEN** `navigator.wakeLock.request('screen')` is invoked on mount and again on visibility restoration

### Requirement: Background and pagehide fail-safe
When `document.visibilityState` transitions to `'hidden'` or `window` fires `pagehide`, the application SHALL invoke `driver.emergencyStop()` first and wait for its motor-stop writes (bounded by the transport write deadline) before calling `driver.disconnect()`; if `emergencyStop()` fails or times out, `driver.disconnect()` SHALL still run so BLE link-loss fail-safe cuts motor power.

#### Scenario: Backgrounding tab flushes emergency stop before disconnect
- **WHEN** `visibilitychange` fires with `document.visibilityState === 'hidden'` or `pagehide` fires
- **THEN** `driver.emergencyStop()` runs and flushes its drive hold-brake and steer coast writes before `driver.disconnect()` closes GATT

#### Scenario: Transport failure during background stop still disconnects
- **WHEN** `visibilitychange` (`'hidden'`) or `pagehide` fires and `driver.emergencyStop()` rejects or times out
- **THEN** `driver.disconnect()` still executes to sever BLE and engage hub link-loss safety

### Requirement: Environment and safety alert banners
The application SHALL display a compatibility banner on `Connect` (disabling the Connect button) when `navigator.bluetooth` is unavailable, a global low-battery cutoff alert when battery drops below `LOW_BATTERY_CUTOFF_PCT`, and a dismissible alert when an unexpected BLE disconnect occurs during driving or calibration.

#### Scenario: Missing Web Bluetooth disables Connect action
- **WHEN** `navigator.bluetooth` is undefined in the current browser
- **THEN** the `Connect` tab displays a browser compatibility warning advising Chrome over HTTPS and disables the Connect button

#### Scenario: Unexpected disconnect displays dismissible safety alert
- **WHEN** `driver.hasUnexpectedDisconnect()` is `true`
- **THEN** the shell displays an unexpected-disconnect banner noting motors were stopped until dismissed or reconnected
