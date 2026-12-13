# Spec Delta

## Purpose

Defines the mobile single-page navigation shell, persistent safety and telemetry top header, screen wake lock handling, automatic fail-safe stopping when backgrounded or closing the page, and global compatibility or safety banners.

## ADDED Requirements

### Requirement: Client-side multi-tab navigation shell
The app SHALL provide bottom tab navigation across Connect, Calibrate, Drive, and Debug without page reloads while keeping the active Bluetooth session alive; leaving Drive SHALL always cancel queued steering and center steering if non-zero (even with Cruise Hold on), and SHALL cancel queued throttle and brake when Touch throttle has Cruise Hold off or Tilt mode is active.

#### Scenario: Switching tabs preserves active BLE session
- **WHEN** the user connects a hub on Connect and navigates between Calibrate, Drive, and Debug
- **THEN** the active vehicle session and Bluetooth connection remain live without reloading the page

#### Scenario: Switching tabs mid-throttle with Cruise Hold OFF cancels queued writes and brakes
- **WHEN** the user holds Touch throttle at `60%` with Cruise Hold off and switches from Drive to Connect before releasing
- **THEN** queued throttle updates cancel, smooth braking runs, and the Bluetooth connection stays active

#### Scenario: Leaving Drive with Cruise Hold ON centers steering while preserving cruise
- **WHEN** Cruise Hold is on and the user switches away from Drive while holding non-zero steering
- **THEN** queued steering updates cancel, steering returns to center, and cruising throttle continues uninterrupted

### Requirement: Persistent safety and telemetry top header
The app SHALL render a pinned top bar showing the active hub nickname (or app title when disconnected), LED color swatch, operating state badge, battery percentage (highlighted with warning emphasis below `20%`), hub temperature in `°C`, and an E-STOP / Resume button whose Resume action stays disabled unless connected with battery at or above `10%`.

#### Scenario: Top bar highlights low battery warning and E-STOP control
- **WHEN** hub battery is `18%` (below `20%`) and hub temperature is `24.5°C`
- **THEN** the top bar displays `18%` with warning styling, `24.5°C` (or rounded `25°C`), and an active E-STOP button

#### Scenario: Resume button disabled when disconnected or under low-battery cutoff
- **WHEN** the vehicle is in Emergency Stop while disconnected or with battery below `10%`
- **THEN** the Resume action stays disabled or rejects until Bluetooth is connected and battery meets the `10%` minimum

#### Scenario: Resume is available at the low-battery cutoff
- **WHEN** the vehicle is in Emergency Stop while connected and battery is `10%`
- **THEN** the Resume action is enabled and can return the vehicle to Ready

### Requirement: Screen wake lock lifecycle management
While the app is visible in the foreground, it SHALL keep the device screen awake using the browser wake lock, re-acquire the wake lock when returning to the foreground, and release it cleanly on unmount while gracefully ignoring unsupported browsers or denied requests.

#### Scenario: Wake lock acquired on mount and re-acquired on visibility restore
- **WHEN** the app opens in the foreground and later returns from being hidden in the background
- **THEN** screen wake lock is requested on startup and requested again when returning to visibility

### Requirement: Background and page-exit fail-safe
When the app moves to the background while Ready, Driving, or Calibrating, it SHALL trigger an emergency stop without disconnecting Bluetooth, skipping other states; when the page unloads while connected, it SHALL await any in-flight stop—or trigger emergency stop—within a shared `1.5 s` timeout before disconnecting, sharing one operation across repeated exit events.

#### Scenario: Backgrounding tab latches emergency stop while keeping BLE connected
- **WHEN** the vehicle is Ready, Driving, or Calibrating and the browser tab or app is backgrounded
- **THEN** emergency stop brakes the drive motor and cuts steering power without closing Bluetooth, preserving the session and steering calibration

#### Scenario: Backgrounding tab skips disconnected, connecting, and already-stopped states
- **WHEN** the vehicle is Disconnected, Connecting, or already in Emergency Stop and the browser tab is backgrounded
- **THEN** neither emergency stop nor disconnect runs

#### Scenario: Page exit flushes emergency stop within overall deadline before disconnecting
- **WHEN** the vehicle is Ready, Driving, or Calibrating and the page closes or unloads
- **THEN** emergency stop runs and flushes its stop commands (braking the drive motor and cutting steering power) within the `1.5 s` deadline before Bluetooth disconnects

#### Scenario: Page exit stop failure or overall deadline expiration still disconnects
- **WHEN** the page closes or unloads and emergency stop fails or exceeds `1.5 s`
- **THEN** Bluetooth disconnects immediately so hub link-loss safety stops the motors

#### Scenario: Consecutive backgrounding and page exit share one stop operation and deadline
- **WHEN** backgrounding starts an emergency stop and page unload fires immediately afterward
- **THEN** page unload awaits the same single stop operation and shared `1.5 s` deadline rather than disconnecting prematurely or restarting emergency stop

#### Scenario: Repeated page exit events share one stop-and-disconnect operation
- **WHEN** a second page-exit event fires while an earlier stop-and-disconnect operation is still running
- **THEN** the second event reuses the existing in-flight operation without duplicating emergency stop or disconnecting early

### Requirement: Environment and safety alert banners
The app SHALL display a compatibility warning on Connect (disabling the Connect button) when Web Bluetooth is unavailable, a global low-battery cutoff alert when battery drops below `10%`, and a dismissible alert when Bluetooth disconnects unexpectedly during driving or calibration.

#### Scenario: Missing Web Bluetooth disables Connect action
- **WHEN** Web Bluetooth is unavailable in the current browser
- **THEN** the Connect tab displays a browser compatibility warning recommending Chrome over HTTPS and disables the Connect button

#### Scenario: Unexpected disconnect displays dismissible safety alert
- **WHEN** Bluetooth drops unexpectedly while driving or calibrating
- **THEN** the app displays an unexpected-disconnect banner noting motors were stopped until dismissed or reconnected
