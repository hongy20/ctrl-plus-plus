# Spec Delta

## Purpose

Defines the mobile tab shell, persistent safety and telemetry top bar, screen wake lock handling, automatic stopping on exit or background, and safety banners.

## ADDED Requirements

### Requirement: Client-side multi-tab navigation shell
The app SHALL provide bottom tabs for Connect, Calibrate, Drive, and Debug without page reloads while keeping Bluetooth active. Leaving Drive SHALL cancel queued steering and center non-zero steering even with Cruise Hold on. It SHALL also cancel queued throttle and brake when Cruise Hold is off or Tilt mode is active.

#### Scenario: Switching tabs preserves active Bluetooth session
- **WHEN** the user connects a hub on Connect and moves between Calibrate, Drive, and Debug.
- **THEN** the active vehicle session and Bluetooth connection stay live without reloading the page.

#### Scenario: Switching tabs mid-throttle with Cruise Hold OFF cancels queued writes and brakes
- **WHEN** the user holds Touch throttle at `60%` with Cruise Hold off and switches from Drive to Connect before release.
- **THEN** queued throttle updates cancel, smooth braking runs, and the Bluetooth connection stays active.

#### Scenario: Leaving Drive with Cruise Hold ON centers steering while preserving cruise
- **WHEN** Cruise Hold is on and the user leaves Drive while holding non-zero steering.
- **THEN** queued steering updates cancel, steering returns to center, and cruising throttle continues uninterrupted.

### Requirement: Persistent safety and telemetry top header
The app SHALL show a pinned top bar with hub nickname (or app title when disconnected), LED swatch, and state badge. The bar SHALL also show battery percentage, temperature in `°C`, and E-STOP / Resume. It SHALL highlight battery below `20%` and disable Resume unless connected with battery at least `10%`.

#### Scenario: Top bar highlights low battery warning and E-STOP control
- **WHEN** hub battery is `18%` (below `20%`) and hub temperature is `24.5°C`.
- **THEN** the top bar shows `18%` with warning styling, `24.5°C` (or rounded `25°C`), and an active E-STOP button.

#### Scenario: Resume button disabled when disconnected or under low-battery cutoff
- **WHEN** the vehicle is in Emergency Stop while disconnected or with battery below `10%`.
- **THEN** the Resume action stays disabled or rejects until Bluetooth connects and battery meets the `10%` minimum.

#### Scenario: Resume is available at the low-battery cutoff
- **WHEN** the vehicle is in Emergency Stop while connected and battery is `10%`.
- **THEN** the Resume action is enabled and can return the vehicle to Ready.

### Requirement: Screen wake lock lifecycle management
While visible in the foreground, the app SHALL keep the screen awake with the browser wake lock and re-request it when returning. It SHALL release the lock on unmount and ignore unsupported browsers or denied requests without error.

#### Scenario: Wake lock acquired on mount and re-acquired on visibility restore
- **WHEN** the app opens in the foreground and later returns from being hidden in the background.
- **THEN** the app requests screen wake lock on startup and requests it again when visibility returns.

### Requirement: Background and page-exit fail-safe
When moving to background in Driving or Calibrating, the app SHALL trigger emergency stop while keeping Bluetooth open, skipping other states including Ready. On page unload while Driving or Calibrating, or while an emergency stop is already in progress, it SHALL finish or trigger emergency stop within one shared `1.5 s` deadline before disconnecting; when Ready or already in Emergency Stop on page unload, it SHALL disconnect directly without triggering a new emergency stop.

#### Scenario: Backgrounding tab latches emergency stop while keeping Bluetooth connected
- **WHEN** the vehicle is Driving or Calibrating and the browser tab or app moves to the background.
- **THEN** emergency stop brakes the drive motor and cuts steering power without closing Bluetooth, keeping the session and steering calibration.

#### Scenario: Backgrounding tab skips idle, disconnected, connecting, and already-stopped states
- **WHEN** the vehicle is Ready, Disconnected, Connecting, or already in Emergency Stop and the browser tab moves to the background.
- **THEN** neither emergency stop nor disconnect runs.

#### Scenario: Page exit flushes emergency stop within overall deadline before disconnecting
- **WHEN** the vehicle is Driving or Calibrating and the page closes or unloads.
- **THEN** emergency stop runs and sends its stop commands (braking drive and cutting steering power) within the `1.5 s` deadline before Bluetooth disconnects.

#### Scenario: Page exit in Ready disconnects cleanly without emergency stop
- **WHEN** the vehicle is Ready and the page closes or unloads.
- **THEN** Bluetooth disconnects directly without sending emergency stop commands or latching Emergency Stop.

#### Scenario: Page exit stop failure or overall deadline expiration still disconnects
- **WHEN** the page closes or unloads and emergency stop fails or exceeds `1.5 s`.
- **THEN** Bluetooth disconnects immediately so hub link-loss safety stops the motors.

#### Scenario: Consecutive backgrounding and page exit share one stop operation and deadline
- **WHEN** backgrounding starts an emergency stop and page unload fires right afterward.
- **THEN** page unload awaits the same single stop operation and shared `1.5 s` deadline instead of disconnecting early or restarting emergency stop.

#### Scenario: Repeated page exit events share one stop-and-disconnect operation
- **WHEN** a second page-exit event fires while an earlier stop-and-disconnect operation still runs.
- **THEN** the second event reuses the active operation without duplicating emergency stop or disconnecting early.

### Requirement: Environment and safety alert banners
The app SHALL show a compatibility warning on Connect (disabling the Connect button) when Web Bluetooth is unavailable. It SHALL also show a global low-battery cutoff alert below `10%`, and a dismissible alert when Bluetooth drops unexpectedly during driving or calibration.

#### Scenario: Missing Web Bluetooth disables Connect action
- **WHEN** Web Bluetooth is unavailable in the current browser.
- **THEN** the Connect tab shows a browser compatibility warning recommending Chrome over HTTPS and disables the Connect button.

#### Scenario: Unexpected disconnect displays dismissible safety alert
- **WHEN** Bluetooth drops unexpectedly while driving or calibrating.
- **THEN** the app shows an unexpected-disconnect banner noting motors stopped until the user dismisses it or reconnects.
