# Design

## Context

Empirical `42124` (`TechnicHub 88012`, `88013` L-motor, `8.55 V`) bench traces across multiple braking runs established two baseline behaviors (see `proposal.md` for motivation):
- LWP `StartSpeed` tracks actual motor speed linearly at `~15 deg/s per %` (`100% ≈ 1500 deg/s = 250 RPM ≈ 0.402 m/s`, `50% ≈ 780 deg/s`, `34% ≈ 500 deg/s`, `16% ≈ 230–245 deg/s`, `11% ≈ 160 deg/s`, `5% ≈ 72 deg/s`), whereas the catalog value `motorMaxRpm: 380` implies `2280 deg/s` (`0.6106 m/s`).
- `BrakeController` steps magnitude down in m/s at `BRAKE_TICK_HZ` (`20 Hz`, `decelStep = intensity * 0.8 / 20 = 0.024 m/s` per tick at default `0.6` intensity) and delegates speed packets to `VehicleDriver` (`useProfile = 0`).
- Because `mapMpsToSpeedPct` previously divided actual measured speed (`~0.40 m/s`) by inflated `maxSpeedMps` (`0.6106 m/s`), the first tick dropped LWP speed by ~35–55%, occasionally emitted duplicate integer `%` steps (`+16%` twice), and allowed partial targets below `HOLD_BRAKE_SPEED_MPS` (`0.05 m/s`, e.g., `5%`) where Hub PID stiction stalled the wheel briefly before surging back up.

## Goals / Non-Goals

**Goals:**
- Align `42124` `motorMaxRpm` with real `88013` L-motor `StartSpeed` throughput so `50%` partial braking drops from ~`100% → 50% → 25%` smoothly (~`6%/tick` at default `0.6` intensity) without a first-tick command cliff.
- Ensure any brake request targeting `< HOLD_BRAKE_SPEED_MPS` finishes cleanly with electrical brake (`StartPower(drivePort, 127)`) and `READY`, eliminating sub-threshold PID stiction stalls.
- Avoid redundant consecutive `StartSpeed` GATT writes at low decel intensities when two ticks round to the same integer `%`.

**Non-Goals:**
- Voltage-adaptive or dynamic `motorMaxRpm` estimation (adds estimator complexity without addressing the fixed ~1.52× catalog mismatch).
- Changing `useProfile` from `0` during `BRAKE_TICK_HZ` progressive braking (keeping `DRIVE_DEC_TIME_MS = 2000` disabled during active brake ticks ensures high-intensity braking is not throttled by the Hub's 2 s ramp).

## Decisions

1. **Set `42124` `motorMaxRpm = 250` in `src/core/catalog.ts`.**
   - `250 RPM` (`1500 deg/s`, `0.402 m/s` at `71.6 mm` tire and `28 / 12` gear ratio) matches measured `42124` steady-state speeds across `5%–100%` within a few percent.
   - *Alternative considered*: Ramping from `commandedSpeedMps` instead of fixing `motorMaxRpm`. Rejected because starting a brake while still accelerating (`live < commanded`) would hold or stall braking before reaching actual wheel speed, and `Partial Brake (50%)` targets (`speedMps * 0.5`) would still mis-scale against `380 RPM`.

2. **Snap sub-`HOLD_BRAKE_SPEED_MPS` partial targets to full stop in `BrakeController.brake()`.**
   - After existing stationary, direction-sign, and upper-bound checks on the caller's `targetSpeedMps`, normalize `const effectiveTargetMag = Math.abs(targetSpeedMps) < HOLD_BRAKE_SPEED_MPS ? 0 : Math.abs(targetSpeedMps)`.
   - When `effectiveTargetMag === 0` and `|liveSpeedMps| < HOLD_BRAKE_SPEED_MPS`, the early-return path immediately calls `sendBrakeHold()` and `onStopped()` (`READY`) without waiting a 50 ms tick; otherwise it ramps cleanly to `< HOLD_BRAKE_SPEED_MPS` and engages electrical brake `127`.
   - *Alternative considered*: Enforcing a minimum non-zero LWP floor on partial brakes. Rejected because `HOLD_BRAKE_SPEED_MPS` (`0.05 m/s`) already defines the minimum controllable rolling speed (`~12%` at `250 RPM`) across the driver spec.

3. **Deduplicate consecutive identical integer `speedPct` commands per brake ramp in `VehicleDriver.brake()`.**
   - Track `let lastSentSpeedPct: number | null = null` inside `VehicleDriver.brake()`'s `sendDriveSpeed` closure: update `this.commandedSpeedMps = mps` and `DRIVING` transition logic as before, and skip `sendOrdinary(encodeStartSpeed(...))` when `speedPct === lastSentSpeedPct`.
   - Keeping `BrakeController` purely in `m/s` avoids coupling protocol integer quantization into `braking.ts` and makes each brake invocation clean-slate (`lastSentSpeedPct = null`).

## Risks / Trade-offs

- [Lower theoretical `maxSpeedMps` (`0.611 → 0.402 m/s`) changes `getMaxSpeedMps()` and bench speed display scaling] → `0.402 m/s` reflects actual `42124` stock hardware speed; `kCal` remains valid because `computeSpeedCalTargetDeg` and `computeTheoreticalMeters` depend only on `tireDiameterMm` and `driveGearRatio`, not `motorMaxRpm`.
- [A caller requesting `brake(intensity, 0.03)` receives full stop (`READY`) rather than continuous `0.03 m/s` crawl] → Matches `HOLD_BRAKE_SPEED_MPS = 0.05 m/s` minimum rolling threshold and avoids Hub PID stiction surge; documented in `specs/vehicle-driver/spec.md`.
