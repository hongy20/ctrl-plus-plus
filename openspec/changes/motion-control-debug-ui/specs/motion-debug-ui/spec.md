# Spec Delta

## Purpose

Provides a standalone motion sandbox on mobile phones to test portrait orientation lock, combined tilt steering and pitch rate simulation, stop-latch behavior, and live gesture tuning without controlling a physical vehicle.

## ADDED Requirements

### Requirement: Motion session lifecycle, portrait orientation lock, and flat baseline capture
Starting a motion session from a user tap SHALL request motion-sensor permission when needed, enter fullscreen when supported, attempt to lock upright portrait, and capture the first valid orientation as the flat baseline. `Set Flat Here` SHALL update the flat baseline without changing simulated speed. `Zero Speed` SHALL reset speed to `0%` and clear stop-latch. Stopping or leaving the workspace SHALL stop simulation and release sensors, portrait lock, and fullscreen.

#### Scenario: Starting a motion session locks upright portrait and captures initial flat posture
- **WHEN** the user taps Start Motion in a browser that supports fullscreen, portrait orientation lock, and motion sensors.
- **THEN** the workspace enters fullscreen, locks the screen to upright portrait, shows locked status, captures the first valid reading as the flat baseline, and starts simulating at `0%` speed and `0%` steering.

#### Scenario: Unsupported fullscreen or portrait lock falls back cleanly with unlocked status
- **WHEN** the user taps Start Motion in a browser that does not support or rejects fullscreen or portrait orientation lock.
- **THEN** the motion session still starts using live orientation readings and displays an unlocked orientation status instead of failing.

#### Scenario: Denied motion permission or missing motion sensors shows error status without running simulation
- **WHEN** the user denies motion-sensor permission or the device has no motion orientation support.
- **THEN** the workspace shows a clear sensor error status and does not start the motion simulation.

#### Scenario: Set Flat Here re-centers neutral posture without resetting simulated speed
- **WHEN** the motion session holds a non-zero simulated speed while tilted and the user taps Set Flat Here.
- **THEN** the current phone posture becomes the new flat baseline, relative tilt and pitch read `0°`, and simulated speed stays unchanged.

#### Scenario: Zero Speed resets simulated speed and clears stop-latch
- **WHEN** the simulated vehicle is moving or stop-latched and the user taps Zero Speed.
- **THEN** simulated speed resets to `0%` and any active stop-latch clears.

#### Scenario: Stopping or leaving the motion workspace releases sensors, portrait lock, and fullscreen
- **WHEN** a motion session is active and the user taps Stop Motion or switches away from the motion workspace.
- **THEN** the simulation stops, sensor listeners detach, the portrait orientation lock releases, and fullscreen exits if the workspace entered it.

### Requirement: Unexpected screen rotation safety reset
If the screen orientation angle changes unexpectedly while a motion session runs without a portrait lock, the workspace SHALL reset simulated speed and steering to `0%`, clear any active stop-latch, and show a rotation warning until the user re-centers or restarts.

#### Scenario: Unexpected screen rotation while unlocked zeroes simulated speed and steering with a warning
- **WHEN** the screen orientation angle changes unexpectedly while a motion session runs without a portrait lock.
- **THEN** simulated speed and steering reset to `0%`, any active stop-latch clears, and a rotation warning appears until the user re-centers or restarts.

### Requirement: Proportional sideways tilt steering with flat deadzone
Sideways tilt from the flat baseline SHALL control simulated steering from `100%` left to `100%` right alongside any active pitch gesture. Tilt inside the steering deadzone SHALL output `0%`, and tilt beyond it SHALL scale linearly to `100%` at the maximum steering angle. If the phone flips screen-down, the workspace SHALL hold steering at `0%` and pause pitch ramping until returned upright.

#### Scenario: Small sideways tilt within the steering deadzone holds straight 0% steering
- **WHEN** the phone tilts left or right within the configured steering deadzone from the flat baseline.
- **THEN** simulated steering stays at `0%` and the steering badge shows center straight steering.

#### Scenario: Left and right tilt beyond the deadzone scales steering linearly and clamps at maximum tilt
- **WHEN** the phone tilts left or right halfway between the steering deadzone and the maximum steering angle, and then tilts past the maximum steering angle.
- **THEN** simulated steering reports about `50%` in that direction halfway through the range and clamps at `100%` beyond the maximum angle.

#### Scenario: Sideways steering responds simultaneously during forward or reverse pitch ramping, cruising, and stop-latch
- **WHEN** the user tilts left or right while accelerating forward, decelerating, cruising, accelerating in reverse, or stop-latched.
- **THEN** simulated steering tracks the sideways tilt continuously without interrupting the active pitch state.

