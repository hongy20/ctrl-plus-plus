# Spec Delta

## MODIFIED Requirements

### Requirement: One-meter distance calibration run
Starting 1-meter calibration SHALL require Ready and calibrated steering. The system SHALL center steering, run pre-drive trim when heading exists, and drive `1.0 m` straight at `1.0` distance correction (using heading hold when enabled and fresh). On completion, it SHALL brake, release drive, reset distance correction to `1.0`, recenter steering, and return to Ready immediately. On failure, it SHALL preserve saved correction and return to Ready.

#### Scenario: Distance calibration rejects while driving
- **WHEN** the user starts 1-meter distance calibration while the vehicle drives.
- **THEN** the system rejects the request without entering calibration.

#### Scenario: Impossible wheel dimensions reject before moving
- **WHEN** configured wheel dimensions cannot produce a valid forward calibration travel distance.
- **THEN** the system rejects distance calibration before starting the drive motor and stays in Ready.

#### Scenario: Either motor orientation stops at the one-meter target travel
- **WHEN** steering is calibrated, pre-drive straightness succeeds or falls back without heading data, and the drive motor completes the `1.0 m` target travel in either forward or reverse motor orientation while a prior non-default distance correction is saved.
- **THEN** the drive motor actively brakes, waits for coasting to stop, and releases the wheels. Saved distance correction resets to `1.0`, steering recenters, and the vehicle returns to Ready immediately without waiting for a save.

#### Scenario: Distance calibration aborts on drive stall or timeout
- **WHEN** the vehicle hits an obstacle during the 1-meter run or misses the target distance within `10 s`.
- **THEN** the drive motor brakes and releases, the run fails without changing saved distance correction, and the vehicle returns to Ready.

#### Scenario: Distance calibration aborts on drive stall despite minor wheel chatter
- **WHEN** the vehicle stalls against an obstacle and the wheels chatter back and forth by less than `2°`.
- **THEN** distance calibration detects the stall, brakes and releases the drive motor, and rejects without changing saved distance correction.

#### Scenario: Distance calibration rejects before steering is calibrated
- **WHEN** the user starts 1-meter distance calibration in the current session before steering calibration finishes.
- **THEN** the system rejects the request immediately without entering calibration or moving the vehicle.

#### Scenario: Distance calibration centers steering before driving
- **WHEN** 1-meter distance calibration begins after steering calibration finds a center.
- **THEN** steering moves to that center and waits to settle before starting pre-drive trim or the 1-meter drive.

#### Scenario: Distance calibration uses heading hold when enabled and fresh heading exists
- **WHEN** the 1-meter drive begins after pre-drive straight-tracking confirmation with heading hold enabled and fresh hub heading updates.
- **THEN** heading hold locks the starting heading immediately and trims steering within its limits to keep the 1-meter run straight, returning steering to the confirmed center once stopped.

#### Scenario: Distance calibration holds confirmed center directly when heading hold is unavailable or disabled
- **WHEN** the 1-meter drive runs with heading hold disabled or without fresh hub heading data.
- **THEN** the system sends no heading-hold steering adjustments and holds the confirmed center directly across the 1-meter drive.

## REMOVED Requirements

### Requirement: Saving measured distance calibration
**Reason**: Replaced by non-blocking browser-only distance correction saving available anytime outside Calibrating without requiring a pending 1-meter run.
**Migration**: Save measured distance anytime via the active hub profile outside Calibrating.

### Requirement: Expected calibration floor distance readout
**Reason**: Pending distance runs no longer bind wheel settings; expected distance always computes from the active profile.
**Migration**: Compute expected `1.0 m` calibration floor travel directly from the active profile's current wheel and gear settings.

## ADDED Requirements

### Requirement: Anytime browser-only distance correction saving
Saving measured distance SHALL be an optional, browser-only update that sends no hub commands and needs no prior 1-meter run. When connected with an active profile outside Calibrating, the system SHALL save distance correction from a positive finite measured distance and active expected distance without changing state. It SHALL reject invalid values, Calibrating, disconnected, or missing profiles.

#### Scenario: Saving measured distance works in Ready without running the 1-meter drive
- **WHEN** the hub is connected in Ready with an expected distance of `1.00 m` and the user saves a measured distance of `1.08 m` before running steering or 1-meter calibration.
- **THEN** distance correction updates to `1.08` in the active hub profile, no hub commands send, and the vehicle stays in Ready.

#### Scenario: Saving measured distance works in Driving and Emergency Stop
- **WHEN** the hub is connected in Driving or Emergency Stop and the user saves a positive measured distance.
- **THEN** distance correction updates in the active hub profile, no hub commands send, and the current operating state stays unchanged.

#### Scenario: Saving measured distance rejects while calibrating
- **WHEN** the user tries to save a measured distance while steering calibration or the 1-meter distance calibration run is active.
- **THEN** the system rejects saving without changing stored calibration, and calibration continues uninterrupted.

#### Scenario: Saving invalid or non-positive measured distance is rejected
- **WHEN** the user tries to save zero, negative, or non-finite measured distance.
- **THEN** the system rejects saving without changing stored calibration.

#### Scenario: Saving measured distance after forgetting hub or disconnecting is rejected
- **WHEN** the hub disconnects or its profile is deleted and saving is attempted.
- **THEN** the system rejects saving without writing a profile.

### Requirement: Active-profile expected calibration floor distance readout
The system SHALL always calculate the expected `1.0 m` calibration floor travel distance in meters from the active profile's current wheel and gear settings.

#### Scenario: Expected distance uses active profile wheel and gear settings
- **WHEN** user interfaces read the expected calibration floor distance.
- **THEN** the readout returns the expected `1.0 m` floor travel distance computed from the active profile's current tire diameter and gear ratio (or the default preset when disconnected).
