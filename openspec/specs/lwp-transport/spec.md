# lwp-transport Specification

## Purpose

Defines the LEGO Wireless Protocol v3 binary codec, Web Bluetooth GATT transport adapter, volatile-only hardware safety invariant, and deterministic mock adapter for offline testing.

## Requirements

### Requirement: Web Bluetooth GATT connection lifecycle
`WebBleHubAdapter.connect()` SHALL invoke `navigator.bluetooth.requestDevice()` filtered by LWP service UUID `00001623-1212-efde-1623-785feabcd123`, connect to GATT, bind characteristic `00001624-1212-efde-1623-785feabcd123`, start notifications, and expose `disconnect()`, `isConnected()`, `getHubId()`, `getHubName()`, `send()`, `onMessage()`, and `onDisconnect()`.

#### Scenario: Successful WebBLE connection and notification binding
- **WHEN** `connect()` is called in a browser with `navigator.bluetooth` available and the user selects a LEGO Hub
- **THEN** the adapter enables notifications on characteristic `00001624-1212-efde-1623-785feabcd123`, sets `isConnected()` to `true`, and exposes `getHubId()` and `getHubName()`

#### Scenario: Partial connection failure rolls back state
- **WHEN** `gatt.connect()` or `startNotifications()` fails after `requestDevice()` succeeds
- **THEN** event listeners are removed, any open GATT connection is disconnected, `isConnected()` remains `false`, and `connect()` rejects

#### Scenario: Missing Web Bluetooth throws descriptive error
- **WHEN** `connect()` is called when `navigator.bluetooth` is undefined
- **THEN** `connect()` rejects with an unsupported Web Bluetooth error

### Requirement: Serialized outbound GATT writes
`WebBleHubAdapter.send(packet)` SHALL serialize outbound GATT characteristic writes sequentially so concurrent callers never issue overlapping WebBLE writes, and SHALL reject if called while disconnected.

#### Scenario: Ordinary send calls execute in FIFO order
- **WHEN** two ordinary `send(packet)` calls are initiated before the first write promise settles
- **THEN** the second GATT characteristic write does not begin until the first write resolves or rejects

### Requirement: Emergency brake priority
For writes marked as emergency-stop commands (drive electrical brake `StartPower(drivePort, 127)` and steer coast `StartPower(steerPort, 0)`), the codec SHALL encode LWP immediate-execution startup flags (`0x11` on `0x81` `StartPower`), and the adapter SHALL reject all superseded ordinary pending motor commands (both drive and steering) and write the emergency commands ahead of remaining ordinary traffic once the active write settles.

#### Scenario: Emergency stop encodes immediate-execution flags and supersedes queued writes
- **WHEN** emergency-stop writes (drive electrical brake and steer coast) are submitted while a GATT write is active and ordinary drive and steering commands are queued
- **THEN** the superseded drive and steering sends reject without reaching GATT, both emergency packets encode LWP immediate-execution startup byte `0x11`, and they execute next once the active write settles

### Requirement: GATT write timeout recovery
`WebBleHubAdapter` SHALL bound ordinary writes by `GATT_WRITE_TIMEOUT_MS = 500` when no watchdog is armed, or `min(GATT_WRITE_TIMEOUT_MS, remaining WATCHDOG_TIMEOUT_MS budget)` when armed; emergency-stop writes on a valid session get full `GATT_WRITE_TIMEOUT_MS`. On timeout or rejected emergency-stop write while connected, it SHALL reject active/pending sends, invalidate the session, and disconnect GATT (`DISCONNECTED`) without replay.

#### Scenario: Ordinary writes without an armed watchdog use full GATT_WRITE_TIMEOUT_MS
- **WHEN** an ordinary GATT write runs during the connection handshake or in `READY` while the watchdog is not armed
- **THEN** the write uses the full `GATT_WRITE_TIMEOUT_MS` (`500` ms) deadline rather than treating the absent watchdog budget as `0` ms