#### Scenario: Flipping the phone screen-down zeroes steering and pauses speed ramping safely
- **WHEN** the phone flips screen-down past vertical during an active motion session.
- **THEN** simulated steering holds at `0%`, speed ramping pauses with a screen-down status badge, and normal control resumes once the phone returns upright.

### Requirement: Pointing pitch rate control and flat cruise hold
Pitch within the flat deadzone SHALL keep the current simulated speed. Pointing downward past the deadzone SHALL accelerate forward or decelerate reverse motion toward `0%`. Pointing upward past the deadzone SHALL accelerate in reverse or decelerate forward motion toward `0%`. Speed change rate SHALL scale proportionally with pitch angle up to the maximum pitch angle.

#### Scenario: Pointing downward from standstill ramps forward speed and returning flat holds cruising speed
- **WHEN** simulated speed is `0%`, the user points the phone downward past the pitch deadzone, and then returns pitch inside the flat deadzone.
- **THEN** simulated forward speed ramps up toward `100%` while pointing downward and holds the reached forward speed after returning flat.

#### Scenario: Pointing upward from standstill ramps reverse speed and returning flat holds reverse cruise
- **WHEN** simulated speed is `0%`, the user points the phone upward past the pitch deadzone, and then returns pitch inside the flat deadzone.
- **THEN** simulated reverse speed ramps up toward `100%` in reverse while pointing upward and holds the reached reverse speed after returning flat.

#### Scenario: Steeper pitch angle increases acceleration and braking rate up to the maximum pitch angle
- **WHEN** the user holds a steeper downward or upward pitch angle compared to a gentle angle beyond the deadzone.
- **THEN** simulated speed changes faster at the steeper angle and caps its rate once pitch reaches the maximum pitch angle.

### Requirement: Zero-crossing stop-latch ending pointing gestures
Whenever opposing pitch deceleration brings simulated speed to `0%`, the workspace SHALL clamp speed at `0%` and engage a stop-latch. While stop-latched, further downward or upward pointing SHALL keep speed at `0%` until pitch returns inside the flat deadzone band, even while sideways steering tilt stays active.

#### Scenario: Pointing upward while cruising forward brakes to 0% and engages stop-latch without reversing
- **WHEN** the simulated vehicle cruises forward and the user points the phone upward past the pitch deadzone until speed reaches `0%`.
- **THEN** forward speed decelerates smoothly to `0%`, clamps without crossing into reverse, and engages stop-latch.

#### Scenario: Pointing downward while cruising in reverse brakes to 0% and engages stop-latch without moving forward
- **WHEN** the simulated vehicle cruises in reverse and the user points the phone downward past the pitch deadzone until speed reaches `0%`.
- **THEN** reverse speed decelerates smoothly to `0%`, clamps without crossing into forward, and engages stop-latch.

#### Scenario: Stop-latch blocks both continued and opposite pitch input until pitch returns to the flat band
- **WHEN** stop-latch engages at `0%` and the user keeps pointing in the same direction or swings directly past flat to the opposite direction without pausing flat.
- **THEN** simulated speed stays at `0%` and the stop-latch remains active until a sample arrives inside the flat pitch band.

#### Scenario: Returning pitch to the flat band while holding a sideways turn clears stop-latch
- **WHEN** stop-latch is active and the user brings pitch inside the flat deadzone band while still tilting left or right for steering.
- **THEN** stop-latch clears, sideways steering remains active, and a subsequent downward or upward pitch gesture starts ramping speed again.

### Requirement: Bullseye deadzone visualizer, active-action badges, and live parameter tuning
The workspace SHALL render a 2D bullseye pad with a center flat zone, horizontal pitch-flat band, vertical steering-straight band, outer maximum-tilt border, and live dot. It SHALL show active pitch (highlighting stop-latch), steering, speed, and angle readouts. It SHALL provide live controls for deadzones, maximum angles, acceleration rate, and braking rate, plus a reset-to-defaults action.

#### Scenario: Live dot and action badges reflect combined sideways steering and pointing pitch gestures
- **WHEN** the user tilts sideways and points downward or upward past both deadzones during an active motion session.
- **THEN** the live dot moves to the matching offset inside or at the outer border of the bullseye pad, and the pitch, steering, speed, and angle readouts update to show the active actions.

#### Scenario: Stop-latch state highlights the return-to-flat cue on the pitch badge and flat band
- **WHEN** deceleration reaches `0%` and engages stop-latch.
- **THEN** the pitch action badge and horizontal flat band display distinct stop-latch highlighting instructing the user to return flat.

#### Scenario: Adjusting tuning controls immediately updates deadzone bands and simulation response, and Reset Defaults restores initial values
- **WHEN** the user changes deadzone, maximum angle, acceleration rate, or braking rate controls and later taps Reset Defaults.
- **THEN** deadzone band visuals and simulated response update immediately as controls change, and Reset Defaults restores all tuning controls to their initial defaults.
