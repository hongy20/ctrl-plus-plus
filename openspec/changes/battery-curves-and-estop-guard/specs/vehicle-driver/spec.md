# Spec Delta

## MODIFIED Requirements

### Requirement: Control and safety tuning constants
The driver SHALL export canonical braking, watchdog, low-battery, speed deadband (`SPEED_ZERO_DEADBAND_MPS`), Hub telemetry (`HUB_TEMP_PORT`, `HUB_VOLTAGE_PORT`, `HUB_BATTERY_CELL_COUNT`), drive ramp (`DRIVE_ACC_TIME_MS`, `DRIVE_DEC_TIME_MS`), and steering tuning constants (`STEER_SPEED`, `STEER_MAX_POWER`, `STEER_END_STATE`, `LWP_USE_PROFILE_BOTH`).

#### Scenario: Control and safety constants are exported by name
- **WHEN** consumer modules or unit tests import driver control and safety constants
- **THEN** `src/core/constants.ts` exports `BRAKE_TICK_HZ = 20`, `BRAKE_MAX_DECEL_MPS2 = 0.8`, `HOLD_BRAKE_SPEED_MPS = 0.05`, `SPEED_ZERO_DEADBAND_MPS = 0.01`, `WATCHDOG_TIMEOUT_MS = 1000`, `WATCHDOG_POLL_HZ = 5`, `LOW_BATTERY_CUTOFF_PCT = 10`, `LOW_BATTERY_WARNING_PCT = 20`, `HUB_TEMP_PORT = 0x60`, `HUB_TEMP_DELTA_DECI_C = 10`, `HUB_VOLTAGE_PORT = 0x3c`, `HUB_VOLTAGE_DELTA_RAW = 10`, `HUB_VOLTAGE_RAW_MAX = 3893`, `HUB_VOLTAGE_SCALE_MV = 9600`, `HUB_BATTERY_CELL_COUNT = 6`, `DRIVE_ACC_TIME_MS = 2000`, `DRIVE_DEC_TIME_MS = 2000`, `STEER_SPEED = 12`, `STEER_MAX_POWER = 75`, `STEER_END_STATE = 127`, and `LWP_USE_PROFILE_BOTH = 0x03`

### Requirement: Low-battery cutoff protection
When effective Hub Battery Level (`getBatteryPct()`) drops below `LOW_BATTERY_CUTOFF_PCT` while connected, `VehicleDriver` SHALL immediately invoke `emergencyStop()`, latch the low-battery cutoff state, and reject drive, steering, calibration, and `resetEmergencyStop()` calls until effective battery recovers to at least `LOW_BATTERY_CUTOFF_PCT` or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a Hub Property `0x06` notification reports battery `9` (`< LOW_BATTERY_CUTOFF_PCT`) before any `0x3c` voltage arrives, OR an idle `0x3c` voltage reading maps below `LOW_BATTERY_CUTOFF_PCT` on the active `batteryType` curve
- **THEN** `emergencyStop()` fires immediately and subsequent `setSpeed()`, `setSteering()`, `runSteeringCalibration()`, and `resetEmergencyStop()` calls reject

#### Scenario: Transient motor load voltage sag does not falsely trip low-battery cutoff
- **WHEN** the vehicle is in `DRIVING` or `CALIBRATING` with healthy idle voltage and a `0x3c` voltage packet dips below the 10% threshold during motor load
- **THEN** the voltage-curve SoC estimate ignores the motor-load sample, `lowBatteryCutoff` remains `false`, and no spurious `emergencyStop()` occurs

#### Scenario: Switching battery chemistry re-evaluates cutoff immediately
- **WHEN** connected in `READY` with idle pack voltage `6800` mV (`~18%` on `alkaline`, `~4%` on `nimh`) and the user switches `batteryType` from `alkaline` to `nimh`
- **THEN** `getBatteryPct()` immediately updates to the `nimh` curve value (`< LOW_BATTERY_CUTOFF_PCT`), `lowBatteryCutoff` latches `true`, and `emergencyStop()` fires

## ADDED Requirements

### Requirement: Chemistry-aware voltage-based battery estimation
`src/core/battery-curves.ts` SHALL export per-cell piecewise-linear LUTs (`BATTERY_CURVES`) for `'alkaline'` (Energizer E91) and `'nimh'` (Energizer NH15-2300) and `estimateBatteryPctFromVoltage(voltageMv, batteryType, cellCount?)` returning integer `0..100`. `VehicleDriver` SHALL smooth idle `0x3c` voltage (`CONNECTING`, `READY`, `EMERGENCY_STOP`) for `getBatteryPct()` (falling back to `0x06` before first `0x3c`), keep `getVoltageMv()` live, and expose raw `0x06` via `getHubBatteryPct()`.

#### Scenario: Piecewise-linear alkaline and NiMH curves produce non-linear datasheet percentages
- **WHEN** `estimateBatteryPctFromVoltage()` is queried for 6× AA packs across key voltages
- **THEN** `alkaline` maps `9000 mV -> 100%`, `7626 mV -> 50%`, `6306 mV -> 10%`, `5400 mV -> 0%`, and `nimh` maps `8640 mV -> 100%`, `7626 mV -> 50%`, `7146 mV -> 10%`, `6000 mV -> 0%`, clamping out-of-range voltages to `0..100`

#### Scenario: Driver exposes curved percentage, live voltage, and raw 0x06 reading independently
- **WHEN** a Hub connected with `batteryType: "alkaline"` sends Hub Property `0x06` = `100` and idle port `0x3c` voltage `7626` mV
- **THEN** `driver.getHubBatteryPct()` returns `100`, `driver.getVoltageMv()` returns `7626` (within ADC quantization), and `driver.getBatteryPct()` returns `50`

#### Scenario: Motor-load voltage samples update raw voltage readout without corrupting rest SoC
- **WHEN** the vehicle transitions to `DRIVING` after establishing an idle voltage of `7800` mV and receives a `0x3c` packet decoding to `6200` mV under load
- **THEN** `driver.getVoltageMv()` reflects `6200` mV while `driver.getBatteryPct()` retains the rest-voltage curve estimate until a new idle reading arrives in `READY` or `EMERGENCY_STOP`

#### Scenario: Driver falls back to Hub 0x06 before first 0x3c voltage arrives
- **WHEN** a Hub completes `connect()` after sending Hub Property `0x06` = `85` without yet sending any `0x3c` voltage packet
- **THEN** `driver.getBatteryPct()` and `driver.getHubBatteryPct()` both return `85` and `driver.getVoltageMv()` returns `null`
