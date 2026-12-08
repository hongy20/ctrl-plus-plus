import { getVehicleProfile } from '../core/catalog.ts';
import {
  DEFAULT_LEGO_SET_ID,
  DRIVE_ACC_TIME_MS,
  DRIVE_DEC_TIME_MS,
  GATT_WRITE_TIMEOUT_MS,
  HOLD_BRAKE_SPEED_MPS,
  HUB_IMU_DELTA_DEG,
  HUB_IMU_ORIENTATION_IO_TYPE_ID,
  HUB_TEMP_DELTA_DECI_C,
  HUB_TEMP_PORT,
  HUB_VOLTAGE_DELTA_RAW,
  HUB_VOLTAGE_PORT,
  LOW_BATTERY_CUTOFF_PCT,
  LWP_USE_PROFILE_BOTH,
  SPEED_CAL_TARGET_METERS,
  SPEED_ZERO_DEADBAND_MPS,
  STEER_END_STATE,
  STEER_MAX_POWER,
  STEER_SPEED,
  WATCHDOG_POLL_HZ,
  WATCHDOG_TIMEOUT_MS,
} from '../core/constants.ts';
import { DebugLogger } from '../core/debug-logger.ts';
import {
  type BrakeResult,
  type DriverState,
  type HubAdapter,
  type HubProfile,
  type ImuOrientationTelemetry,
  type MotorTelemetry,
  type SteeringCalibrationResult,
  type VehicleProfile,
} from '../core/contracts.ts';
import {
  getOrCreateHubProfile,
  listRememberedHubs,
  onHubCalibrationEpochChange,
} from '../core/storage.ts';
import {
  encodeGoToAbsolutePosition,
  encodeHubProperty,
  encodePortInputFormatSetup,
  encodePortValueRequest,
  encodeSetAccTime,
  encodeSetDecTime,
  encodeSetHubLed,
  encodeStartPower,
  encodeStartSpeed,
} from '../lwp/codec.ts';
import { BrakeController } from './braking.ts';
import {
  SpeedCalibrationSession,
  moveSteerAndWait,
  runSteeringCalibrationFlow,
} from './calibration.ts';
import { DriveStallMonitor } from './drive-stall.ts';
import { assertActionAllowed, type DriverAction } from './state-machine.ts';
import {
  TelemetryStore,
  computeMaxSpeedMps,
  computeSpeedCalTargetDeg,
  computeSpeedMpsFromDegPerSec,
  computeTheoreticalMeters,
  type AttachedIoInfo,
} from './telemetry.ts';
import { AbortRegistry, HeartbeatPoller, WatchdogTimer } from './watchdog.ts';

const HANDSHAKE_BATTERY_TIMEOUT_MS = 3000;
const DISCONNECT_HOLD_POLL_MS = 25;
const WATCHDOG_POLL_SKIP_WINDOW_MS = 120;

/** Runtime coordinator owning the BLE Hub connection, safety interlocks, calibration, and teleop. */
export class VehicleDriver {
  private readonly adapter: HubAdapter;
  private readonly logger?: DebugLogger;
  private readonly telemetry = new TelemetryStore();
  private readonly watchdog = new WatchdogTimer();
  private readonly poller = new HeartbeatPoller();
  private readonly abortRegistry = new AbortRegistry();
  private readonly brakeController = new BrakeController();
  private readonly speedCal = new SpeedCalibrationSession();
  private readonly driveStall = new DriveStallMonitor();

  private readonly stateListeners = new Set<() => void>();
  private readonly telemetryListeners = new Set<(portId: number, tel: MotorTelemetry) => void>();

  private state: DriverState = 'DISCONNECTED';
  private hubProfile: HubProfile | null = null;
  private vehicleProfile: VehicleProfile = getVehicleProfile(DEFAULT_LEGO_SET_ID);
  private steeringReady = false;
  private lastSteeringCalResult: SteeringCalibrationResult | null = null;
  private activeCalibrationRunId = 0;
  private subscribedImuPort: number | null = null;
  private unexpectedDisconnect = false;
  private lowBatteryCutoff = false;
  private blocked = false;
  private emergencyStopPending = false;
  private disconnecting = false;
  private commandEpoch = 0;
  private commandedSpeedMps = 0;
  private monitoredPort: number | null = null;
  private lastMonitoredTelemetryAt = 0;

  private unsubMessage: (() => void) | null = null;
  private unsubDisconnect: (() => void) | null = null;
  private unsubEpoch: (() => void) | null = null;
  private batteryWaiter: { resolve: (pct: number) => void; reject: (err: Error) => void } | null =
    null;

  constructor(adapter: HubAdapter, logger?: DebugLogger) {
    this.adapter = adapter;
    this.logger = logger;
  }

  getState(): DriverState {
    return this.state;
  }

  getHubProfile(): HubProfile | null {
    return this.hubProfile
      ? { ...this.hubProfile, calibration: { ...this.hubProfile.calibration } }
      : null;
  }

  getVehicleProfile(): VehicleProfile {
    return this.vehicleProfile;
  }

