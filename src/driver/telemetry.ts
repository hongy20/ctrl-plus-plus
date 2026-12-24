import {
  HUB_IMU_ACCEL_IO_TYPE_ID,
  HUB_IMU_ACCEL_LSB_PER_G,
  HUB_IMU_ACCEL_PORT,
  HUB_IMU_ORIENTATION_IO_TYPE_ID,
  HUB_IMU_ORIENTATION_PORT,
  HUB_TEMP_PORT,
  HUB_VOLTAGE_PORT,
  HUB_VOLTAGE_RAW_MAX,
  HUB_VOLTAGE_SCALE_MV,
  STANDARD_GRAVITY_MPS2,
  DISTANCE_CAL_TARGET_METERS,
} from '../core/constants.ts';
import type {
  ImuAccelTelemetry,
  ImuAxis,
  ImuOrientationTelemetry,
  MotorPolarity,
  MotorTelemetry,
  VehicleProfile,
} from '../core/contracts.ts';
import { decodeLwpMessage, type DecodedLwpMessage } from '../lwp/codec.ts';

const VELOCITY_EMA_ALPHA = 0.35;
const ZERO_DELTA_SNAP_MS = 150;
export const IDLE_ZERO_TIMEOUT_MS = 300;

export interface AttachedIoInfo {
  attached: boolean;
  ioTypeId?: number;
}

/** Compute calibrated theoretical maximum vehicle speed in m/s. */
export function computeMaxSpeedMps(
  profile: VehicleProfile,
  tireDiameterMm: number,
  kCal: number,
): number {
  const wheelCircumferenceM = Math.PI * (tireDiameterMm / 1000);
  return ((profile.motorMaxRpm / 60) / profile.driveGearRatio) * wheelCircumferenceM * kCal;
}

/** Convert signed drive encoder angular velocity (deg/s) into signed vehicle speed (m/s). */
export function computeSpeedMpsFromDegPerSec(
  speedDegPerSec: number,
  profile: VehicleProfile,
  tireDiameterMm: number,
  kCal: number,
): number {
  const wheelCircumferenceM = Math.PI * (tireDiameterMm / 1000);
  return (
    ((speedDegPerSec / 360) / profile.driveGearRatio) *
    wheelCircumferenceM *
    kCal *
    profile.drivePolarity
  );
}

/** Compute required motor encoder degrees to travel targetMeters along the floor. */
export function computeDistanceCalTargetDeg(
  tireDiameterMm: number,
  driveGearRatio: number,
  targetMeters = DISTANCE_CAL_TARGET_METERS,
): number {
  const wheelCircumferenceM = Math.PI * (tireDiameterMm / 1000);
  return Math.round((targetMeters / wheelCircumferenceM) * 360 * driveGearRatio);
}

/** Compute theoretical floor travel in meters for an integer target encoder displacement. */
export function computeTheoreticalMeters(
  targetDeg: number,
  tireDiameterMm: number,
  driveGearRatio: number,
): number {
  const wheelCircumferenceM = Math.PI * (tireDiameterMm / 1000);
  return (targetDeg / 360 / driveGearRatio) * wheelCircumferenceM;
}

/** Decodes and tracks Hub properties, attached I/O, battery/temp/IMU, and EMA-smoothed motor telemetry. */
export class TelemetryStore {
  private hubProperties: Record<number, string | number | Uint8Array> = {};
  private attachedIo: Record<number, AttachedIoInfo> = {};
  private batteryPct: number | null = null;
  private temperatureDeciC: number | null = null;
  private voltageMv: number | null = null;
  private imuYawAxis: ImuAxis = 0;
  private imuYawPolarity: MotorPolarity = 1;
  private imuOrientationPort: number | null = null;
  private imuTelemetry: ImuOrientationTelemetry | null = null;
  private imuAccelPort: number | null = null;
  private imuAccelTelemetry: ImuAccelTelemetry | null = null;
  private prevRawYawDeg: number | null = null;
  private unwrappedHeadingDeg: number | null = null;
  private readonly ports = new Map<number, { telemetry: MotorTelemetry; lastChangedAt: number }>();

  setImuConfig(axis: ImuAxis, polarity: MotorPolarity): void {
    if (axis === this.imuYawAxis && polarity === this.imuYawPolarity) {
      return;
    }
    this.imuYawAxis = axis;
    this.imuYawPolarity = polarity;
    this.imuTelemetry = null;
    this.prevRawYawDeg = null;
    this.unwrappedHeadingDeg = null;
  }

  getImuOrientationPort(): number {
    return this.imuOrientationPort ?? HUB_IMU_ORIENTATION_PORT;
  }

  getImuAccelPort(): number {
    return this.imuAccelPort ?? HUB_IMU_ACCEL_PORT;
  }

