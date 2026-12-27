export const DRIVER_STATES = [
  'DISCONNECTED',
  'CONNECTING',
  'READY',
  'CALIBRATING',
  'DRIVING',
  'EMERGENCY_STOP',
] as const;

export type DriverState = (typeof DRIVER_STATES)[number];

export const HUB_LED_COLORS = [
  'pink',
  'purple',
  'blue',
  'light-blue',
  'cyan',
  'green',
  'yellow',
  'orange',
  'red',
  'white',
] as const;

export type HubLedColor = (typeof HUB_LED_COLORS)[number];

export const MOTOR_POLARITIES = [-1, 1] as const;

export type MotorPolarity = (typeof MOTOR_POLARITIES)[number];

export const IMU_AXES = [0, 1, 2] as const;

export type ImuAxis = (typeof IMU_AXES)[number];

export interface VehicleProfile {
  readonly legoSetId: string;
  readonly displayName: string;
  readonly hubType: string;
  readonly drivePort: number;
  readonly drivePolarity: MotorPolarity;
  readonly steerPort: number;
  readonly steerPolarity: MotorPolarity;
  readonly imuYawAxis: ImuAxis;
  readonly imuYawPolarity: MotorPolarity;
  readonly imuForwardAxis: ImuAxis;
  readonly imuForwardPolarity: MotorPolarity;
  readonly imuPitchAxis: ImuAxis;
  readonly imuPitchPolarity: MotorPolarity;
  readonly stockTireDiameterMm: number;
  readonly driveGearRatio: number;
  readonly motorMaxRpm: number;
}

export interface HubCalibration {
  kCal: number;
}

export type HubCalibrationPatch = Partial<HubCalibration>;

export interface SteeringCalibrationLimits {
  leftLimit: number;
  rightLimit: number;
  centerPos: number;
}

export const BATTERY_TYPES = ['alkaline', 'nimh'] as const;

export type BatteryType = (typeof BATTERY_TYPES)[number];

export interface HubProfile {
  hubId: string;
  name: string;
  legoSetId: string;
  ledColor: HubLedColor;
  batteryType: BatteryType;
  tireDiameterMm: number;
  calibration: HubCalibration;
  lastConnectedAt: number;
}

export type HubParametersPatch = Partial<
  Pick<HubProfile, 'name' | 'ledColor' | 'batteryType' | 'legoSetId' | 'tireDiameterMm'>
>;

export interface MotorTelemetry {
  portId: number;
  angleDeg: number;
  speedDegPerSec: number;
  updatedAt: number;
}

export interface ImuOrientationTelemetry {
  portId: number;
  rawAxes: readonly [number, number, number];
  rawYawDeg: number;
  headingDeg: number;
  updatedAt: number;
}

export interface ImuAccelTelemetry {
  portId: number;
  rawAxes: readonly [number, number, number];
  accelMps2Tuple: readonly [number, number, number];
  updatedAt: number;
}

export interface SteeringCalibrationResult {
  leftLimit: number;
  rightLimit: number;
  centerPos: number;
}

export const HEADING_HOLD_DISENGAGE_REASONS = [
  'disabled',
  'user_steer',
  'stopped',
  'stale_imu',
  'diverging',
  'emergency_stop',
  'low_battery',
  'drive_stall',
  'disconnect',
  'calibration',
  'epoch',
] as const;

export type HeadingHoldDisengageReason = (typeof HEADING_HOLD_DISENGAGE_REASONS)[number];

export interface HeadingHoldStatus {
  active: true;
  referenceHeadingDeg: number;
  errorDeg: number;
  correctionNorm: number;
}

export interface HubSendOptions {
  priority?: 'ordinary' | 'emergency';
  timeoutMs?: number;
}

export interface BrakeResult {
  completed: boolean;
}

/** Progressive brake mode: `full` brakes to a held stop; `step` lowers target speed by `BRAKE_TAP_STEP_RATIO` of max speed. */
export type BrakeMode = 'full' | 'step';

export const UTURN_DIRECTIONS = ['left', 'right'] as const;

export type UTurnDirection = (typeof UTURN_DIRECTIONS)[number];

export const UTURN_EXIT_REASONS = ['target_reached', 'trapped', 'max_legs', 'aborted'] as const;

export type UTurnExitReason = (typeof UTURN_EXIT_REASONS)[number];

export const STALL_DIRECTIONS = ['forward', 'reverse'] as const;

export type StallDirection = (typeof STALL_DIRECTIONS)[number];

export const RECOVERY_MANEUVER_KINDS = [
  'reverse_left_90',
  'reverse_right_90',
  'reverse_uturn_180',
  'forward_left_90',
  'forward_right_90',
] as const;

export type RecoveryManeuverKind = (typeof RECOVERY_MANEUVER_KINDS)[number];

export interface UTurnResult {
  completed: boolean;
  reason: UTurnExitReason;
  direction: UTurnDirection;
  legsUsed: number;
  turnedDeg: number;
  durationMs: number;
}

export interface RecoveryManeuverResult {
  completed: boolean;
  reason: UTurnExitReason;
  kind: RecoveryManeuverKind;
  legsUsed: number;
  turnedDeg: number;
  durationMs: number;
}

export interface HubAdapter {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  getHubId(): string | null;
  getHubName(): string | null;
  send(packet: Uint8Array, options?: HubSendOptions): Promise<void>;
  onMessage(handler: (data: Uint8Array) => void): () => void;
  onDisconnect(handler: () => void): () => void;
}