  isSteeringReady(): boolean {
    return this.steeringReady;
  }

  getLastSteeringCalibrationResult(): SteeringCalibrationResult | null {
    if (!this.lastSteeringCalResult) {
      return null;
    }
    return {
      ...this.lastSteeringCalResult,
      profile: {
        ...this.lastSteeringCalResult.profile,
        calibration: { ...this.lastSteeringCalResult.profile.calibration },
      },
    };
  }

  isBlocked(): boolean {
    return this.blocked;
  }

  isSpeedCalibrationCompleted(): boolean {
    return this.speedCal.isCompleted();
  }

  getSpeedCalibrationTheoreticalMeters(): number {
    const bound = this.speedCal.getBoundTheoreticalMeters();
    if (bound !== null) {
      return bound;
    }
    const tireDiameterMm =
      this.hubProfile?.tireDiameterMm ?? this.vehicleProfile.stockTireDiameterMm;
    const targetDeg = computeSpeedCalTargetDeg(
      tireDiameterMm,
      this.vehicleProfile.driveGearRatio,
      SPEED_CAL_TARGET_METERS,
    );
    return computeTheoreticalMeters(targetDeg, tireDiameterMm, this.vehicleProfile.driveGearRatio);
  }

  hasUnexpectedDisconnect(): boolean {
    return this.unexpectedDisconnect;
  }

  clearUnexpectedDisconnect(): void {
    if (this.unexpectedDisconnect) {
      this.unexpectedDisconnect = false;
      this.notify();
    }
  }

  isLowBatteryCutoff(): boolean {
    return this.lowBatteryCutoff;
  }

  getBatteryPct(): number | null {
    return this.telemetry.getBatteryPct();
  }

  getTemperatureDeciC(): number | null {
    return this.telemetry.getTemperatureDeciC();
  }

  getVoltageMv(): number | null {
    return this.telemetry.getVoltageMv();
  }

  getImuTelemetry(): ImuOrientationTelemetry | null {
    return this.telemetry.getImuTelemetry();
  }

  getHeadingDeg(): number | null {
    return this.telemetry.getHeadingDeg();
  }

  getDriveTelemetry(): MotorTelemetry | null {
    return this.telemetry.getPortTelemetry(this.vehicleProfile.drivePort);
  }

  getSteerTelemetry(): MotorTelemetry | null {
    return this.telemetry.getPortTelemetry(this.vehicleProfile.steerPort);
  }

  getMaxSpeedMps(): number {
    if (!this.hubProfile) {
      return computeMaxSpeedMps(
        this.vehicleProfile,
        this.vehicleProfile.stockTireDiameterMm,
        1.0,
      );
    }
    return computeMaxSpeedMps(
      this.vehicleProfile,
      this.hubProfile.tireDiameterMm,
      this.hubProfile.calibration.kCal,
    );
  }

  getCurrentSpeedMps(): number {
    const driveTel = this.getDriveTelemetry();
    if (!driveTel) {
      return 0;
    }
    const tireDiameterMm =
      this.hubProfile?.tireDiameterMm ?? this.vehicleProfile.stockTireDiameterMm;
    const kCal = this.hubProfile?.calibration.kCal ?? 1.0;
    const speedMps = computeSpeedMpsFromDegPerSec(
      driveTel.speedDegPerSec,
      this.vehicleProfile,
      tireDiameterMm,
      kCal,
    );
    return Math.abs(speedMps) < SPEED_ZERO_DEADBAND_MPS ? 0 : speedMps;
  }

  getHubProperties(): Record<number, string | number | Uint8Array> {
    return this.telemetry.getHubProperties();
  }

  getAttachedIo(): Record<number, AttachedIoInfo> {
    return this.telemetry.getAttachedIo();
  }

