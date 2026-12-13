# hub-imu-telemetry Specification

## Purpose

Subscribes to the Technic Hub built-in 3-axis orientation IMU over volatile LWP commands, decodes 6-byte orientation frames, unwraps continuous yaw heading, and exposes heading telemetry to session and UI layers.

## Requirements

### Requirement: IMU orientation constants and vehicle profile axis config
`src/core/constants.ts` SHALL export `HUB_IMU_ORIENTATION_PORT = 0x63`, `HUB_IMU_ORIENTATION_IO_TYPE_ID = 0x003b`, and `HUB_IMU_DELTA_DEG = 1`, and `VehicleProfile` SHALL include `imuYawAxis` (`0 | 1 | 2`) and `imuYawPolarity` (`-1 | 1`) with `42124` defaults.

#### Scenario: IMU constants and 42124 axis fields are defined
- **WHEN** consumer modules read constants or `getVehicleProfile('42124')`
- **THEN** the canonical IMU constants match their specified values and the `42124` profile provides valid `imuYawAxis` (`0 | 1 | 2`) and `imuYawPolarity` (`-1 | 1`)

### Requirement: Six-byte LWP 0x45 IMU orientation decoding
`decodeLwpMessage` SHALL decode 6-byte `0x45` Port Value payloads into `int16Tuple: readonly [number, number, number]` (three little-endian `Int16` values) while preserving existing 1-, 2-, and 4-byte `0x45` decoding.

#### Scenario: Six-byte 0x45 packet decodes signed 3-axis tuple
- **WHEN** `decodeLwpMessage` receives `[0x0a, 0x00, 0x45, 0x63, 0xfe, 0xff, 0x0a, 0x00, 0x64, 0x00]`
- **THEN** it returns `messageType: 0x45`, `port: 0x63`, and `int16Tuple: [-2, 10, 100]` without altering 1-, 2-, or 4-byte `0x45` decoding

### Requirement: Volatile Hub IMU subscription and unwrapped heading
On `connect()`, `VehicleDriver` SHALL subscribe volatile Mode `0` updates on the discovered `0x003B` port once (deduplicating `0x04` attach vs fallback `0x63`) with `PortValueRequest`, unwrap `[-180, 180]` yaw into continuous `headingDeg` (`+` clockwise), reset on connect/disconnect, and ignore missing IMU.

#### Scenario: Yaw wraparound unwraps continuously across +-180 degrees
- **WHEN** consecutive IMU orientation updates report raw yaw `175` followed by `-175` (`imuYawPolarity: 1`)
- **THEN** `getHeadingDeg()` advances continuously by `+10°` (`175` -> `185`) rather than jumping `-350°`

#### Scenario: Connect deduplicates IMU subscription when 0x04 attach arrives during handshake
- **WHEN** the Hub emits a `0x04` port-attach packet for `0x003B` (`0x63`) before `connect()` finishes subscribing ports
- **THEN** `VehicleDriver` sends `PortInputFormatSetup(0x63, 0, 1, true)` only once without re-subscribing

#### Scenario: Connect succeeds even if Hub emits no IMU orientation frames
- **WHEN** `connect()` completes on a Hub or mock adapter that emits Battery without IMU `0x45` frames
- **THEN** `VehicleDriver` transitions to `READY` normally and `getHeadingDeg()` returns `null`

### Requirement: Session and Bench IMU heading readouts
`session.hub` SHALL expose `getImuTelemetry()` (`ImuOrientationTelemetry | null`) and `getHeadingDeg()` (`number | null`), and `BenchApp` SHALL display live heading in degrees (`--` when unavailable).

#### Scenario: Bench UI displays live heading when IMU frames arrive
- **WHEN** IMU orientation packets arrive during a connected `BenchApp` session
- **THEN** `session.hub.getHeadingDeg()` returns the unwrapped heading and `BenchApp` renders the degree readout (or `--` before IMU frames arrive)