#### Scenario: Ordinary write timeout coinciding with watchdog expiry invalidates session first
- **WHEN** telemetry last arrived at `0` ms, an ordinary write starts at `900` ms with `100` ms remaining watchdog budget, and stalls past `1000` ms when `WATCHDOG_TIMEOUT_MS` also expires
- **THEN** session invalidation and GATT disconnect win at `1000` ms, active/queued sends reject without replay, and `VehicleDriver` enters `DISCONNECTED` (relying on Hub link-loss cutoff) without attempting writes on the dead session

#### Scenario: Emergency-stop writes retain full GATT_WRITE_TIMEOUT_MS on a valid connected session
- **WHEN** `WATCHDOG_TIMEOUT_MS` expires (`0` ms remaining watchdog budget) while the GATT session is still valid/connected and `emergencyStop()` submits drive electrical brake and steer coast writes
- **THEN** those emergency-stop writes do not reject immediately on a `0` ms budget and each executes with the full `GATT_WRITE_TIMEOUT_MS` (`500` ms) deadline

#### Scenario: Rejected emergency-stop write invalidates session and disconnects GATT
- **WHEN** an emergency-stop drive electrical brake or steer coast write rejects at GATT while the adapter is connected
- **THEN** pending sends reject, the adapter invalidates the session and disconnects GATT so Hub link-loss cutoff halts motor output, and `VehicleDriver` transitions to `DISCONNECTED`

### Requirement: Volatile-only hardware safety invariant
The protocol codec and transport SHALL emit only volatile per-session LWP commands that reset when the Hub powers off (motor commands, Hub LED, port input format setup, port value requests, and Hub Property operations `0x02`, `0x03`, `0x05`), and SHALL reject persistent Hub Property operations (`0x01` Set or `0x04` Reset).

#### Scenario: Persistent Hub Property Set or Reset is rejected
- **WHEN** `encodeHubProperty(0x01, 0x01)` or `encodeHubProperty(0x01, 0x04)` is called
- **THEN** the encoder throws an error refusing persistent Hub modifications

### Requirement: LWP v3 binary packet encoding and decoding
The codec SHALL provide pure functions to encode `HubProperty` (`0x01`), `PortInputFormatSetup` (`0x41`), `PortValueRequest` (`0x21`), `SetAccTime` (`0x05`), `SetDecTime` (`0x06`), `StartSpeed` (`0x07`), `GoToAbsolutePosition` (`0x0D`), `SetHubLed` (`0x51` port `0x32`, mapping `HubLedColor` to `0x01..0x0A`), and `StartPower` (`0x51`), and decode inbound `0x01` Hub Properties, `0x04` Attached I/O, and `0x45` Port Value Single messages (int8, int16 LE, int32 LE).

#### Scenario: Encode and decode motor and property packets
- **WHEN** `encodeStartSpeed(0x00, -50, 100)`, `encodeGoToAbsolutePosition(0x01, 90, 100, 100, 127)`, `encodeStartPower(0x00, 127)`, `encodeSetAccTime(0x00, 600)`, `encodeSetDecTime(0x00, 600)`, and `encodeSetHubLed('blue')` are encoded
- **THEN** each returns exact LEGO Wireless Protocol v3 byte frames with little-endian multi-byte fields

#### Scenario: Decode Hub Property formats and Port Value payloads
- **WHEN** `decodeLwpMessage` receives `0x01` packets for string (`0x01`, `0x08`, `0x09`), BCD version (`0x03`, `0x04`), RSSI (`0x05`), Battery (`0x06`), or MAC (`0x0D`), `0x04` Attached I/O, or `0x45` Port Values (1, 2, or 4 bytes)
- **THEN** it returns typed decoded objects with exact parsed values

### Requirement: Deterministic mock hub adapter
The system SHALL provide a `MockHubAdapter` implementing the `HubAdapter` contract that records outbound packets and allows tests to simulate inbound LWP packets, connection failures, and unexpected BLE disconnects deterministically.

#### Scenario: Mock adapter records packets and emits test notifications
- **WHEN** tests connect `MockHubAdapter`, send commands, and trigger simulated `0x45` or `gattserverdisconnected` events
- **THEN** outbound packets are captured in order and registered `onMessage` / `onDisconnect` listeners fire synchronously
