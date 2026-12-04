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
export const SPEED_CAL_TARGET_METERS = 1.0;
export const SPEED_CAL_DRIVE_SPEED = 40;
export const SPEED_CAL_TIMEOUT_MS = 10000;

// Control & Safety Constants
export const BRAKE_TICK_HZ = 20;
export const BRAKE_MAX_DECEL_MPS2 = 2.0;
export const HOLD_BRAKE_SPEED_MPS = 0.05;
export const WATCHDOG_TIMEOUT_MS = 1000;
export const WATCHDOG_POLL_HZ = 5;
export const LOW_BATTERY_CUTOFF_PCT = 10;
export const LOW_BATTERY_WARNING_PCT = 20;

// Drive Cockpit UI Constants
export const BRAKE_TAP_MAX_MS = 250;
export const BRAKE_TAP_STEP_RATIO = 0.2;
export const TILT_DEADZONE_DEG = 5;
export const TILT_MAX_DEG = 30;
