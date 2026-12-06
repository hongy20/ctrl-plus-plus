# Spec Delta

## MODIFIED Requirements

### Requirement: Control and safety tuning constants
The driver SHALL export canonical braking, watchdog, low-battery, speed deadband (`SPEED_ZERO_DEADBAND_MPS`), Hub telemetry (`HUB_TEMP_PORT`, `HUB_VOLTAGE_PORT`), drive ramp (`DRIVE_ACC_TIME_MS`, `DRIVE_DEC_TIME_MS`), and steering tuning constants (`STEER_SPEED`, `STEER_MAX_POWER`, `STEER_END_STATE`, `LWP_USE_PROFILE_BOTH`).

#### Scenario: Control and safety constants are exported by name
- **WHEN** consumer modules or unit tests import driver control and safety constants
- **THEN** `src/core/constants.ts` exports `BRAKE_TICK_HZ = 20`, `BRAKE_MAX_DECEL_MPS2 = 0.8`, `HOLD_BRAKE_SPEED_MPS = 0.05`, `SPEED_ZERO_DEADBAND_MPS = 0.01`, `WATCHDOG_TIMEOUT_MS = 1000`, `WATCHDOG_POLL_HZ = 5`, `LOW_BATTERY_CUTOFF_PCT = 10`, `LOW_BATTERY_WARNING_PCT = 20`, `HUB_TEMP_PORT = 0x60`, `HUB_TEMP_DELTA_DECI_C = 10`, `HUB_VOLTAGE_PORT = 0x3c`, `HUB_VOLTAGE_DELTA_RAW = 40`, `HUB_VOLTAGE_RAW_MAX = 3893`, `HUB_VOLTAGE_SCALE_MV = 9600`, `DRIVE_ACC_TIME_MS = 2000`, `DRIVE_DEC_TIME_MS = 2000`, `STEER_SPEED = 12`, `STEER_MAX_POWER = 75`, `STEER_END_STATE = 127`, and `LWP_USE_PROFILE_BOTH = 0x03`
