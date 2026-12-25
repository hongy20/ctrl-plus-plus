# Glossary

### Bluetooth & Commands

- **Hub:** Bluetooth-connected LEGO Technic Hub powering motors, built-in orientation and accelerometer sensors, battery telemetry, and status LED.
- **Ordinary command:** Normal outbound hub command sent in first-in, first-out order.
- **Emergency stop command:** High-priority safety command that brakes the drive motor and cuts steering power, moves to the front of the queue, and cancels waiting ordinary motor commands.
- **Motor command:** Ordinary outbound command that moves or brakes a motor (drive speed, braking power, or steering position); canceled when emergency stop triggers.
- **Non-motor command:** Ordinary outbound command that does not drive a motor (Hub LED color, hub property queries, telemetry subscriptions); stays queued behind emergency stop instead of canceling.
- **Session-only command:** Temporary hub command whose effect resets on hub power-off.
- **Link-loss cutoff:** Built-in LEGO hub safety behavior that automatically stops all motors when Bluetooth disconnects.

### Operating States & Safety

- **Operating states:** The six enforced states: **Disconnected**, **Connecting**, **Ready**, **Calibrating**, **Driving**, and **Emergency Stop**.
- **Telemetry watchdog:** Active-motion safety timer that monitors the active motor (polling as needed). It turns on automatically in Driving and Calibrating, and turns off in Ready, Emergency Stop, or Disconnected. In Driving, it watches the drive motor. In Calibrating, it watches both motors during rolling homing, and the drive motor during homing return passes, pre-drive straight-tracking trim, and the 1-meter distance calibration drive. Each new motor update restarts the timer. If updates stop and the timer runs out, it triggers an emergency stop.
- **Drive stall (Blocked condition):** A protective check while Driving. It detects a stall when the target speed is non-zero and measured wheel speed stays near zero past a short startup or reversal grace period. That grace period ends early once the wheels reach active travel speed in the target direction. Outside an autonomous U-turn, it also detects wheel slip when hub motion sensors show the vehicle is blocked even while wheels spin: sustained lack of expected heading rotation while steered, a pinned launch without chassis acceleration, or sharp collision deceleration without speed recovery. Brief bumps that recover motion, such as door frames, do not trigger a stall. When motion sensor updates are unavailable or stale, near-zero wheel-speed detection remains active. On a stall, the system brakes and holds the drive motor, leaves steering unchanged, and returns to Ready. It does not trigger an emergency stop. A Blocked alert stays on until the next drive command, brake command, emergency stop, or disconnect.
- **Low-battery cutoff:** Safety latch when effective hub battery (chemistry-curved idle-voltage estimate, or raw hub battery before voltage arrives) drops below `10%`, triggering emergency stop and blocking driving, steering, calibration, and resume until effective battery recovers to `>= 10%` or the hub disconnects.
- **Progressive braking:** Smooth braking in one of two modes. A full brake stops the car. A brake step lowers the target speed by `20%` of max speed, in the same direction of travel. Both follow an ease-out curve over `800 ms`: speed drops most sharply at first, then tapers. If a step would end below `0.05 m/s`, it becomes a full stop. A full stop engages the electrical brake hold and returns to Ready. A step that ends above `0.05 m/s` stays in Driving without locking the wheels.
- **Parked steering release & steering target hold:** In Ready, after a manual turn or post-stop recentering settles (`250 ms` quiet window ignoring `±1°` chatter, or `1500 ms` fallback), steering releases active hold to silent passive braking while remembering the target angle. In Driving (outside heading hold), if wheels stall more than `1°` off that remembered target, the system re-sends the target (at most once per `150 ms`) without interrupting active movement.
- **Autonomous U-turn:** Closed-loop `180°` maneuver started from Ready using calibrated steering, wheel travel distance, and live heading. Alternates full-lock forward and reverse legs (switching on `0.6 m` travel, `6 s` timeout, or wall stall) until turning `172°`, aborts on trapped corridors or `7` legs, and yields immediately to any manual command or safety event.

### Calibration, Sensors & Profiles

- **Vehicle preset:** Read-only built-in LEGO set baseline (default `42124` Off-Road Buggy) defining motor ports/directions, sensor alignment, stock tire diameter, gear ratio, and max RPM.
- **Hub profile:** Saved per-hub settings (preset, nickname, LED color, battery chemistry, tire diameter, distance correction); steering limits are never stored here.
- **Battery chemistry & curved battery estimate:** Selected 6-cell AA cell type (`alkaline` or `nimh`) saved per hub profile. Converts smoothed idle pack voltage into a `0%`–`100%` battery estimate while ignoring motor-load voltage sag; falls back to raw hub battery before the first idle voltage arrives.
- **Session steering calibration:** Per-connection rolling stop-to-stop mechanical homing with reverse-to-start returns and midpoint centering; initializes straight steering intention, is required before manual steering or 1-meter distance calibration (which may refine the session center via pre-drive orientation trim), and resets on every reconnect.
- **Distance correction:** Positive per-hub multiplier (default `1.0`, persisted as `kCal`) aligning commanded travel and speed with real floor distance (`measured / expected`). Resets to `1.0` when a 1-meter distance calibration drive completes, or when tire diameter or vehicle preset changes. Can be adjusted and saved in browser storage at any time without hub commands.
- **Continuous heading:** Unwrapped yaw in degrees from the hub's built-in orientation sensor (IMU, which fuses its gyroscope and accelerometer), tracking smoothly across `±180°` turns.
- **Heading hold:** Session-scoped closed-loop steering assist using continuous heading to keep a straight course when steering intention is straight during driving or the 1-meter distance calibration drive (disengaged during pre-drive straight-tracking trim).
- **Diagnostic session recording (trace):** Opt-in timestamped log of commands, hub traffic, state changes, and errors exported as JSON for offline replay (off by default in session; on by default on the bench workspace).

### Motion & Teleop Controls

- **Flat baseline:** Captured resting phone posture used as the `0°` neutral reference for relative sideways steering tilt and downward/upward pointing pitch.
- **Stop-latch:** Safety state engaged when opposing pitch deceleration brings simulated speed to `0%`, blocking further downward or upward pointing commands until pitch returns inside the flat deadzone band.
