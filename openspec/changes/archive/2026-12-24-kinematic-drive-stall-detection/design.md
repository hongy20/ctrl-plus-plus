# Design

## Context

See `proposal.md` (Why) for problem motivation (GitHub Issue #58). Currently, `DriveStallMonitor` (`src/driver/drive-stall.ts`) only checks whether `Math.abs(sample.measuredSpeedMps) < DRIVE_STALL_SPEED_MPS` (`0.03 m/s`) across `DRIVE_STALL_WINDOW_MS` (`400 ms`) after a fixed `DRIVE_STALL_GRACE_MS` (`2000 ms`, equal to `DRIVE_ACC_TIME_MS`). On the `42124` Off-Road Buggy (`driveGearRatio = 28 / 36`, open rear differential, soft coil suspension, knobby tires on a flat floor):

- Blocking the chassis while the differential spins one or both wheels leaves encoder speed well above `0.03 m/s`, so encoder-only detection never fires.
- Real `42124` traces clear `0.03 m/s` in `~500 ms` and reach `0.25–0.63 m/s` within `0.7–1.1 s`, leaving over a second of blind time during the remainder of the fixed `2000 ms` grace period.
- Galilean invariance rules out naive long-term integration (`∫ a dt`) of the accelerometer: `1°`–`2°` of pitch quantization or suspension squat leaks `~0.17–0.34 m/s²` of gravity into the forward axis, and knobby tires vibrate the chassis during flat-floor burnout similarly to rolling.
- `VehicleDriver` already discovers and subscribes on demand to the Technic Hub `88012` orientation port (`0x63`, `IOTypeID = 0x003B`) during `DRIVING` and `CALIBRATING` with `120 ms` quiet-interval keepalive polling (`src/driver/vehicle-driver.ts`). `decodeLwpMessage` (`src/lwp/codec.ts`) already decodes 6-byte `0x45` notifications into `int16Tuple: [a0, a1, a2]`.
- Existing unit and integration tests using `MockHubAdapter` do not emit `0x61` or `0x63` packets during basic `setSpeed` stall tests, so kinematic slip checks must degrade gracefully when IMU streams are absent.

## Goals / Non-Goals

**Goals:**
- Detect flat-floor blockages on the `42124` across all primary failure modes: turning into an obstacle (forward or reverse), angled wall blockage (forward or reverse, manual steering or `HeadingHold` counter-steer), pinned straight launch against a wall, and straight-on wall collision with continued wheel spin.
- Cut post-launch lockup detection delay by ending startup/reversal grace once active wheel speed is reached in the commanded direction.
- Reject false positives from driving over low floor thresholds (door frames) with `150–250 ms` slip or biphasic decel/re-accel impulses.
- Add zero idle BLE streaming in `READY` or `CALIBRATING`, send strictly session-only LWP commands (`0x21`, `0x41`), and preserve backwards-compatible encoder-only fallback when IMU data is missing or stale.
- Preserve existing `activeUTurn === null` suppression and existing `Blocked: drive stalled` protective-stop semantics (ordinary-priority `StartPower 127` drive hold, `READY` transition, steering unchanged).

**Non-Goals:**
- High-centered wheel-lift / wheels-in-air detection (out of scope for flat-floor operation; no `0x3b` motor-current load check).
- Changing `UTurnController` leg-stall logic (autonomous U-turns continue to manage their own wall-stall leg switches).
- Persisting any hub properties or firmware calibration.

## Decisions

### 1. Technic Hub `88012` Body Frame & `VehicleProfile` Alignment
- **Protocol scaling:** LWP `0x003B` (`HUB_IMU_ORIENTATION_PORT = 0x63`, mode `0`) emits `[rawYaw, rawPitch, rawRoll]` in integer degrees (`int16`). LWP `0x0039` (`HUB_IMU_ACCEL_PORT = 0x61`, mode `0`) emits `[rawAx, rawAy, rawAz]` (`int16`) where `4096` raw LSB = `1000 mG` = `1 g` = `9.80665 m/s²` (matching `node-poweredup`'s `TechnicMediumHubAccelerometerSensor`).
- **Observed `42124` mounting:** In the right-handed hub body frame `[+X forward, +Y left, +Z up]`, rest `rawPitch ≈ +7°` (nose-down tilt about `+Y` projects `-g * sin(pitch)` onto `+X`), `rawRoll ≈ 0°`, and reverse launch squat shifts `rawPitch` `+7° -> +11°`.
- **Catalog metadata (`src/core/contracts.ts`, `src/core/catalog.ts`):** Extend `VehicleProfile` with:
  - `imuForwardAxis: ImuAxis` (`0` on `42124`)
  - `imuForwardPolarity: MotorPolarity` (`1` on `42124`)
  - `imuPitchAxis: ImuAxis` (`1` on `42124`)
  - `imuPitchPolarity: MotorPolarity` (`1` on `42124`)
  Adding explicit preset fields follows the existing `imuYawAxis` / `imuYawPolarity` convention and avoids fragile runtime axis guessing.
- **Tilt-compensated longitudinal linear acceleration (`m/s²`):** Given fresh `rawAccel` and fresh `rawOrientation` (both `< 300 ms` old):
  - `aFwdG = (rawAccel[imuForwardAxis] / 4096) * imuForwardPolarity`
  - `gFwdG = -Math.sin((rawOrientation[imuPitchAxis] * imuPitchPolarity * Math.PI) / 180)`
  - `aLinearMps2 = (aFwdG - gFwdG) * 9.80665 - biasMps2`
  - `biasMps2` is initialized and slowly EMA-updated only when near standstill or steady unaccelerated cruise (`|Δv_enc/Δt| < 0.15 m/s²` and raw acceleration change is quiet) to cancel `1°` pitch quantization (`~0.17 m/s²`) and residual floor slope.
- *Alternative considered:* Self-calibrating horizontal projection from a resting gravity vector without catalog fields. Rejected because it breaks if the hub starts on a slight slope or reconnects mid-motion, and still cannot determine forward sign without an assumption or preset field.

### 2. On-Demand `0x61` Accelerometer Subscription Lifecycle
- **Passive discovery (`src/driver/telemetry.ts`):** Record `HUB_IMU_ACCEL_IO_TYPE_ID = 0x0039` on `0x04` Attached I/O (default fallback port `0x61`, cleared on detach). Decode 6-byte `0x45` frames on the accelerometer port into `ImuAccelTelemetry { portId, rawAxes, accelMps2Tuple, updatedAt }` only when `!options?.ignoreAccel`.
- **Driving-only subscription (`src/driver/vehicle-driver.ts`):**
  - Subscribe (`encodePortInputFormatSetup(accelPort, 0x00, HUB_IMU_ACCEL_DELTA_RAW, true)` with `HUB_IMU_ACCEL_DELTA_RAW = 40` ≈ `10 mG`, followed by one immediate `encodePortValueRequest(accelPort)` and a `120 ms` quiet-interval keepalive poll) strictly when entering/in `DRIVING` with `this.activeUTurn === null`.
  - Unsubscribe (`enabled = false`) and call `telemetry.clearAccel()` on `READY`, `CALIBRATING`, `EMERGENCY_STOP`, or `DISCONNECTED` (and when an autonomous U-turn starts).
  - Do not mix `0x61` into `ignoreImu` or `telemetry.getImuOrientationPort()`; keep orientation (`0x63`) and accelerometer (`0x61`) subscription state tracked independently so existing `0x63`-only assertions and `CALIBRATING` distance-cal flows are untouched.
- **No-sensor safety:** Exclude the accelerometer port from the motor-telemetry branch in `VehicleDriver.handleInboundPacket` (just like `HUB_TEMP_PORT`, `HUB_VOLTAGE_PORT`, and the orientation port) so it never feeds motor watchdogs or `TelemetryStore.ports`.

### 3. Three-Pillar Kinematic Consistency in `DriveStallMonitor`
Extend `DriveStallSample` with optional sensor inputs (`actualSteerNorm`, `headingDeg`, `headingUpdatedAtMs`, `orientationRawAxes`, `accelMps2Tuple`, `accelUpdatedAtMs`) and return a structured result `DriveStallReason | null` (where `DriveStallReason = 'encoder_lock' | 'turn_slip' | 'launch_slip' | 'impact_slip'`), keeping a clean boolean helper or updating the single caller in `VehicleDriver`.

- **Pillar 1 — Early-Armed Encoder Lockup (`encoder_lock`):**
  - Keep `DRIVE_STALL_SPEED_MPS = 0.03 m/s`, `DRIVE_STALL_WINDOW_MS = 400 ms`, `DRIVE_STALL_GRACE_MS = 2000 ms`, `maxFrameGapMs = IDLE_ZERO_TIMEOUT_MS = 300 ms`.
  - Clear startup/reversal grace early as soon as `Math.sign(measuredSpeedMps) === Math.sign(commandedSpeedMps)` and `Math.abs(measuredSpeedMps) >= DRIVE_STALL_ACTIVE_SPEED_MPS` (`0.08 m/s`). Standstill zero-speed starts still enjoy the full `2000 ms` grace period.
  - Preserves all existing `drive-stall.test.ts` expectations for standstill grace and `300 ms` gap resets.

- **Pillar 2 — Turning / Angled-Wall Rotational Slip (`turn_slip`):**
  - Covers both manual turns (fwd/rev, left/right) and `HeadingHold` counter-steering after an angled wall deflects heading.
  - Gate on: grace cleared (or active speed reached), `Math.sign(measuredSpeedMps) === Math.sign(commandedSpeedMps)`, `|measuredSpeedMps| >= DRIVE_SLIP_MIN_SPEED_MPS` (`0.15 m/s`), `sessionSteering !== null` with measured `0x01` angle normalized to `|actualSteerNorm| >= DRIVE_TURN_SLIP_MIN_STEER_NORM` (`0.22`), and fresh `0x63` heading (`frameAtMs - headingUpdatedAtMs < 300 ms`).
  - Expected turn direction: `expectedYawSign = Math.sign(measuredSpeedMps) * Math.sign(actualSteerNorm)`. Confirmed from real `42124` reverse trace: `+v * +steer` turns CW (`+headingDeg`); `-v * +steer` turns CCW (`-headingDeg`).
  - Track window start (`turnWindowStartMs`, `turnWindowStartHeadingDeg`) and integrate `expectedYawDeg += DRIVE_TURN_YAW_GAIN_DEG_PER_M * |measuredSpeedMps| * |actualSteerNorm| * dtSec` (`DRIVE_TURN_YAW_GAIN_DEG_PER_M = 80 °/m`) vs signed progress `actualYawDeg = (headingDeg - turnWindowStartHeadingDeg) * expectedYawSign`.
  - Reset window if steer sign flips, `|actualSteerNorm| < 0.22`, `|measuredSpeedMps| < 0.15 m/s`, frame gap `>= 300 ms`, heading goes stale, or `expectedYawDeg >= 4°` with `actualYawDeg >= 0.25 * expectedYawDeg` (healthy turn progress resets the rolling check).
  - Trip `turn_slip` when elapsed window `>= DRIVE_TURN_SLIP_WINDOW_MS` (`700 ms`), `expectedYawDeg >= 6.0°`, and `actualYawDeg < 0.25 * expectedYawDeg`.
  - *Door-frame tolerance:* A `150–250 ms` momentary slip over a door frame resets long before `700 ms`.

- **Pillar 3 — Longitudinal Accelerometer Slip (`launch_slip` / `impact_slip`):**
  - Requires fresh `0x61` accel (`< 300 ms`), fresh `0x63` tilt (`< 300 ms`), and `Math.sign(measuredSpeedMps) === Math.sign(commandedSpeedMps)`.
  - **3a. Pinned launch slip (`launch_slip`):** When a command starts from standstill (`|v_enc| < 0.05 m/s`) or reverses direction, enter `launchPending`. Once `|v_enc| >= 0.20 m/s`, integrate travel-direction linear acceleration `ΔvImu += travelSign * aLinearMps2 * dtSec` over up to `DRIVE_LAUNCH_SLIP_WINDOW_MS = 750 ms` (hard cap `1500 ms` from command start).
    - As soon as `ΔvImu >= Math.max(0.06, 0.25 * |v_enc|)` (or `|headingDelta| >= 5°` indicating chassis pivoted freely), clear `launchPending` and mark `launchConfirmedMoving = true` so steady-state constant-velocity cruise (`aLinear ≈ 0`) never triggers `launch_slip`.
    - If `|v_enc|` stays `>= 0.20 m/s` for the full `750 ms` window with `ΔvImu < Math.max(0.06, 0.25 * |v_enc|)`, trip `launch_slip`.
  - **3b. Head-on impact burnout (`impact_slip`):** Once moving (`|v_enc| >= 0.20 m/s`), maintain a `350 ms` sliding buffer of travel-direction `ΔvImu350`.
    - Latch impact (`impactLatchedAtMs = frameAtMs`, `impactLossMps = -ΔvImu350`) when opposing deceleration causes `-ΔvImu350 >= Math.max(0.14, 0.45 * |v_enc|)`.
    - Over `DRIVE_IMPACT_CONFIRM_MS = 450 ms`, integrate post-impact recovery `ΔvPost += travelSign * aLinearMps2 * dtSec`.
    - Cancel the latch cleanly if `|v_enc|` drops below `0.15 m/s` (wheels slowed/stopped; Pillar 1 handles true lockup) or if `ΔvPost >= 0.5 * impactLossMps` (climb-over re-acceleration after a door frame!).
    - If wheels remain spinning (`|v_enc| >= 0.15 m/s`) and unrecovered loss (`impactLossMps - ΔvPost >= 0.12 m/s`) persists across `450 ms`, trip `impact_slip`.

### 4. Diagnostics & Protective Stop
- `VehicleDriver.handleDriveStall(measuredSpeedMps, reason)` appends the `reason` (`encoder_lock`, `turn_slip`, `launch_slip`, `impact_slip`) to the `drive:stall` diagnostic log detail string (e.g., `Blocked: drive stalled (reason=turn_slip, cmd=..., measured=...)`).
- Keeps existing ordinary-priority drive brake hold (`StartPower 127`), `READY` transition, unchanged steering target, and `Blocked: drive stalled` UI alert.

### 5. Planned Constants (`src/core/constants.ts`)
- `HUB_IMU_ACCEL_PORT = 0x61`, `HUB_IMU_ACCEL_IO_TYPE_ID = 0x0039`, `HUB_IMU_ACCEL_DELTA_RAW = 40`, `HUB_IMU_ACCEL_LSB_PER_G = 4096`, `STANDARD_GRAVITY_MPS2 = 9.80665`
- `DRIVE_STALL_ACTIVE_SPEED_MPS = 0.08`
- `DRIVE_SLIP_MIN_SPEED_MPS = 0.15`
- `DRIVE_TURN_SLIP_MIN_STEER_NORM = 0.22`, `DRIVE_TURN_SLIP_WINDOW_MS = 700`, `DRIVE_TURN_YAW_GAIN_DEG_PER_M = 80`, `DRIVE_TURN_MIN_EXPECTED_YAW_DEG = 6`, `DRIVE_TURN_RESET_EXPECTED_YAW_DEG = 4`, `DRIVE_TURN_PROGRESS_RATIO = 0.25`
- `DRIVE_LAUNCH_SLIP_SPEED_MPS = 0.2`, `DRIVE_LAUNCH_SLIP_WINDOW_MS = 750`, `DRIVE_LAUNCH_SLIP_MAX_MS = 1500`, `DRIVE_LAUNCH_MIN_DV_MPS = 0.06`, `DRIVE_LAUNCH_DV_RATIO = 0.25`
- `DRIVE_IMPACT_WINDOW_MS = 350`, `DRIVE_IMPACT_CONFIRM_MS = 450`, `DRIVE_IMPACT_MIN_LOSS_MPS = 0.14`, `DRIVE_IMPACT_LOSS_RATIO = 0.45`, `DRIVE_IMPACT_UNRECOVERED_MIN_MPS = 0.12`, `DRIVE_IMPACT_RECOVERY_RATIO = 0.5`

## Risks / Trade-offs

- **Suspension squat & `1°` orientation pitch quantization** → Mitigated by `0x63` pitch gravity compensation, steady-state bias EMA, and bounded `<= 750 ms` integration windows; launch slip latches off once initial chassis acceleration matches wheel spin-up.
- **False positive on door frames or rough joints** → Mitigated by `700 ms` turning slip window (`>> 150–250 ms` bump) and biphasic decel+reaccel cancellation across the `450 ms` post-impact window.
- **Extra BLE bandwidth during driving** → Mitigated by `HUB_IMU_ACCEL_DELTA_RAW = 40` (`~10 mG`), `120 ms` quiet-interval keepalive only when silent, and strict Driving-only (outside U-turn) subscription.
- **Hardware threshold tuning** → Exact numerical thresholds (`80 °/m`, `0.22`, `700 ms`, `0.14 m/s`, `450 ms`) are isolated in `src/core/constants.ts` and validated against recorded `42124` bench traces before archiving (see `tasks.md` 3.4).
- **Backwards compatibility with tests and hubs lacking `0x61`/`0x63`** → All slip checks require fresh IMU frames (`< 300 ms`); missing or stale streams degrade cleanly to Pillar 1 (`encoder_lock`).