  subscribe(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  async refreshHubProfile(): Promise<void> {
    if (!this.hubProfile) {
      return;
    }
    const found = listRememberedHubs().find((h) => h.hubId === this.hubProfile?.hubId);
    if (found) {
      this.hubProfile = found;
      this.vehicleProfile = getVehicleProfile(found.legoSetId);
      this.telemetry.setImuConfig(
        this.vehicleProfile.imuYawAxis,
        this.vehicleProfile.imuYawPolarity,
      );
      if (
        found.calibration.leftLimit === null ||
        found.calibration.rightLimit === null ||
        found.calibration.centerPos === null
      ) {
        this.steeringReady = false;
        this.lastSteeringCalResult = null;
      }
      this.notify();
    }
  }

  async connect(): Promise<void> {
    if (this.disconnecting) {
      throw new Error('Cannot connect while disconnecting.');
    }
    assertActionAllowed(this.state, 'connect');

    this.transitionState('CONNECTING');
    this.activeCalibrationRunId += 1;
    this.unexpectedDisconnect = false;
    this.lowBatteryCutoff = false;
    this.blocked = false;
    this.steeringReady = false;
    this.lastSteeringCalResult = null;
    this.subscribedImuPort = null;
    this.emergencyStopPending = false;
    this.commandedSpeedMps = 0;
    this.driveStall.reset();
    this.telemetry.reset();
    this.notify();

    this.attachAdapterListeners();

    try {
      await this.adapter.connect();
      const freshBatteryPromise = this.awaitFreshBattery();
      freshBatteryPromise.catch(() => undefined);

      const hubId = this.adapter.getHubId() ?? 'unknown-hub';
      const hubName = this.adapter.getHubName() ?? 'Technic Hub';

      // Volatile Hub Property queries (0x01..0x0D) and Battery update subscription (0x06)
      for (let prop = 0x01; prop <= 0x0d; prop += 1) {
        await this.sendOrdinary(encodeHubProperty(prop, 0x05));
      }
      await this.sendOrdinary(encodeHubProperty(0x06, 0x02));

      const profile = await getOrCreateHubProfile(hubId, hubName);
      this.hubProfile = profile;
      this.vehicleProfile = getVehicleProfile(profile.legoSetId);
      this.telemetry.setImuConfig(
        this.vehicleProfile.imuYawAxis,
        this.vehicleProfile.imuYawPolarity,
      );

      await this.sendOrdinary(encodeSetHubLed(profile.ledColor));
      await this.sendOrdinary(
        encodePortInputFormatSetup(this.vehicleProfile.drivePort, 0x02, 1, true),
      );
      await this.sendOrdinary(
        encodePortInputFormatSetup(this.vehicleProfile.steerPort, 0x02, 1, true),
      );
      await this.sendOrdinary(
        encodePortInputFormatSetup(HUB_TEMP_PORT, 0x00, HUB_TEMP_DELTA_DECI_C, true),
      );
      await this.sendOrdinary(encodePortValueRequest(HUB_TEMP_PORT));
      await this.sendOrdinary(
        encodePortInputFormatSetup(HUB_VOLTAGE_PORT, 0x00, HUB_VOLTAGE_DELTA_RAW, true),
      );
      await this.sendOrdinary(encodePortValueRequest(HUB_VOLTAGE_PORT));
      const imuPort = this.telemetry.getImuOrientationPort();
      if (this.subscribedImuPort !== imuPort) {
        this.subscribedImuPort = imuPort;
        await this.sendOrdinary(
          encodePortInputFormatSetup(imuPort, 0x00, HUB_IMU_DELTA_DEG, true),
        );
        await this.sendOrdinary(encodePortValueRequest(imuPort));
      }
      await this.sendOrdinary(
        encodeSetAccTime(this.vehicleProfile.drivePort, DRIVE_ACC_TIME_MS),
      );
      await this.sendOrdinary(
        encodeSetDecTime(this.vehicleProfile.drivePort, DRIVE_DEC_TIME_MS),
      );

      const batteryPct = await freshBatteryPromise;
      this.attachEpochListener(profile.hubId);

      if (batteryPct < LOW_BATTERY_CUTOFF_PCT) {
        this.lowBatteryCutoff = true;
        await this.emergencyStop();
        return;
      }

      this.transitionState('READY');
      this.notify();
    } catch (error) {
      this.rejectBatteryWaiter(error instanceof Error ? error : new Error(String(error)));
      this.detachAllListeners();
      this.speedCal.abort('Disconnected during handshake.');
      this.driveStall.reset();
      this.telemetry.reset();
      this.hubProfile = null;
      this.steeringReady = false;
      this.lastSteeringCalResult = null;
      this.subscribedImuPort = null;
      this.lowBatteryCutoff = false;
      this.blocked = false;
      await this.adapter.disconnect().catch(() => undefined);
      this.transitionState('DISCONNECTED');
      this.notify();
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.state === 'DISCONNECTED' && !this.adapter.isConnected()) {
      return;
    }

    this.disconnecting = true;
    this.commandEpoch += 1;
    this.activeCalibrationRunId += 1;
    this.brakeController.cancel();
    this.speedCal.abort('Disconnected.');
    this.abortRegistry.abortAll();
    this.stopWatchdog();
    this.commandedSpeedMps = 0;
    this.blocked = false;
    this.driveStall.reset();
    this.rejectBatteryWaiter(new Error('Disconnected during handshake.'));
    this.notify();

    try {
      if (this.adapter.isConnected()) {
        let brakeSent = false;
        try {
          await this.sendEmergency(encodeStartPower(this.vehicleProfile.drivePort, 127));
          await this.sendEmergency(encodeStartPower(this.vehicleProfile.steerPort, 0));
          brakeSent = true;
        } catch {
          brakeSent = false;
        }

        if (brakeSent && Math.abs(this.getCurrentSpeedMps()) >= HOLD_BRAKE_SPEED_MPS) {
          await this.waitUntilStoppedOrTimeout();
        }

        await this.adapter.disconnect().catch(() => undefined);
      }
    } finally {
      this.detachAllListeners();
      this.driveStall.reset();
      this.telemetry.reset();
      this.hubProfile = null;
      this.steeringReady = false;
      this.lastSteeringCalResult = null;
      this.subscribedImuPort = null;
      this.lowBatteryCutoff = false;
      this.blocked = false;
      this.emergencyStopPending = false;
      this.unexpectedDisconnect = false;
      this.disconnecting = false;
      this.transitionState('DISCONNECTED');
      this.notify();
    }
  }

  async setSpeed(targetMps: number): Promise<void> {
    this.assertCanControl('setSpeed');
    if (typeof targetMps !== 'number' || !Number.isFinite(targetMps)) {
      throw new Error('targetMps must be a finite number.');
    }

    const wasBlocked = this.blocked;
    this.blocked = false;
    this.brakeController.cancel();
    const epoch = ++this.commandEpoch;
    const speedPct = this.mapMpsToSpeedPct(targetMps);
    const effectiveCommanded = speedPct === 0 ? 0 : targetMps;
    this.commandedSpeedMps = effectiveCommanded;
    this.driveStall.onCommandedSpeed(effectiveCommanded, Date.now());
    if (wasBlocked) {
      this.notify();
    }

    if (speedPct !== 0 && !this.watchdog.isArmed()) {
      this.startWatchdog(this.vehicleProfile.drivePort);
    }

    await this.sendOrdinary(
      encodeStartSpeed(this.vehicleProfile.drivePort, speedPct, 100, LWP_USE_PROFILE_BOTH),
    );

    if (
      this.commandEpoch !== epoch ||
      this.disconnecting ||
      this.state === 'EMERGENCY_STOP' ||
      this.state === 'DISCONNECTED'
    ) {
      return;
    }

    if (speedPct === 0) {
      this.commandedSpeedMps = 0;
      this.driveStall.reset();
      this.stopWatchdog();
      this.transitionState('READY');
    } else {
      this.transitionState('DRIVING');
    }
    this.notify();
  }

  async setSteering(angleNorm: number): Promise<void> {
    this.assertCanControl('setSteering');
    if (typeof angleNorm !== 'number' || !Number.isFinite(angleNorm)) {
      throw new Error('angleNorm must be a finite number.');
    }

    const cal = this.hubProfile?.calibration;
    if (
      !this.steeringReady ||
      !cal ||
      cal.leftLimit === null ||
      cal.rightLimit === null ||
      cal.centerPos === null
    ) {
      throw new Error('Steering is not calibrated and ready for this session.');
    }

    const clamped = Math.max(-1, Math.min(1, angleNorm));
    const signedNorm = clamped * this.vehicleProfile.steerPolarity;
    const clampRatio = this.hubProfile?.steeringClampRatio ?? 1.0;

    const targetPos =
      signedNorm >= 0
        ? Math.round(cal.centerPos + signedNorm * (cal.rightLimit - cal.centerPos) * clampRatio)
        : Math.round(cal.centerPos + signedNorm * (cal.centerPos - cal.leftLimit) * clampRatio);

    await this.sendOrdinary(
      encodeGoToAbsolutePosition(
        this.vehicleProfile.steerPort,
        targetPos,
        STEER_SPEED,
        STEER_MAX_POWER,
        STEER_END_STATE,
        0,
      ),
    );
  }

  async brake(intensity?: number, targetSpeedMps = 0): Promise<BrakeResult> {
    this.assertCanControl('brake');
    const defaultIntensity =
      this.hubProfile?.defaultBrakeIntensity ?? this.vehicleProfile.defaultBrakeIntensity;
    let lastSentSpeedPct: number | null = null;

    return this.brakeController.brake(intensity, targetSpeedMps, {
      defaultBrakeIntensity: defaultIntensity,
      getLiveSpeedMps: () => this.getCurrentSpeedMps(),
      getCommandedSpeedMps: () => this.commandedSpeedMps,
      onAccepted: () => {
        if (this.blocked) {
          this.blocked = false;
          this.notify();
        }
      },
      sendDriveSpeed: async (mps) => {
        const epoch = this.commandEpoch;
        const speedPct = this.mapMpsToSpeedPct(mps);
        const effectiveCommanded = speedPct === 0 ? 0 : mps;
        this.commandedSpeedMps = effectiveCommanded;
        this.driveStall.onCommandedSpeed(effectiveCommanded, Date.now());
        if (speedPct !== lastSentSpeedPct) {
          await this.sendOrdinary(
            encodeStartSpeed(this.vehicleProfile.drivePort, speedPct, 100, 0),
          );
          lastSentSpeedPct = speedPct;
        }
        if (this.commandEpoch === epoch && this.state === 'READY' && speedPct !== 0) {
          this.transitionState('DRIVING');
          this.notify();
        }
      },
      sendBrakeHold: async () => {
        await this.sendOrdinary(encodeStartPower(this.vehicleProfile.drivePort, 127));
      },
      onStopped: () => {
        this.commandedSpeedMps = 0;
        this.driveStall.reset();
        this.stopWatchdog();
        if (this.state === 'DRIVING' || this.state === 'READY') {
          this.transitionState('READY');
          this.notify();
        }
      },
    });
  }

  async runSteeringCalibration(): Promise<SteeringCalibrationResult> {
    if (this.disconnecting) {
      throw new Error('Cannot run steering calibration while disconnecting.');
    }
    if (this.lowBatteryCutoff) {
      throw new Error('Cannot run steering calibration during low-battery cutoff.');
    }
    assertActionAllowed(this.state, 'runSteeringCalibration');
    if (!this.hubProfile) {
      throw new Error('Cannot run steering calibration without an active hub profile.');
    }

    const activeHub = this.hubProfile;
    const runId = ++this.activeCalibrationRunId;
    this.driveStall.reset();
    this.transitionState('CALIBRATING');
    this.steeringReady = false;
    this.lastSteeringCalResult = null;
    this.notify();
    this.startWatchdog(this.vehicleProfile.steerPort);

    try {
      const result = await runSteeringCalibrationFlow({
        hubId: activeHub.hubId,
        drivePort: this.vehicleProfile.drivePort,
        drivePolarity: this.vehicleProfile.drivePolarity,
        steerPort: this.vehicleProfile.steerPort,
        steerPolarity: this.vehicleProfile.steerPolarity,
        tireDiameterMm: activeHub.tireDiameterMm,
        driveGearRatio: this.vehicleProfile.driveGearRatio,
        send: (packet) => this.sendOrdinary(packet),
        getPortTelemetry: (portId) => this.telemetry.getPortTelemetry(portId),
        getHeadingDeg: () => this.telemetry.getHeadingDeg(),
        subscribeTelemetry: (listener) => this.subscribeTelemetry(listener),
        registerAbort: (cleanup) => this.abortRegistry.register(cleanup),
        onPhaseChange: (phase) => {
          if (
            this.activeCalibrationRunId !== runId ||
            this.disconnecting ||
            this.state !== 'CALIBRATING'
          ) {
            return;
          }
          const nextPort =
            phase === 'roll-trim'
              ? this.vehicleProfile.drivePort
              : this.vehicleProfile.steerPort;
          if (this.monitoredPort !== nextPort) {
            this.startWatchdog(nextPort);
          }
        },
        beforeCommit: () => {
          if (
            this.activeCalibrationRunId !== runId ||
            this.disconnecting ||
            this.lowBatteryCutoff ||
            this.state !== 'CALIBRATING' ||
            !this.adapter.isConnected()
          ) {
            throw new Error('Steering calibration aborted before save completed.');
          }
        },
        onCommitted: (profile) => {
          this.hubProfile = profile;
          this.steeringReady = true;
        },
      });
      if (this.activeCalibrationRunId !== runId) {
        throw new Error('Steering calibration superseded before completion.');
      }
      this.lastSteeringCalResult = result;
      if (!this.disconnecting && this.state === 'CALIBRATING') {
        this.transitionState('READY');
        this.notify();
      }
      return result;
    } catch (error) {
      if (
        this.activeCalibrationRunId === runId &&
        !this.disconnecting &&
        this.state === 'CALIBRATING'
      ) {
        this.transitionState('READY');
        this.notify();
      }
      throw error;
    } finally {
      if (this.activeCalibrationRunId === runId) {
        this.stopWatchdog();
      }
    }
  }

  async startSpeedCalibration(): Promise<void> {
    if (this.disconnecting) {
      throw new Error('Cannot start speed calibration while disconnecting.');
    }
    if (this.lowBatteryCutoff) {
      throw new Error('Cannot start speed calibration during low-battery cutoff.');
    }
    assertActionAllowed(this.state, 'startSpeedCalibration');
    if (!this.hubProfile) {
      throw new Error('Cannot start speed calibration without an active hub profile.');
    }

    const activeHub = this.hubProfile;
    const centerPos = activeHub.calibration.centerPos;
    if (!this.steeringReady || centerPos === null) {
      throw new Error('Run steering calibration before starting 1m speed calibration.');
    }

    const targetDeg = computeSpeedCalTargetDeg(
      activeHub.tireDiameterMm,
      this.vehicleProfile.driveGearRatio,
    );
    if (!Number.isFinite(targetDeg) || targetDeg < 1) {
      throw new Error(`Invalid speed calibration target displacement: ${targetDeg}°.`);
    }

    const runId = ++this.activeCalibrationRunId;
    this.driveStall.reset();
    this.transitionState('CALIBRATING');
    this.notify();
    this.startWatchdog(this.vehicleProfile.drivePort);

    try {
      await moveSteerAndWait(
        {
          steerPort: this.vehicleProfile.steerPort,
          send: (packet) => this.sendOrdinary(packet),
          getPortTelemetry: (portId) => this.telemetry.getPortTelemetry(portId),
          subscribeTelemetry: (listener) => this.subscribeTelemetry(listener),
          registerAbort: (cleanup) => this.abortRegistry.register(cleanup),
          isAborted: () =>
            this.activeCalibrationRunId !== runId ||
            this.disconnecting ||
            this.state !== 'CALIBRATING'
              ? new Error('Speed calibration aborted.')
              : null,
        },
        centerPos,
        STEER_SPEED,
        STEER_MAX_POWER,
      );
      if (
        this.activeCalibrationRunId !== runId ||
        this.disconnecting ||
        this.state !== 'CALIBRATING'
      ) {
        throw new Error('Speed calibration aborted.');
      }

      await this.speedCal.start({
        hubId: activeHub.hubId,
        drivePort: this.vehicleProfile.drivePort,
        drivePolarity: this.vehicleProfile.drivePolarity,
        tireDiameterMm: activeHub.tireDiameterMm,
        driveGearRatio: this.vehicleProfile.driveGearRatio,
        send: (packet) => this.sendOrdinary(packet),
        getPortTelemetry: (portId) => this.telemetry.getPortTelemetry(portId),
        subscribeTelemetry: (listener) => this.subscribeTelemetry(listener),
        registerAbort: (cleanup) => this.abortRegistry.register(cleanup),
      });
      if (this.activeCalibrationRunId === runId) {
        this.notify();
      }
    } catch (error) {
      if (
        this.activeCalibrationRunId === runId &&
        !this.disconnecting &&
        this.state === 'CALIBRATING'
      ) {
        this.transitionState('READY');
        this.notify();
      }
      throw error;
    } finally {
      if (this.activeCalibrationRunId === runId) {
        this.stopWatchdog();
      }
    }
  }

  async saveSpeedCalibration(measuredMeters: number): Promise<HubProfile> {
    if (this.disconnecting) {
      throw new Error('Cannot save speed calibration while disconnecting.');
    }
    if (this.lowBatteryCutoff) {
      throw new Error('Cannot save speed calibration during low-battery cutoff.');
    }
    assertActionAllowed(this.state, 'saveSpeedCalibration');
    if (!this.adapter.isConnected() || !this.hubProfile) {
      throw new Error('Cannot save speed calibration: hub is not connected.');
    }

    const runId = this.activeCalibrationRunId;
    const updated = await this.speedCal.save(
      measuredMeters,
      this.hubProfile.tireDiameterMm,
      (profile) => {
        this.hubProfile = profile;
      },
      () => {
        if (
          this.activeCalibrationRunId !== runId ||
          this.disconnecting ||
          this.lowBatteryCutoff ||
          this.state !== 'CALIBRATING' ||
          !this.adapter.isConnected()
        ) {
          throw new Error('Speed calibration invalidated before save completed.');
        }
      },
    );

    if (!this.disconnecting && this.adapter.isConnected() && this.state === 'CALIBRATING') {
      this.transitionState('READY');
      this.notify();
    }
    return updated;
  }

  async emergencyStop(): Promise<void> {
    this.commandEpoch += 1;
    this.activeCalibrationRunId += 1;
    this.brakeController.cancel();
    this.speedCal.abort('Emergency stop.');
    this.driveStall.reset();
    this.abortRegistry.abortAll();
    this.stopWatchdog();
    this.commandedSpeedMps = 0;
    this.blocked = false;

    if (this.state === 'DISCONNECTED' || !this.adapter.isConnected()) {
      this.transitionState('DISCONNECTED');
      this.notify();
      return;
    }

    this.transitionState('EMERGENCY_STOP');
    this.emergencyStopPending = true;
    this.notify();

    try {
      await this.sendEmergency(encodeStartPower(this.vehicleProfile.drivePort, 127));
      if (this.adapter.isConnected()) {
        await this.sendEmergency(encodeStartPower(this.vehicleProfile.steerPort, 0));
      }
    } catch {
      // Link loss / emergency write timeout triggers disconnect cleanup via adapter.onDisconnect.
    } finally {
      this.emergencyStopPending = false;
      this.notify();
    }
  }

  async resetEmergencyStop(): Promise<void> {
    if (this.emergencyStopPending) {
      throw new Error('Cannot resume while emergency stop commands are still pending.');
    }
    if (this.disconnecting || this.state === 'DISCONNECTED' || !this.adapter.isConnected()) {
      throw new Error('Cannot resume while BLE hub is disconnected.');
    }
    assertActionAllowed(this.state, 'resetEmergencyStop');
    const batteryPct = this.telemetry.getBatteryPct();
    if (this.lowBatteryCutoff || (batteryPct !== null && batteryPct < LOW_BATTERY_CUTOFF_PCT)) {
      throw new Error(`Cannot resume while battery is below ${LOW_BATTERY_CUTOFF_PCT}%.`);
    }

    this.transitionState('READY');
    this.notify();
  }

  private assertCanControl(operation: DriverAction): void {
    if (this.disconnecting) {
      throw new Error(`Cannot call ${operation} while disconnecting.`);
    }
    if (this.lowBatteryCutoff) {
      throw new Error(`Cannot call ${operation} during low-battery cutoff.`);
    }
    assertActionAllowed(this.state, operation);
    if (!this.adapter.isConnected() || !this.hubProfile) {
      throw new Error(`Cannot call ${operation}: hub is not connected.`);
    }
  }

  private mapMpsToSpeedPct(targetMps: number): number {
    const maxSpeedMps = this.getMaxSpeedMps();
    if (maxSpeedMps <= 0 || targetMps === 0) {
      return 0;
    }
    const ratio = Math.max(-1, Math.min(1, targetMps / maxSpeedMps));
    return Math.round(ratio * 100) * this.vehicleProfile.drivePolarity;
  }

  private sendOrdinary(packet: Uint8Array): Promise<void> {
    const remainingBudget = this.watchdog.getRemainingBudgetMs();
    const timeoutMs =
      remainingBudget !== null
        ? Math.min(GATT_WRITE_TIMEOUT_MS, remainingBudget)
        : GATT_WRITE_TIMEOUT_MS;
    return this.adapter.send(packet, { priority: 'ordinary', timeoutMs });
  }

  private sendEmergency(packet: Uint8Array): Promise<void> {
    return this.adapter.send(packet, { priority: 'emergency', timeoutMs: GATT_WRITE_TIMEOUT_MS });
  }

  private startWatchdog(portId: number): void {
    this.monitoredPort = portId;
    this.lastMonitoredTelemetryAt = 0;
    this.watchdog.arm(WATCHDOG_TIMEOUT_MS, () => {
      void this.emergencyStop();
    });
    this.poller.start(1000 / WATCHDOG_POLL_HZ, () => {
      if (!this.adapter.isConnected() || this.state === 'DISCONNECTED' || this.disconnecting) {
        return;
      }
      this.driveStall.expireStale(Date.now());
      if (
        this.lastMonitoredTelemetryAt > 0 &&
        Date.now() - this.lastMonitoredTelemetryAt < WATCHDOG_POLL_SKIP_WINDOW_MS
      ) {
        return;
      }
      return this.sendOrdinary(encodePortValueRequest(portId));
    });
  }

  private stopWatchdog(): void {
    this.monitoredPort = null;
    this.lastMonitoredTelemetryAt = 0;
    this.watchdog.disarm();
    this.poller.stop();
  }

  private attachAdapterListeners(): void {
    this.detachAllListeners();
    this.unsubMessage = this.adapter.onMessage((packet) => this.handleInboundPacket(packet));
    this.unsubDisconnect = this.adapter.onDisconnect(() => this.handleUnexpectedDisconnect());
  }

  private attachEpochListener(hubId: string): void {
    this.unsubEpoch?.();
    this.unsubEpoch = onHubCalibrationEpochChange((changedHubId) => {
      if (changedHubId !== hubId) {
        return;
      }
      const wasCalibrating = this.state === 'CALIBRATING';
      this.activeCalibrationRunId += 1;
      this.steeringReady = false;
      this.lastSteeringCalResult = null;
      this.speedCal.abort('Calibration invalidated by profile reset or change.');
      this.abortRegistry.abortAll();

      const found = listRememberedHubs().find((h) => h.hubId === hubId);
      if (found) {
        this.hubProfile = found;
        this.vehicleProfile = getVehicleProfile(found.legoSetId);
        this.telemetry.setImuConfig(
          this.vehicleProfile.imuYawAxis,
          this.vehicleProfile.imuYawPolarity,
        );
      }

      if (wasCalibrating) {
        this.stopWatchdog();
        if (this.adapter.isConnected() && !this.disconnecting) {
          void this.sendOrdinary(encodeStartPower(this.vehicleProfile.drivePort, 0)).catch(
            () => undefined,
          );
          void this.sendOrdinary(encodeStartPower(this.vehicleProfile.steerPort, 0)).catch(
            () => undefined,
          );
          this.transitionState('READY');
        }
      }
      this.notify();
    });
  }

  private detachAllListeners(): void {
    this.unsubMessage?.();
    this.unsubMessage = null;
    this.unsubDisconnect?.();
    this.unsubDisconnect = null;
    this.unsubEpoch?.();
    this.unsubEpoch = null;
  }

  private handleInboundPacket(packet: Uint8Array): void {
    const decoded = this.telemetry.ingest(packet);

    if (
      decoded.messageType === 0x04 &&
      'port' in decoded &&
      decoded.attached &&
      decoded.ioTypeId === HUB_IMU_ORIENTATION_IO_TYPE_ID &&
      decoded.port !== this.subscribedImuPort &&
      this.adapter.isConnected() &&
      !this.disconnecting
    ) {
      this.subscribedImuPort = decoded.port;
      void this.sendOrdinary(
        encodePortInputFormatSetup(decoded.port, 0x00, HUB_IMU_DELTA_DEG, true),
      )
        .then(() => this.sendOrdinary(encodePortValueRequest(decoded.port)))
        .catch(() => undefined);
    }

    if (
      decoded.messageType === 0x01 &&
      'property' in decoded &&
      decoded.property === 0x06 &&
      typeof decoded.value === 'number'
    ) {
      if (this.batteryWaiter) {
        const waiter = this.batteryWaiter;
        this.batteryWaiter = null;
        waiter.resolve(decoded.value);
      }

      if (decoded.value < LOW_BATTERY_CUTOFF_PCT) {
        this.lowBatteryCutoff = true;
        if (
          this.state !== 'DISCONNECTED' &&
          this.state !== 'CONNECTING' &&
          this.state !== 'EMERGENCY_STOP'
        ) {
          void this.emergencyStop();
        }
      } else {
        this.lowBatteryCutoff = false;
      }
    }

    if (
      decoded.messageType === 0x45 &&
      'port' in decoded &&
      decoded.port !== HUB_TEMP_PORT &&
      decoded.port !== HUB_VOLTAGE_PORT &&
      decoded.port !== this.telemetry.getImuOrientationPort()
    ) {
      if (decoded.port === this.monitoredPort && this.watchdog.isArmed()) {
        this.lastMonitoredTelemetryAt = Date.now();
        this.watchdog.feed();
      }
      const tel = this.telemetry.getPortTelemetry(decoded.port);
      if (tel) {
        for (const listener of Array.from(this.telemetryListeners)) {
          listener(decoded.port, tel);
        }
        if (
          decoded.port === this.vehicleProfile.drivePort &&
          this.state === 'DRIVING' &&
          !this.disconnecting &&
          !this.lowBatteryCutoff
        ) {
          const measuredSpeedMps = this.getCurrentSpeedMps();
          if (
            this.driveStall.evaluate({
              state: this.state,
              commandedSpeedMps: this.commandedSpeedMps,
              measuredSpeedMps,
              frameAtMs: tel.updatedAt,
            })
          ) {
            this.handleDriveStall(measuredSpeedMps);
          }
        }
      }
    }

    this.notify();
  }

  private handleDriveStall(measuredSpeedMps: number): void {
    const prevCommanded = this.commandedSpeedMps;
    this.commandEpoch += 1;
    this.brakeController.cancel();
    this.driveStall.reset();
    this.commandedSpeedMps = 0;
    this.blocked = true;
    this.stopWatchdog();
    this.logger?.record({
      dir: 'state',
      tag: 'drive:stall',
      detail: `Blocked: drive stalled (cmd=${prevCommanded.toFixed(2)} m/s, measured=${measuredSpeedMps.toFixed(3)} m/s)`,
    });
    this.transitionState('READY');
    if (this.adapter.isConnected() && !this.disconnecting) {
      void this.sendOrdinary(encodeStartPower(this.vehicleProfile.drivePort, 127)).catch(
        () => undefined,
      );
    }
  }

  private handleUnexpectedDisconnect(): void {
    if (this.disconnecting || this.state === 'DISCONNECTED') {
      return;
    }
    const wasActive = this.state === 'DRIVING' || this.state === 'CALIBRATING';
    this.commandEpoch += 1;
    this.activeCalibrationRunId += 1;
    this.brakeController.cancel();
    this.speedCal.abort('BLE disconnected.');
    this.driveStall.reset();
    this.abortRegistry.abortAll();
    this.stopWatchdog();
    this.rejectBatteryWaiter(new Error('BLE disconnected during handshake.'));
    this.detachAllListeners();
    this.telemetry.reset();
    this.hubProfile = null;
    this.steeringReady = false;
    this.lastSteeringCalResult = null;
    this.subscribedImuPort = null;
    this.lowBatteryCutoff = false;
    this.blocked = false;
    this.emergencyStopPending = false;
    this.commandedSpeedMps = 0;
    this.unexpectedDisconnect = wasActive;
    this.transitionState('DISCONNECTED');
    this.notify();
  }

  private awaitFreshBattery(): Promise<number> {
    const existing = this.telemetry.getBatteryPct();
    if (existing !== null) {
      return Promise.resolve(existing);
    }
    return new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.batteryWaiter) {
          this.batteryWaiter = null;
          reject(new Error('Timed out waiting for initial Hub battery reading.'));
        }
      }, HANDSHAKE_BATTERY_TIMEOUT_MS);

      this.batteryWaiter = {
        resolve: (pct) => {
          clearTimeout(timer);
          resolve(pct);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
    });
  }

  private rejectBatteryWaiter(error: Error): void {
    if (this.batteryWaiter) {
      const waiter = this.batteryWaiter;
      this.batteryWaiter = null;
      waiter.reject(error);
    }
  }

  private waitUntilStoppedOrTimeout(): Promise<void> {
    return new Promise<void>((resolve) => {
      const startedAt = Date.now();
      const poll = setInterval(() => {
        const stopped = Math.abs(this.getCurrentSpeedMps()) < HOLD_BRAKE_SPEED_MPS;
        const timedOut = Date.now() - startedAt >= WATCHDOG_TIMEOUT_MS;
        const linkLost = !this.adapter.isConnected();
        if (stopped || timedOut || linkLost) {
          clearInterval(poll);
          resolve();
        }
      }, DISCONNECT_HOLD_POLL_MS);
    });
  }

  private subscribeTelemetry(
    listener: (portId: number, tel: MotorTelemetry) => void,
  ): () => void {
    this.telemetryListeners.add(listener);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  private transitionState(next: DriverState): void {
    const prev = this.state;
    if (prev === next) {
      return;
    }
    this.state = next;
    this.logger?.record({
      dir: 'state',
      tag: 'DriverState',
      detail: `${prev} -> ${next}`,
    });
  }

  private notify(): void {
    for (const listener of Array.from(this.stateListeners)) {
      listener();
    }
  }
}
