# Spec Delta

## MODIFIED Requirements

### Requirement: Progressive braking for full stop and partial slowdown
`brake(intensity?, targetSpeedMps = 0)` SHALL reject targets opposing motion or exceeding `max(|current|, |commanded|)`, supersede active ramps (`{ completed: false }`), and resolve `{ completed: true }`. Targets `< HOLD_BRAKE_SPEED_MPS` SHALL stop (`StartPower(drivePort, 127)`, `READY`), immediately if `|current| < HOLD_BRAKE_SPEED_MPS`; else clamp to `current` or ramp (`BRAKE_TICK_HZ`, `intensity * BRAKE_MAX_DECEL_MPS2`) omitting duplicate speed packets.

#### Scenario: Full progressive brake engages electrical brake near zero
- **WHEN** `brake()` is called while driving at `1.0` m/s
- **THEN** speed ramps down at `BRAKE_TICK_HZ` along `intensity * BRAKE_MAX_DECEL_MPS2`, sends electrical brake `StartPower(drivePort, 127)` once below `HOLD_BRAKE_SPEED_MPS`, transitions to `READY`, and resolves `{ completed: true }`

#### Scenario: Partial target brake slows smoothly without locking wheels
- **WHEN** `brake(0.6, 0.4)` is called while driving at `1.0` m/s
- **THEN** speed ramps down to `0.4` m/s, remains in `DRIVING` without sending electrical brake `StartPower(127)`, and resolves `{ completed: true }`

#### Scenario: Partial brake while accelerating clamps safely without accelerating
- **WHEN** active commanded speed is `1.0` m/s while live `currentSpeedMps` is `0.2` m/s and `brake(0.6, 0.8)` is called
- **THEN** the call is accepted (not rejected), clamps commanded speed to `0.2` m/s without accelerating (or engages electrical brake / `READY` if `|current| < HOLD_BRAKE_SPEED_MPS`), and resolves `{ completed: true }`

#### Scenario: Partial brake target below HOLD_BRAKE_SPEED_MPS snaps cleanly to full stop
- **WHEN** cruising at `0.065` m/s and `brake(undefined, 0.032)` is called (`|targetSpeedMps| < HOLD_BRAKE_SPEED_MPS`)
- **THEN** the ramp proceeds to a full stop, sends `StartPower(drivePort, 127)`, transitions to `READY`, and resolves `{ completed: true }` without leaving the motor at a sub-threshold crawl speed

#### Scenario: Progressive brake deduplicates identical consecutive LWP speed commands
- **WHEN** two consecutive brake ramp ticks map to the same integer LWP speed percentage
- **THEN** only one `StartSpeed` packet is transmitted for that percentage while `commandedSpeedMps` still updates

#### Scenario: Brake rejects targets that accelerate or reverse direction
- **WHEN** driving at `1.0` m/s and `brake(0.6, 2.0)` or `brake(0.6, -0.5)` is called
- **THEN** `brake()` rejects without changing target speed or sending motor commands

#### Scenario: Superseded brake ramp resolves incomplete
- **WHEN** an active `brake(0.6, 0.4)` ramp is superseded by a newer `brake()`, `setSpeed(0.8)`, or `emergencyStop()` before reaching `0.4` m/s
- **THEN** the interrupted `brake()` promise resolves `{ completed: false }` rather than `{ completed: true }`
