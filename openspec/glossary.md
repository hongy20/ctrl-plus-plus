# Glossary

### Bluetooth & Commands

- **Hub:** Bluetooth-connected LEGO Technic Hub powering motors, built-in orientation sensor, battery telemetry, and status LED.
- **Ordinary command:** Normal outbound hub command sent in FIFO order; during Driving or Calibrating, its `500 ms` send timeout shortens to remaining watchdog time if under `500 ms` remains.
- **Emergency stop command:** Priority safety command that brakes the drive motor and cuts steering power, jumps to the front of the queue, cancels waiting ordinary motor commands, keeps `500 ms` send timeout on an open link, and disconnects Bluetooth immediately on failure.
- **Motor command:** Ordinary outbound command that moves or brakes a motor (drive speed, braking power, or steering position); canceled when emergency stop triggers.
- **Non-motor command:** Ordinary outbound command that does not drive a motor (Hub LED color, hub property queries, telemetry subscriptions); stays queued behind emergency stop instead of canceling.
- **Session-only command:** Temporary hub command whose effect resets on hub power-off; persistent property writes and firmware/memory resets are refused.
- **Link-loss cutoff:** Built-in LEGO hub safety behavior that automatically stops all motors when Bluetooth disconnects; triggered immediately by Ctrl++ on any command timeout or failed emergency stop.

### Operating States & Safety

- **Operating states:** The six enforced states: **Disconnected**, **Connecting**, **Ready**, **Calibrating**, **Driving**, and **Emergency Stop**.
- **Telemetry watchdog:** `1000 ms` active-motion safety timer that expects active-motor feedback (polling as needed). Turns on automatically in Driving (monitoring drive motor) and Calibrating (monitoring steering motor during homing, drive motor during straight-roll trim and speed calibration); fresh monitored-motor feedback resets it; `1000 ms` of silence triggers emergency stop; turns off automatically in Ready, Emergency Stop, or Disconnected.
- **Drive stall (Blocked condition):** Protective check while Driving detecting near-zero measured wheel speed during non-zero target speed past startup grace; brakes drive motor to hold and returns to Ready (not Emergency Stop), flagging a blocked alert until the next drive, brake, emergency stop, or disconnect action.
- **Low-battery cutoff:** Safety latch when reported hub battery drops below `10%`, triggering emergency stop and blocking driving, steering, calibration, and resume until battery recovers to `>= 10%` or the hub disconnects.
- **Progressive braking:** Smooth slowdown ramp (`60%` default intensity) for full stops or partial slowdowns without locking wheels; engages electrical brake hold below `0.05 m/s` and returns to Ready.

### Calibration, Sensors & Profiles

- **Vehicle preset:** Read-only built-in LEGO set baseline (default `42124` Off-Road Buggy) defining motor ports/directions, sensor alignment, stock tire diameter, gear ratio, and max RPM.
- **Hub profile:** Saved per-hub settings (preset, nickname, LED color, tire diameter, speed correction); steering limits are never stored here.
- **Session steering calibration:** Per-connection stop-to-stop mechanical homing plus optional heading-guided straight-roll center trim; required before manual steering or 1-meter speed calibration and resets on every reconnect.
- **Speed correction:** Positive per-hub multiplier (default `1.0`) from the 1-meter speed calibration run (`measured / expected`) aligning commanded speed with real floor travel; resets to `1.0` when tire diameter or vehicle preset changes.
- **Continuous heading:** Unwrapped yaw in degrees from the hub's built-in orientation sensor (IMU), tracking smoothly across `±180°` turns.
- **Diagnostic session recording (trace):** Opt-in timestamped log of commands, hub traffic, state changes, and errors exported as JSON for offline replay (off by default in session; on by default on the bench workspace).
