// BLE / LEGO Wireless Protocol (LWP v3)
export const LWP_SERVICE_UUID = '00001623-1212-efde-1623-785feabcd123';
export const LWP_CHARACTERISTIC_UUID = '00001624-1212-efde-1623-785feabcd123';
export const GATT_WRITE_TIMEOUT_MS = 500;
export const LIFECYCLE_STOP_TIMEOUT_MS = 1500;

// Vehicle Catalog Defaults
export const DEFAULT_LEGO_SET_ID = '42124';

// Calibration Constants
export const STALL_SPEED_DEG_S = 5;
export const STALL_HOLD_MS = 250;
export const CALIBRATION_STALL_TIMEOUT_MS = 5000;
export const STEER_CAL_SPEED = 30;
export const STEER_CAL_MAX_POWER = 40;
export const MIN_STEER_SPAN_DEG = 20;
export const STEER_CAL_ROLL_SPEED = 25;
export const STEER_CAL_MAX_ROLL_METERS = 0.6;
export const STEER_CAL_RETURN_TIMEOUT_MS = 6000;
export const STEER_CAL_SETTLE_MS = 250;
export const DISTANCE_CAL_TARGET_METERS = 1.0;
export const DISTANCE_CAL_DRIVE_SPEED = 40;
export const DISTANCE_CAL_TIMEOUT_MS = 10000;
export const DISTANCE_CAL_RULER_HALF_SPAN_METERS = 0.2;
export const DISTANCE_CAL_RULER_STEP_METERS = 0.01;
export const DISTANCE_CAL_IMU_WAIT_MS = 500;
export const DISTANCE_CAL_TRIM_METERS = 0.4;
export const DISTANCE_CAL_TRIM_MIN_METERS = 0.2;
export const DISTANCE_CAL_TRIM_SPEED = 35;
export const DISTANCE_CAL_TRIM_TIMEOUT_MS = 6000;
export const DISTANCE_CAL_TRIM_MAX_ATTEMPTS = 5;
export const DISTANCE_CAL_TRIM_DEADBAND_DEG = 2.0;
export const DISTANCE_CAL_TRIM_EARLY_YAW_DEG = 15.0;
export const DISTANCE_CAL_TRIM_GAIN = 0.35;
export const DISTANCE_CAL_TRIM_MAX_STEP_DEG = 8;
export const DISTANCE_CAL_TRIM_MAX_OFFSET_RATIO = 0.5;
export const DISTANCE_CAL_TRIM_SHRINK_RATIO = 0.75;
export const DISTANCE_CAL_TRIM_MAX_STALL_RETRIES = 2;
/** Pre-load offset below each trim candidate so steering always reaches it from the same side (gear backlash). */
export const DISTANCE_CAL_TRIM_APPROACH_OFFSET_DEG = 10;

// Control & Safety Constants
export const BRAKE_TICK_HZ = 20;
export const BRAKE_FULL_STOP_DURATION_MS = 800;
export const HOLD_BRAKE_SPEED_MPS = 0.05;
export const SPEED_ZERO_DEADBAND_MPS = 0.01;
export const WATCHDOG_TIMEOUT_MS = 1000;
export const WATCHDOG_POLL_HZ = 5;
export const LOW_BATTERY_CUTOFF_PCT = 10;
export const LOW_BATTERY_WARNING_PCT = 20;
export const HUB_TEMP_PORT = 0x60;
export const HUB_TEMP_DELTA_DECI_C = 10;
export const HUB_VOLTAGE_PORT = 0x3c;
export const HUB_VOLTAGE_DELTA_RAW = 10;
export const HUB_BATTERY_CELL_COUNT = 6;
export const HUB_VOLTAGE_RAW_MAX = 3893;
export const HUB_VOLTAGE_SCALE_MV = 9600;
export const HUB_IMU_ORIENTATION_PORT = 0x63;
export const HUB_IMU_ORIENTATION_IO_TYPE_ID = 0x003b;
export const HUB_IMU_DELTA_DEG = 1;
export const HUB_IMU_ACCEL_PORT = 0x61;
export const HUB_IMU_ACCEL_IO_TYPE_ID = 0x0039;
export const HUB_IMU_ACCEL_DELTA_RAW = 40;
export const HUB_IMU_ACCEL_LSB_PER_G = 4096;
export const STANDARD_GRAVITY_MPS2 = 9.80665;
export const DRIVE_ACC_TIME_MS = 2000;
export const DRIVE_DEC_TIME_MS = 2000;
export const DRIVE_STALL_SPEED_MPS = 0.03;
export const DRIVE_STALL_WINDOW_MS = 400;
export const DRIVE_STALL_GRACE_MS = DRIVE_ACC_TIME_MS;
export const DRIVE_STALL_ACTIVE_SPEED_MPS = 0.08;
export const DRIVE_SLIP_MIN_SPEED_MPS = 0.15;
export const DRIVE_TURN_SLIP_MIN_STEER_NORM = 0.22;
export const DRIVE_TURN_SLIP_WINDOW_MS = 700;
export const DRIVE_TURN_YAW_GAIN_DEG_PER_M = 80;
export const DRIVE_TURN_MIN_EXPECTED_YAW_DEG = 6;
export const DRIVE_TURN_RESET_EXPECTED_YAW_DEG = 4;
export const DRIVE_TURN_PROGRESS_RATIO = 0.25;
export const DRIVE_LAUNCH_SLIP_SPEED_MPS = 0.2;
export const DRIVE_LAUNCH_SLIP_WINDOW_MS = 750;
export const DRIVE_LAUNCH_SLIP_MAX_MS = 1500;
export const DRIVE_LAUNCH_MIN_DV_MPS = 0.06;
export const DRIVE_LAUNCH_DV_RATIO = 0.25;
export const DRIVE_IMPACT_WINDOW_MS = 350;
export const DRIVE_IMPACT_CONFIRM_MS = 450;
export const DRIVE_IMPACT_MIN_LOSS_MPS = 0.14;
export const DRIVE_IMPACT_LOSS_RATIO = 0.45;
export const DRIVE_IMPACT_UNRECOVERED_MIN_MPS = 0.12;
export const DRIVE_IMPACT_RECOVERY_RATIO = 0.5;
export const STEER_SPEED = 50;
export const STEER_MAX_POWER = 100;
export const STEER_END_STATE = 127;
export const STEER_STALL_SETTLE_MS = 250;
export const STEER_STALL_MOTION_MIN_DEG = 2;
export const STEER_STALL_MAX_WAIT_MS = 1500;
export const STEER_RELEASE_POWER = 127;
/** Steering counts as reached only within this many degrees of the remembered target. */
export const STEER_TARGET_TOLERANCE_DEG = 1;
/** Minimum spacing between steering target re-sends while Driving. */
export const STEER_CORRECTION_MIN_INTERVAL_MS = 150;
export const LWP_USE_PROFILE_BOTH = 0x03;

