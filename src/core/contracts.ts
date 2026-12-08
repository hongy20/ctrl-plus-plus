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

export const STEERING_CALIBRATION_MODES = ['imu-roll', 'homing-fallback'] as const;

export type SteeringCalibrationMode = (typeof STEERING_CALIBRATION_MODES)[number];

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
  readonly stockTireDiameterMm: number;
  readonly driveGearRatio: number;
  readonly motorMaxRpm: number;
  readonly defaultSteeringClampRatio: number;
  readonly defaultBrakeIntensity: number;
}

export interface HubCalibration {
  leftLimit: number | null;
  rightLimit: number | null;
  centerPos: number | null;
  kCal: number;
}

export type HubCalibrationPatch = Partial<HubCalibration>;

export interface HubProfile {
  hubId: string;
  name: string;
  legoSetId: string;
  ledColor: HubLedColor;
  tireDiameterMm: number;
  steeringClampRatio: number;
  defaultBrakeIntensity: number;
  calibration: HubCalibration;
  lastConnectedAt: number;
}

export type HubParametersPatch = Partial<
  Pick<
    HubProfile,
    | 'name'
    | 'ledColor'
    | 'legoSetId'
    | 'tireDiameterMm'
    | 'steeringClampRatio'
    | 'defaultBrakeIntensity'
  >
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

export interface SteeringCalibrationResult {
  profile: HubProfile;
  mode: SteeringCalibrationMode;
  rawCenterPos: number;
  finalCenterPos: number;
  measuredYawDeltaDeg: number | null;
  attempts: number;
}

export interface HubSendOptions {
  priority?: 'ordinary' | 'emergency';
  timeoutMs?: number;
}

export interface BrakeResult {
  completed: boolean;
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
