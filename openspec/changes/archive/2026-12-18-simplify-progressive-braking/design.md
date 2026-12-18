# Design

## Context

`BrakeController.brake(intensity, targetSpeedMps, ctx)` in `src/driver/braking.ts` computes:

```
duration = max(BRAKE_MIN_DURATION_MS, BRAKE_FULL_STOP_DURATION_MS × dropRatio × DEFAULT_BRAKE_INTENSITY / intensity)
```

Intensity only changes the ramp length. At the default it has no effect. The bench (`src/bench/BenchApp.tsx`) calls `brake(undefined, speedMps * 0.5)` and `brake(undefined, 0)`.

## Goals / Non-Goals

**Goals:**
- Define a brake by its mode alone: full stop or one `20%` step.
- Use one fixed `800 ms` ease-out ramp for every brake.
- Keep the existing safety behavior: hold below `0.05 m/s`, clamp without speeding up, skip duplicate steps, report interruptions.

**Non-Goals:**
- Changing the ease-out curve shape or tick rate (`BRAKE_TICK_HZ`).
- Changing emergency stop, drive stall, or heading hold behavior.

## Decisions

1. **API: `brake(mode: 'full' | 'step')`.**
   The caller no longer chooses a target speed, so the driver owns the step size. Callers cannot request a target that speeds up or reverses, so those rejections go away.

2. **Step reference: the current target speed.**
   `stepTarget = sign(target) × max(0, |target| − BRAKE_TAP_STEP_RATIO × getMaxSpeedMps())`.
   Stepping from the target (not live speed) matches the cockpit spec ("step target speed toward zero by `20%`"). While cruising they are equal. While accelerating, the existing clamp keeps the car at live speed instead of speeding up.
   - *Alternative:* step from live speed. Rejected: during startup, live speed is near zero, so every tap would become a full stop.

3. **Snap to full stop.** If `|stepTarget| < HOLD_BRAKE_SPEED_MPS` (`0.05 m/s`), the step runs as a full stop with brake hold and enters Ready. This reuses the current `isFullStopTarget` path.

4. **Fixed `800 ms` ramp.** `durationMs = BRAKE_FULL_STOP_DURATION_MS` for both modes. Remove `BRAKE_MIN_DURATION_MS` and `DEFAULT_BRAKE_INTENSITY`. A step therefore decelerates more gently than a full stop over the same time.

5. **Step while stationary.** A `step` when the car is below `0.05 m/s` behaves like `full`: it engages brake hold and stays in Ready. The current "cannot apply non-zero partial brake target while stationary" error goes away.

## Risks / Trade-offs

- **API break:** `session.drive.brake(intensity?, targetSpeedMps?)` callers must change. Only the bench calls it today. The `mobile-cockpit-ui` change has not implemented its Brake button yet.
- **Slower small steps:** a `20%` step now takes `800 ms` instead of about `160 ms`. This is intended, for smooth teleop.