  isImuOrientationPortAvailable(): boolean {
    if (this.imuOrientationPort !== null) {
      return true;
    }
    if (this.imuAccelPort === HUB_IMU_ORIENTATION_PORT) {
      return false;
    }
    const info = this.attachedIo[HUB_IMU_ORIENTATION_PORT];
    if (
      info?.attached === true &&
      info.ioTypeId !== undefined &&
      info.ioTypeId !== HUB_IMU_ORIENTATION_IO_TYPE_ID
    ) {
      return false;
    }
    return true;
  }

  isImuAccelPortAvailable(): boolean {
    if (this.imuAccelPort !== null) {
      return true;
    }
    if (this.imuOrientationPort === HUB_IMU_ACCEL_PORT) {
      return false;
    }
    const info = this.attachedIo[HUB_IMU_ACCEL_PORT];
    if (
      info?.attached === true &&
      info.ioTypeId !== undefined &&
      info.ioTypeId !== HUB_IMU_ACCEL_IO_TYPE_ID
    ) {
      return false;
    }
    return true;
  }

  ingest(
    packet: Uint8Array,
    now = Date.now(),
    options?: { ignoreImu?: boolean; ignoreAccel?: boolean },
  ): DecodedLwpMessage {
    const decoded = decodeLwpMessage(packet);

    if (decoded.messageType === 0x01 && 'property' in decoded) {
      this.hubProperties[decoded.property] = decoded.value;
      if (decoded.property === 0x06 && typeof decoded.value === 'number') {
        this.batteryPct = decoded.value;
      }
      return decoded;
    }

    if (decoded.messageType === 0x04 && 'port' in decoded) {
      this.attachedIo[decoded.port] =
        decoded.ioTypeId !== undefined
          ? { attached: decoded.attached, ioTypeId: decoded.ioTypeId }
          : { attached: decoded.attached };
      if (decoded.attached && decoded.ioTypeId === HUB_IMU_ORIENTATION_IO_TYPE_ID) {
        this.imuOrientationPort = decoded.port;
        if (this.imuAccelPort === decoded.port) {
          this.imuAccelPort = null;
        }
      } else if (!decoded.attached && decoded.port === this.imuOrientationPort) {
        this.imuOrientationPort = null;
      }
      if (decoded.attached && decoded.ioTypeId === HUB_IMU_ACCEL_IO_TYPE_ID) {
        this.imuAccelPort = decoded.port;
        if (this.imuOrientationPort === decoded.port) {
          this.imuOrientationPort = null;
        }
      } else if (!decoded.attached && decoded.port === this.imuAccelPort) {
        this.imuAccelPort = null;
      }
      return decoded;
    }

    if (decoded.messageType === 0x45 && 'port' in decoded) {
      if (decoded.port === HUB_TEMP_PORT) {
        this.temperatureDeciC = decoded.value;
        return decoded;
      }
      if (decoded.port === HUB_VOLTAGE_PORT) {
        this.voltageMv = Math.max(
          0,
          Math.round((decoded.value * HUB_VOLTAGE_SCALE_MV) / HUB_VOLTAGE_RAW_MAX),
        );
        return decoded;
      }
      if (
        this.isImuOrientationPortAvailable() &&
        decoded.port === this.getImuOrientationPort() &&
        decoded.int16Tuple
      ) {
        if (!options?.ignoreImu) {
          const rawAxes = decoded.int16Tuple;
          const rawYawDeg = rawAxes[this.imuYawAxis];
          let nextHeading: number;
          if (this.prevRawYawDeg === null || this.unwrappedHeadingDeg === null) {
            nextHeading = rawYawDeg * this.imuYawPolarity;
          } else {
            const rawDelta =
              ((((rawYawDeg - this.prevRawYawDeg + 540) % 360) + 360) % 360) - 180;
            nextHeading = this.unwrappedHeadingDeg + rawDelta * this.imuYawPolarity;
          }
          const normalizedHeading = Object.is(nextHeading, -0) ? 0 : nextHeading;
          this.prevRawYawDeg = rawYawDeg;
          this.unwrappedHeadingDeg = normalizedHeading;
          this.imuTelemetry = {
            portId: decoded.port,
            rawAxes,
            rawYawDeg,
            headingDeg: normalizedHeading,
            updatedAt: now,
          };
        }
        return decoded;
      }
      if (
        this.isImuAccelPortAvailable() &&
        decoded.port === this.getImuAccelPort() &&
        decoded.int16Tuple
      ) {
        if (!options?.ignoreAccel) {
          const rawAxes = decoded.int16Tuple;
          const scale = STANDARD_GRAVITY_MPS2 / HUB_IMU_ACCEL_LSB_PER_G;
          const norm = (v: number): number => (Object.is(v, -0) ? 0 : v);
          this.imuAccelTelemetry = {
            portId: decoded.port,
            rawAxes,
            accelMps2Tuple: [
              norm(rawAxes[0] * scale),
              norm(rawAxes[1] * scale),
              norm(rawAxes[2] * scale),
            ],
            updatedAt: now,
          };
        }
        return decoded;
      }

      const prev = this.ports.get(decoded.port);
      let speedDegPerSec = 0;
      let lastChangedAt = now;

      if (prev) {
        if (decoded.value === prev.telemetry.angleDeg) {
          lastChangedAt = prev.lastChangedAt;
          if (now - prev.lastChangedAt >= ZERO_DELTA_SNAP_MS) {
            speedDegPerSec = 0;
          } else {
            speedDegPerSec = prev.telemetry.speedDegPerSec;
          }
        } else {
          const refTime =
            prev.telemetry.speedDegPerSec === 0 ? prev.telemetry.updatedAt : prev.lastChangedAt;
          const dtSec = (now - refTime) / 1000;
          if (dtSec > 0) {
            const instVel = (decoded.value - prev.telemetry.angleDeg) / dtSec;
            speedDegPerSec =
              prev.telemetry.speedDegPerSec * (1 - VELOCITY_EMA_ALPHA) +
              instVel * VELOCITY_EMA_ALPHA;
          } else {
            speedDegPerSec = prev.telemetry.speedDegPerSec;
          }
        }
      }

      this.ports.set(decoded.port, {
        telemetry: {
          portId: decoded.port,
          angleDeg: decoded.value,
          speedDegPerSec,
          updatedAt: now,
        },
        lastChangedAt,
      });
    }

    return decoded;
  }

