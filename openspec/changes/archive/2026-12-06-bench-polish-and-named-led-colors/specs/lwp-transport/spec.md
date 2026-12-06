# Spec Delta

## MODIFIED Requirements

### Requirement: LWP v3 binary packet encoding and decoding
The codec SHALL provide pure functions to encode `HubProperty` (`0x01`), `PortInputFormatSetup` (`0x41`), `PortValueRequest` (`0x21`), `SetAccTime` (`0x05`), `SetDecTime` (`0x06`), `StartSpeed` (`0x07`), `GoToAbsolutePosition` (`0x0D`), `SetHubLed` (`0x51` port `0x32`, mapping a named `HubLedColor` to its LEGO color byte `0x01..0x0A`), and `StartPower` (`0x51`), and decode inbound `0x01` Hub Properties, `0x04` Attached I/O, and `0x45` Port Value Single messages (int8, int16 LE, int32 LE).

#### Scenario: Encode and decode motor and property packets
- **WHEN** `encodeStartSpeed(0x00, -50, 100)`, `encodeGoToAbsolutePosition(0x01, 90, 100, 100, 127)`, `encodeStartPower(0x00, 127)`, `encodeSetAccTime(0x00, 600)`, `encodeSetDecTime(0x00, 600)`, and `encodeSetHubLed('blue')` are encoded
- **THEN** each returns exact LEGO Wireless Protocol v3 byte frames with little-endian multi-byte fields

#### Scenario: Decode Hub Property formats and Port Value payloads
- **WHEN** `decodeLwpMessage` receives `0x01` packets for string (`0x01`, `0x08`, `0x09`), BCD version (`0x03`, `0x04`), RSSI (`0x05`), Battery (`0x06`), or MAC (`0x0D`), `0x04` Attached I/O, or `0x45` Port Values (1, 2, or 4 bytes)
- **THEN** it returns typed decoded objects with exact parsed values
