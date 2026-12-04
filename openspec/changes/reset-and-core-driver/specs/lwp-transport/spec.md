# Spec Delta

## Purpose

Defines the LEGO Wireless Protocol v3 binary codec, Web Bluetooth GATT transport adapter, volatile-only hardware safety invariant, and deterministic mock adapter for offline testing.

## ADDED Requirements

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
For writes marked as emergency-stop commands (covering drive hold-brake and steering coast), the adapter SHALL reject all superseded ordinary pending motor commands—for both drive and steering ports—and write the emergency commands ahead of remaining ordinary traffic once the active write settles.

#### Scenario: Emergency stop supersedes queued drive and steering writes
- **WHEN** emergency-stop writes (drive hold-brake and steer coast) are submitted while a GATT write is active and ordinary drive and steering commands are queued
- **THEN** the superseded drive and steering sends reject without reaching GATT and the emergency writes execute next once the active write settles

### Requirement: GATT write timeout recovery
`WebBleHubAdapter` SHALL enforce a finite write deadline capped at `GATT_WRITE_TIMEOUT_MS = 500` and bounded by any remaining `WATCHDOG_TIMEOUT_MS` budget. On expiration, it SHALL reject active/pending sends, invalidate the session, and disconnect GATT (the fail-safe fallback engaging Hub link-loss cutoff and notifying `VehicleDriver` to enter `DISCONNECTED` without writing on a dead pipe), without replaying invalidated writes.

#### Scenario: Stuck GATT write expires within watchdog budget and triggers fail-safe disconnect
- **WHEN** telemetry last arrived at `0` ms, a write starts at `900` ms with `100` ms remaining watchdog budget (`< GATT_WRITE_TIMEOUT_MS`), and the write stalls past `1000` ms
- **THEN** active and queued sends reject by the `100` ms deadline, the adapter invalidates the session and disconnects GATT (notifying `VehicleDriver` to enter `DISCONNECTED` instead of writing over a stalled pipe), invalidated writes are not replayed, and new writes wait until closed and reconnected

### Requirement: Volatile-only hardware safety invariant
The protocol codec and transport SHALL emit only volatile per-session LWP commands that reset when the Hub powers off (motor commands, Hub LED, port input format setup, port value requests, and Hub Property operations `0x02`, `0x03`, `0x05`), and SHALL reject persistent Hub Property operations (`0x01` Set or `0x04` Reset).

#### Scenario: Persistent Hub Property Set or Reset is rejected
- **WHEN** `encodeHubProperty(0x01, 0x01)` or `encodeHubProperty(0x01, 0x04)` is called
- **THEN** the encoder throws an error refusing persistent Hub modifications

### Requirement: LWP v3 binary packet encoding and decoding
The codec SHALL provide pure functions to encode `HubProperty` (`0x01`), `PortInputFormatSetup` (`0x41`), `PortValueRequest` (`0x21`), `StartSpeed` (`0x07`), `GoToAbsolutePosition` (`0x0D`), `SetHubLed` (`0x51` port `0x32`), and `StartPower` (`0x51`), and decode inbound `0x01` Hub Properties, `0x04` Attached I/O, and `0x45` Port Value Single messages (int8, int16 LE, int32 LE).

#### Scenario: Encode and decode motor and property packets
- **WHEN** `encodeStartSpeed(0x00, -50, 100)`, `encodeGoToAbsolutePosition(0x01, 90, 100, 100, 127)`, `encodeStartPower(0x00, 127)`, and `encodeSetHubLed(3)` are encoded
- **THEN** each returns exact LEGO Wireless Protocol v3 byte frames with little-endian multi-byte fields

#### Scenario: Decode Hub Property formats and Port Value payloads
- **WHEN** `decodeLwpMessage` receives `0x01` packets for string (`0x01`, `0x08`, `0x09`), BCD version (`0x03`, `0x04`), RSSI (`0x05`), Battery (`0x06`), or MAC (`0x0D`), `0x04` Attached I/O, or `0x45` Port Values (1, 2, or 4 bytes)
- **THEN** it returns typed decoded objects with exact parsed values

### Requirement: Deterministic mock hub adapter
The system SHALL provide a `MockHubAdapter` implementing the `HubAdapter` contract that records outbound packets and allows tests to simulate inbound LWP packets, connection failures, and unexpected BLE disconnects deterministically.

#### Scenario: Mock adapter records packets and emits test notifications
- **WHEN** tests connect `MockHubAdapter`, send commands, and trigger simulated `0x45` or `gattserverdisconnected` events
- **THEN** outbound packets are captured in order and registered `onMessage` / `onDisconnect` listeners fire synchronously