  getPortTelemetry(portId: number, now = Date.now()): MotorTelemetry | null {
    const entry = this.ports.get(portId);
    if (!entry) {
      return null;
    }
    const isIdle = now - entry.telemetry.updatedAt >= IDLE_ZERO_TIMEOUT_MS;
    return {
      ...entry.telemetry,
      speedDegPerSec: isIdle ? 0 : entry.telemetry.speedDegPerSec,
    };
  }

  getImuTelemetry(): ImuOrientationTelemetry | null {
    if (!this.imuTelemetry) {
      return null;
    }
    const rawAxes: readonly [number, number, number] = [
      this.imuTelemetry.rawAxes[0],
      this.imuTelemetry.rawAxes[1],
      this.imuTelemetry.rawAxes[2],
    ];
    return {
      ...this.imuTelemetry,
      rawAxes,
    };
  }

  getImuAccelTelemetry(): ImuAccelTelemetry | null {
    if (!this.imuAccelTelemetry) {
      return null;
    }
    const rawAxes: readonly [number, number, number] = [
      this.imuAccelTelemetry.rawAxes[0],
      this.imuAccelTelemetry.rawAxes[1],
      this.imuAccelTelemetry.rawAxes[2],
    ];
    const accelMps2Tuple: readonly [number, number, number] = [
      this.imuAccelTelemetry.accelMps2Tuple[0],
      this.imuAccelTelemetry.accelMps2Tuple[1],
      this.imuAccelTelemetry.accelMps2Tuple[2],
    ];
    return {
      ...this.imuAccelTelemetry,
      rawAxes,
      accelMps2Tuple,
    };
  }

  getHeadingDeg(): number | null {
    return this.imuTelemetry ? this.imuTelemetry.headingDeg : null;
  }

  getBatteryPct(): number | null {
    return this.batteryPct;
  }

  getTemperatureDeciC(): number | null {
    return this.temperatureDeciC;
  }

  getVoltageMv(): number | null {
    return this.voltageMv;
  }

  getHubProperties(): Record<number, string | number | Uint8Array> {
    return { ...this.hubProperties };
  }

  getAttachedIo(): Record<number, AttachedIoInfo> {
    const copy: Record<number, AttachedIoInfo> = {};
    for (const [port, info] of Object.entries(this.attachedIo)) {
      copy[Number(port)] = { ...info };
    }
    return copy;
  }

  clearImu(): void {
    this.imuTelemetry = null;
    this.prevRawYawDeg = null;
    this.unwrappedHeadingDeg = null;
  }

  clearAccel(): void {
    this.imuAccelTelemetry = null;
  }

  reset(): void {
    this.hubProperties = {};
    this.attachedIo = {};
    this.batteryPct = null;
    this.temperatureDeciC = null;
    this.voltageMv = null;
    this.imuOrientationPort = null;
    this.imuAccelPort = null;
    this.clearImu();
    this.clearAccel();
    this.ports.clear();
  }
}
