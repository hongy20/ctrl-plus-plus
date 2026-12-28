import { GATT_WRITE_TIMEOUT_MS, LOW_BATTERY_CUTOFF_PCT } from '../core/constants.ts';
import {
  HUB_LED_COLORS,
  type BrakeMode,
  type BrakeResult,
  type DriverState,
  type HeadingHoldStatus,
  type HubAdapter,
  type HubLedColor,
  type HubParametersPatch,
  type HubProfile,
  type HubSendOptions,
  type ImuOrientationTelemetry,
  type MotorTelemetry,
  type RecoveryManeuverKind,
  type RecoveryManeuverResult,
  type StallDirection,
  type SteeringCalibrationResult,
  type UTurnDirection,
  type UTurnResult,
  type VehicleProfile,
} from '../core/contracts.ts';
import {
  DebugLogger,
  formatBytesHex,
  type DebugLogEntry,
  type DebugTrace,
} from '../core/debug-logger.ts';
import {
  forgetHub,
  listRememberedHubs,
  resetHubCalibration,
  updateHubParameters,
} from '../core/storage.ts';
import { assertActionAllowed, canPerformAction } from '../driver/state-machine.ts';
import type { AttachedIoInfo } from '../driver/telemetry.ts';
import { VehicleDriver } from '../driver/vehicle-driver.ts';
import { decodeLwpMessage, encodeSetHubLed } from '../lwp/codec.ts';

export interface SessionCapabilities {
  canConnect: boolean;
  canDisconnect: boolean;
  canSetLed: boolean;
  canCalibrate: boolean;
  canStartDistanceCalibration: boolean;
  canSaveDistanceCalibration: boolean;
  canDrive: boolean;
  canSteer: boolean;
  canBrake: boolean;
  canEmergencyStop: boolean;
  canResume: boolean;
  canRunUTurn: boolean;
  canRunRecoveryManeuver: boolean;
}

class LoggingHubAdapter implements HubAdapter {
  private readonly inner: HubAdapter;
  private readonly logger: DebugLogger;

  constructor(inner: HubAdapter, logger: DebugLogger) {
    this.inner = inner;
    this.logger = logger;

    this.inner.onMessage((packet) => {
      if (this.logger.isEnabled()) {
        this.logger.record({
          dir: 'rx',
          tag: 'rx',
          hex: formatBytesHex(packet),
          decoded: decodeLwpMessage(packet),
        });
      }
    });

    this.inner.onDisconnect(() => {
      this.logger.record({
        dir: 'err',
        tag: 'ble:disconnect',
        detail: 'Unexpected BLE disconnect',
      });
    });
  }

  connect(): Promise<void> {
    return this.inner.connect();
  }

  disconnect(): Promise<void> {
    return this.inner.disconnect();
  }

  isConnected(): boolean {
    return this.inner.isConnected();
  }

  getHubId(): string | null {
    return this.inner.getHubId();
  }

  getHubName(): string | null {
    return this.inner.getHubName();
  }

