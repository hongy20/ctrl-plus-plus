# Spec Delta

## Purpose

Defines the mobile single-page application shell, shared driver lifecycle, persistent safety header, screen wake lock handling, background disconnect fail-safe, and global alert banners.

## ADDED Requirements

### Requirement: Client-side multi-tab navigation shell
The app SHALL provide bottom tab navigation (`Connect`, `Calibrate`, `Drive`, `Debug`) without page reloads, keeping the shared `VehicleSession` and WebBLE session. Leaving `Drive` SHALL always cancel queued steering writes and call `session.drive.setSteering(0)` if non-zero (even with Cruise Hold ON), and SHALL cancel queued throttle writes and call `session.drive.brake()` when Touch throttle is active with Cruise Hold OFF or Tilt mode is active.

#### Scenario: Switching tabs preserves active BLE session
- **WHEN** the user connects a hub on `Connect` and navigates to `Calibrate`, `Drive`, and `Debug`
- **THEN** the shared `VehicleDriver` instance and connected `HubAdapter` remain active with no page reload

#### Scenario: Switching tabs mid-throttle with Cruise Hold OFF cancels queued writes and brakes
- **WHEN** the user holds Touch throttle at `60%` with Cruise Hold OFF and switches from `Drive` to `Connect` before releasing the finger
- **THEN** queued throttle writes are canceled, `driver.brake()` runs cleanly, and the shared `VehicleDriver` and WebBLE connection remain active

#### Scenario: Leaving Drive with Cruise Hold ON centers steering while preserving cruise
- **WHEN** Cruise Hold is ON and the user switches away from `Drive` while holding non-zero steering
- **THEN** queued steering writes are canceled, `driver.setSteering(0)` centers steering, and the cruising throttle speed is preserved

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

### Requirement: Lifecycle fail-safe tuning constant
The app shell SHALL export and enforce `LIFECYCLE_STOP_TIMEOUT_MS = 1500` (`3 * GATT_WRITE_TIMEOUT_MS`) as the shared overall deadline for background and pagehide emergency stop before disconnect.

#### Scenario: Lifecycle stop timeout constant is exported by name
- **WHEN** shell modules or unit tests import lifecycle fail-safe constants
- **THEN** `LIFECYCLE_STOP_TIMEOUT_MS` equals `1500`

### Requirement: Background and pagehide fail-safe
When `visibilityState` becomes `'hidden'` or `pagehide` fires, the app SHALL invoke `session.drive.emergencyStop()` first and wait up to `LIFECYCLE_STOP_TIMEOUT_MS` before calling `session.hub.disconnect()` (disconnecting immediately on error or deadline). Consecutive `hidden`/`pagehide` events SHALL share one in-flight stop-and-disconnect operation and deadline so a second event cannot disconnect early.

#### Scenario: Backgrounding tab flushes full emergency stop within overall deadline
- **WHEN** `visibilitychange` fires with `document.visibilityState === 'hidden'` or `pagehide` fires
- **THEN** `driver.emergencyStop()` runs and flushes drive electrical brake and steer coast within the `LIFECYCLE_STOP_TIMEOUT_MS` overall stop deadline before `driver.disconnect()` closes GATT

#### Scenario: Stop failure or overall deadline expiration still disconnects
- **WHEN** `visibilitychange` (`'hidden'`) or `pagehide` fires and `driver.emergencyStop()` rejects or exceeds `LIFECYCLE_STOP_TIMEOUT_MS`
- **THEN** `driver.disconnect()` runs immediately to sever BLE and engage hub link-loss safety

#### Scenario: Consecutive visibilitychange and pagehide share one stop-and-disconnect operation
- **WHEN** `visibilitychange` (`'hidden'`) triggers `driver.emergencyStop()` with a pending write and `pagehide` fires immediately afterward
- **THEN** `pagehide` awaits the same single stop-and-disconnect operation and shared `LIFECYCLE_STOP_TIMEOUT_MS` deadline rather than closing GATT while the first stop is still in flight

### Requirement: Environment and safety alert banners
The application SHALL display a compatibility banner on `Connect` (disabling the Connect button) when `navigator.bluetooth` is unavailable, a global low-battery cutoff alert when battery drops below `LOW_BATTERY_CUTOFF_PCT`, and a dismissible alert when an unexpected BLE disconnect occurs during driving or calibration.

#### Scenario: Missing Web Bluetooth disables Connect action
- **WHEN** `navigator.bluetooth` is undefined in the current browser
- **THEN** the `Connect` tab displays a browser compatibility warning advising Chrome over HTTPS and disables the Connect button

#### Scenario: Unexpected disconnect displays dismissible safety alert
- **WHEN** `driver.hasUnexpectedDisconnect()` is `true`
- **THEN** the shell displays an unexpected-disconnect banner noting motors were stopped until dismissed or reconnected