// Heading Hold Constants
export const HEADING_HOLD_STEER_DEADBAND = 0.05;
export const HEADING_HOLD_KP = 0.03;
export const HEADING_HOLD_KI = 0.008;
export const HEADING_HOLD_KD = 0.015;
export const HEADING_HOLD_DERIVATIVE_TAU_SEC = 0.25;
export const HEADING_HOLD_SETTLED_RATE_DEG_S = 3.0;
export const HEADING_HOLD_MAX_CORRECTION_NORM = 0.5;
export const HEADING_HOLD_DEADBAND_DEG = 1.0;
export const HEADING_HOLD_MIN_SPEED_MPS = 0.05;
export const HEADING_HOLD_SETTLE_MS = 300;
export const HEADING_HOLD_IMU_STALE_MS = 300;
export const HEADING_HOLD_MIN_STEP_DEG = 2;
export const HEADING_HOLD_MAX_HZ = 10;
export const HEADING_HOLD_LAG_GUARD_DEG = 4;
export const HEADING_HOLD_PREEMPT_BACKOFF_DEG = 6;

// Autonomous U-Turn & Recovery Maneuver Constants
export const UTURN_TARGET_YAW_DEG = 180;
export const UTURN_YAW_TOLERANCE_DEG = 8;
export const TURN_90_TARGET_YAW_DEG = 90;
export const TURN_90_YAW_TOLERANCE_DEG = 6;
export const RECOVERY_REVERSE_CLEARANCE_METERS = 0.25;
export const UTURN_SPEED_MPS = 0.25;
export const UTURN_MAX_LEG_METERS = 0.6;
export const UTURN_MAX_LEGS = 7;
export const UTURN_LEG_TIMEOUT_MS = 6000;
export const UTURN_STEER_SETTLE_MS = 250;
export const UTURN_STALL_GRACE_MS = 350;
export const UTURN_STALL_WINDOW_MS = 250;
export const UTURN_STALL_MIN_PROGRESS_DEG = 2;
export const UTURN_TRAPPED_MIN_YAW_DEG = 5;
export const UTURN_TRAPPED_MIN_METERS = 0.05;
export const UTURN_TRAPPED_STALL_COUNT = 2;
export const UTURN_IMU_WAIT_MS = 500;
export const UTURN_TICK_MS = 25;

// Drive Cockpit UI Constants
export const BRAKE_TAP_MAX_MS = 250;
export const BRAKE_TAP_STEP_RATIO = 0.2;
export const TILT_DEADZONE_DEG = 12;
export const TILT_MAX_DEG = 32;
export const STEER_COALESCE_INTERVAL_MS = 50;

// Motion Lab Debug Gesture Constants
export const MOTION_STEER_DEADZONE_DEG = 12;
export const MOTION_STEER_MAX_DEG = 32;
export const MOTION_MAX_DT_SEC = 0.1;
export const MOTION_BRAKE_STEP_PCT = 20;
export const MOTION_BRAKE_MIN_HOLD_PCT = 5;
export const MOTION_FLOOR_TILE_PX = 64;
export const MOTION_FLOOR_MAX_PX_PER_SEC = 240;
export const MOTION_FLOOR_MAX_YAW_DEG_PER_SEC = 85;
export const MOTION_WHEEL_TREAD_PITCH_PX = 10;
export const MOTION_WHEEL_TREAD_MAX_PX_PER_SEC = 180;

/** How long transient UI status toasts stay visible before auto-dismissing (ms). */
export const STATUS_TOAST_MS = 4000;
