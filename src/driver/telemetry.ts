import { SPEED_CAL_TARGET_METERS } from '../core/constants.ts';
import type { MotorTelemetry, VehicleProfile } from '../core/contracts.ts';
import { decodeLwpMessage, type DecodedLwpMessage } from '../lwp/codec.ts';

const HUB_TEMP_PORT = 0x3d;
const VELOCITY_EMA_ALPHA = 0.35;
const ZERO_DELTA_SNAP_SEC = 0.05;
const IDLE_ZERO_TIMEOUT_MS = 300;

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
export function computeSpeedCalTargetDeg(
  tireDiameterMm: number,
  driveGearRatio: number,
  targetMeters = SPEED_CAL_TARGET_METERS,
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

/** Decodes and tracks Hub properties, attached I/O, battery/temp, and EMA-smoothed motor telemetry. */
export class TelemetryStore {
  private hubProperties: Record<number, string | number | Uint8Array> = {};
  private attachedIo: Record<number, AttachedIoInfo> = {};
  private batteryPct: number | null = null;
  private temperatureDeciC: number | null = null;
  private readonly ports = new Map<number, MotorTelemetry>();

  ingest(packet: Uint8Array, now = Date.now()): DecodedLwpMessage {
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
      return decoded;
    }

    if (decoded.messageType === 0x45 && 'port' in decoded) {
      if (decoded.port === HUB_TEMP_PORT) {
        this.temperatureDeciC = decoded.value;
        return decoded;
      }

      const prev = this.ports.get(decoded.port);
      let speedDegPerSec = 0;

      if (prev) {
        const dtSec = (now - prev.updatedAt) / 1000;
        if (dtSec > 0) {
          if (decoded.value === prev.angleDeg && dtSec >= ZERO_DELTA_SNAP_SEC) {
            speedDegPerSec = 0;
          } else {
            const instVel = (decoded.value - prev.angleDeg) / dtSec;
            speedDegPerSec =
              prev.speedDegPerSec * (1 - VELOCITY_EMA_ALPHA) + instVel * VELOCITY_EMA_ALPHA;
          }
        } else {
          speedDegPerSec = prev.speedDegPerSec;
        }
      }

      this.ports.set(decoded.port, {
        portId: decoded.port,
        angleDeg: decoded.value,
        speedDegPerSec,
        updatedAt: now,
      });
    }

    return decoded;
  }

  getPortTelemetry(portId: number, now = Date.now()): MotorTelemetry | null {
    const entry = this.ports.get(portId);
    if (!entry) {
      return null;
    }
    const isIdle = now - entry.updatedAt >= IDLE_ZERO_TIMEOUT_MS;
    return {
      ...entry,
      speedDegPerSec: isIdle ? 0 : entry.speedDegPerSec,
    };
  }

  getBatteryPct(): number | null {
    return this.batteryPct;
  }

  getTemperatureDeciC(): number | null {
    return this.temperatureDeciC;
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

  reset(): void {
    this.hubProperties = {};
    this.attachedIo = {};
    this.batteryPct = null;
    this.temperatureDeciC = null;
    this.ports.clear();
  }
}