  async send(packet: Uint8Array, options?: HubSendOptions): Promise<void> {
    const hex = this.logger.isEnabled() ? formatBytesHex(packet) : undefined;
    if (this.logger.isEnabled()) {
      this.logger.record({
        dir: 'tx',
        tag: options?.priority === 'emergency' ? 'tx:emergency' : 'tx',
        hex,
      });
    }
    try {
      await this.inner.send(packet, options);
    } catch (error) {
      if (this.logger.isEnabled()) {
        this.logger.record({
          dir: 'err',
          tag: 'tx:error',
          hex,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
      throw error;
    }
  }

  onMessage(handler: (data: Uint8Array) => void): () => void {
    return this.inner.onMessage(handler);
  }

  onDisconnect(handler: () => void): () => void {
    return this.inner.onDisconnect(handler);
  }
}

/** UI-facing vehicle session facade isolating lower-level LWP & driver internals. */
export class VehicleSession {
  private readonly adapter: LoggingHubAdapter;
  private readonly driver: VehicleDriver;
  private readonly logger: DebugLogger;

  public readonly hub: {
    connect: () => Promise<void>;
    disconnect: () => Promise<void>;
    setLed: (color: HubLedColor) => Promise<void>;
    updateParameters: (hubId: string, patch: HubParametersPatch) => Promise<HubProfile>;
    getProfile: () => HubProfile | null;
    getVehicleProfile: () => VehicleProfile;
    listRemembered: () => HubProfile[];
    forget: (hubId: string) => Promise<void>;
    getBatteryPct: () => number | null;
    getHubBatteryPct: () => number | null;
    getTemperatureDeciC: () => number | null;
    getVoltageMv: () => number | null;
    getImuTelemetry: () => ImuOrientationTelemetry | null;
    getHeadingDeg: () => number | null;
    getProperties: () => Record<number, string | number | Uint8Array>;
    getAttachedIo: () => Record<number, AttachedIoInfo>;
    hasUnexpectedDisconnect: () => boolean;
    clearUnexpectedDisconnect: () => void;
  };

  public readonly calibration: {
    runSteering: () => Promise<SteeringCalibrationResult>;
    getLastSteeringCalibrationResult: () => SteeringCalibrationResult | null;
    startDistance: () => Promise<void>;
    saveDistance: (measuredMeters: number) => Promise<HubProfile>;
    reset: (hubId?: string) => Promise<HubProfile>;
    getDistanceTheoreticalMeters: () => number;
    getWarning: () => string | null;
    clearWarning: () => void;
  };

  public readonly drive: {
    setSpeed: (targetMps: number) => Promise<void>;
    setSteering: (angleNorm: number) => Promise<void>;
    brake: (mode?: BrakeMode) => Promise<BrakeResult>;
    emergencyStop: () => Promise<void>;
    resetEmergencyStop: () => Promise<void>;
    setHeadingHoldEnabled: (enabled: boolean) => void;
    isHeadingHoldEnabled: () => boolean;
    getHeadingHoldStatus: () => HeadingHoldStatus | null;
    isSteeringReady: () => boolean;
    isBlocked: () => boolean;
    getBlockedDirection: () => StallDirection | null;
    isLowBatteryCutoff: () => boolean;
    getDriveTelemetry: () => MotorTelemetry | null;
    getSteerTelemetry: () => MotorTelemetry | null;
    getCurrentSpeedMps: () => number;
    getTargetSpeedMps: () => number;
    getMaxSpeedMps: () => number;
    getCurrentSteerNorm: () => number;
    getTargetSteerNorm: () => number;
    runUTurn: (direction?: UTurnDirection) => Promise<UTurnResult>;
    runRecoveryManeuver: (kind: RecoveryManeuverKind) => Promise<RecoveryManeuverResult>;
    isManeuverActive: () => boolean;
  };

  public readonly debugLog: {
    isEnabled: () => boolean;
    setEnabled: (enabled: boolean) => void;
    getEntries: () => readonly DebugLogEntry[];
    clear: () => void;
    exportTrace: (meta?: Record<string, unknown>) => DebugTrace;
    exportTraceJson: (meta?: Record<string, unknown>) => string;
    subscribe: (listener: () => void) => () => void;
  };

  constructor(adapter: HubAdapter, logger = new DebugLogger()) {
    this.logger = logger;
    this.adapter = new LoggingHubAdapter(adapter, this.logger);
    this.driver = new VehicleDriver(this.adapter, this.logger);

    this.hub = {
      connect: () => this.runLogged('hub.connect', () => this.driver.connect()),
      disconnect: () => this.runLogged('hub.disconnect', () => this.driver.disconnect()),
      setLed: (color) => this.runLogged('hub.setLed', () => this.setHubLed(color), String(color)),
      updateParameters: async (hubId, patch) => {
        const updated = await updateHubParameters(hubId, patch);
        if (this.driver.getHubProfile()?.hubId === hubId) {
          await this.driver.refreshHubProfile();
        }
        return updated;
      },
      getProfile: () => this.driver.getHubProfile(),
      getVehicleProfile: () => this.driver.getVehicleProfile(),
      listRemembered: () => listRememberedHubs(),
      forget: async (hubId) => {
        await forgetHub(hubId);
        await this.driver.refreshHubProfile();
      },
      getBatteryPct: () => this.driver.getBatteryPct(),
      getHubBatteryPct: () => this.driver.getHubBatteryPct(),
      getTemperatureDeciC: () => this.driver.getTemperatureDeciC(),
      getVoltageMv: () => this.driver.getVoltageMv(),
      getImuTelemetry: () => this.driver.getImuTelemetry(),
      getHeadingDeg: () => this.driver.getHeadingDeg(),
      getProperties: () => this.driver.getHubProperties(),
      getAttachedIo: () => this.driver.getAttachedIo(),
      hasUnexpectedDisconnect: () => this.driver.hasUnexpectedDisconnect(),
      clearUnexpectedDisconnect: () => this.driver.clearUnexpectedDisconnect(),
    };

    this.calibration = {
      runSteering: () =>
        this.runLogged('calibration.runSteering', () => this.driver.runSteeringCalibration()),
      getLastSteeringCalibrationResult: () => this.driver.getLastSteeringCalibrationResult(),
      startDistance: () =>
        this.runLogged('calibration.startDistance', () => this.driver.startDistanceCalibration()),
      saveDistance: (measuredMeters) =>
        this.runLogged(
          'calibration.saveDistance',
          () => this.driver.saveDistanceCalibration(measuredMeters),
          String(measuredMeters),
        ),
      reset: async (hubId) => {
        const targetId = hubId ?? this.driver.getHubProfile()?.hubId;
        if (!targetId) {
          throw new Error('No hub specified or connected to reset calibration.');
        }
        const resetProfile = await resetHubCalibration(targetId);
        if (this.driver.getHubProfile()?.hubId === targetId) {
          await this.driver.refreshHubProfile();
        }
        return resetProfile;
      },
      getDistanceTheoreticalMeters: () => this.driver.getDistanceCalibrationTheoreticalMeters(),
      getWarning: () => this.driver.getDistanceCalibrationWarning(),
      clearWarning: () => this.driver.clearDistanceCalibrationWarning(),
    };

    this.drive = {
      setSpeed: (targetMps) =>
        this.runLogged('drive.setSpeed', () => this.driver.setSpeed(targetMps), String(targetMps)),
      setSteering: (angleNorm) =>
        this.runLogged(
          'drive.setSteering',
          () => this.driver.setSteering(angleNorm),
          String(angleNorm),
        ),
      brake: (mode = 'full') =>
        this.runLogged('drive.brake', () => this.driver.brake(mode), mode),
      emergencyStop: () =>
        this.runLogged('drive.emergencyStop', () => this.driver.emergencyStop()),
      resetEmergencyStop: () =>
        this.runLogged('drive.resetEmergencyStop', () => this.driver.resetEmergencyStop()),
      setHeadingHoldEnabled: (enabled) => {
        if (this.logger.isEnabled()) {
          this.logger.record({
            dir: 'cmd',
            tag: 'drive.setHeadingHoldEnabled',
            detail: String(enabled),
          });
        }
        this.driver.setHeadingHoldEnabled(enabled);
      },
      isHeadingHoldEnabled: () => this.driver.isHeadingHoldEnabled(),
      getHeadingHoldStatus: () => this.driver.getHeadingHoldStatus(),
      isSteeringReady: () => this.driver.isSteeringReady(),
      isBlocked: () => this.driver.isBlocked(),
      getBlockedDirection: () => this.driver.getBlockedDirection(),
      isLowBatteryCutoff: () => this.driver.isLowBatteryCutoff(),
      getDriveTelemetry: () => this.driver.getDriveTelemetry(),
      getSteerTelemetry: () => this.driver.getSteerTelemetry(),
      getCurrentSpeedMps: () => this.driver.getCurrentSpeedMps(),
      getTargetSpeedMps: () => this.driver.getTargetSpeedMps(),
      getMaxSpeedMps: () => this.driver.getMaxSpeedMps(),
      getCurrentSteerNorm: () => this.driver.getCurrentSteerNorm(),
      getTargetSteerNorm: () => this.driver.getTargetSteerNorm(),
      runUTurn: (direction = 'left') =>
        this.runLogged('drive.runUTurn', () => this.driver.runUTurn(direction), direction),
      runRecoveryManeuver: (kind) =>
        this.runLogged(
          'drive.runRecoveryManeuver',
          () => this.driver.runRecoveryManeuver(kind),
          kind,
        ),
      isManeuverActive: () => this.driver.isManeuverActive(),
    };

    this.debugLog = {
      isEnabled: () => this.logger.isEnabled(),
      setEnabled: (enabled) => this.logger.setEnabled(enabled),
      getEntries: () => this.logger.getEntries(),
      clear: () => this.logger.clear(),
      exportTrace: (meta) =>
        this.logger.exportTrace({
          state: this.driver.getState(),
          hubId: this.driver.getHubProfile()?.hubId ?? null,
          ...meta,
        }),
      exportTraceJson: (meta) =>
        this.logger.exportTraceJson({
          state: this.driver.getState(),
          hubId: this.driver.getHubProfile()?.hubId ?? null,
          ...meta,
        }),
      subscribe: (listener) => this.logger.subscribe(listener),
    };
  }

  getState(): DriverState {
    return this.driver.getState();
  }

  getCapabilities(): SessionCapabilities {
    const state = this.driver.getState();
    const connected = this.adapter.isConnected();
    const lowBatteryCutoff = this.driver.isLowBatteryCutoff();
    const batteryPct = this.driver.getBatteryPct();
    const batteryOk = !lowBatteryCutoff && (batteryPct === null || batteryPct >= LOW_BATTERY_CUTOFF_PCT);
    const canRunManeuver =
      state === 'READY' &&
      connected &&
      batteryOk &&
      this.driver.isSteeringReady() &&
      !this.driver.isManeuverActive();

    return {
      canConnect: canPerformAction(state, 'connect'),
      canDisconnect: canPerformAction(state, 'disconnect') && connected,
      canSetLed: canPerformAction(state, 'setHubLed') && connected,
      canCalibrate: canPerformAction(state, 'runSteeringCalibration') && connected && batteryOk,
      canStartDistanceCalibration:
        canPerformAction(state, 'startDistanceCalibration') &&
        connected &&
        batteryOk &&
        this.driver.isSteeringReady(),
      canSaveDistanceCalibration:
        canPerformAction(state, 'saveDistanceCalibration') &&
        connected &&
        this.driver.getHubProfile() !== null,
      canDrive: canPerformAction(state, 'setSpeed') && connected && batteryOk,
      canSteer:
        canPerformAction(state, 'setSteering') &&
        connected &&
        batteryOk &&
        this.driver.isSteeringReady(),
      canBrake: canPerformAction(state, 'brake') && connected && batteryOk,
      canEmergencyStop: canPerformAction(state, 'emergencyStop') && connected,
      canResume: canPerformAction(state, 'resetEmergencyStop') && connected && batteryOk,
      // Live heading is subscribed on demand: maneuvers wait for a fresh heading before moving.
      canRunUTurn: canRunManeuver,
      canRunRecoveryManeuver: canRunManeuver,
    };
  }

  subscribe(listener: () => void): () => void {
    return this.driver.subscribe(listener);
  }

  private async setHubLed(color: HubLedColor): Promise<void> {
    const state = this.driver.getState();
    assertActionAllowed(state, 'setHubLed');
    if (!this.adapter.isConnected()) {
      throw new Error('Cannot set Hub LED while disconnected.');
    }
    if (
      typeof color !== 'string' ||
      !(HUB_LED_COLORS as readonly string[]).includes(color)
    ) {
      throw new Error(`Invalid Hub LED color: must be one of ${HUB_LED_COLORS.join(', ')}.`);
    }

    await this.adapter.send(encodeSetHubLed(color), {
      priority: 'ordinary',
      timeoutMs: GATT_WRITE_TIMEOUT_MS,
    });

    const activeHub = this.driver.getHubProfile();
    if (activeHub) {
      await updateHubParameters(activeHub.hubId, { ledColor: color });
      await this.driver.refreshHubProfile();
    }
  }

  private async runLogged<T>(tag: string, fn: () => Promise<T>, detail?: string): Promise<T> {
    if (this.logger.isEnabled()) {
      this.logger.record({ dir: 'cmd', tag, ...(detail !== undefined ? { detail } : {}) });
    }
    try {
      return await fn();
    } catch (error) {
      if (this.logger.isEnabled()) {
        this.logger.record({
          dir: 'err',
          tag: `${tag}:error`,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
      throw error;
    }
  }
}
