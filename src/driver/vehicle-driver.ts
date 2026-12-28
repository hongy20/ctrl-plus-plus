import { estimateBatteryPctFromVoltage } from '../core/battery-curves.ts';
import { getVehicleProfile } from '../core/catalog.ts';
import {
  DEFAULT_LEGO_SET_ID,
  DISTANCE_CAL_IMU_WAIT_MS,
  DISTANCE_CAL_TARGET_METERS,
  DRIVE_ACC_TIME_MS,
  DRIVE_DEC_TIME_MS,
  GATT_WRITE_TIMEOUT_MS,
  HEADING_HOLD_IMU_STALE_MS,
  HEADING_HOLD_LAG_GUARD_DEG,
  HEADING_HOLD_MAX_HZ,
  HEADING_HOLD_MIN_STEP_DEG,
  HEADING_HOLD_PREEMPT_BACKOFF_DEG,
  HEADING_HOLD_STEER_DEADBAND,
  HOLD_BRAKE_SPEED_MPS,
  HUB_IMU_ACCEL_DELTA_RAW,
  HUB_IMU_ACCEL_IO_TYPE_ID,
  HUB_IMU_DELTA_DEG,
  HUB_IMU_ORIENTATION_IO_TYPE_ID,
  HUB_TEMP_DELTA_DECI_C,
  HUB_TEMP_PORT,
  HUB_VOLTAGE_DELTA_RAW,
  HUB_VOLTAGE_PORT,
  LOW_BATTERY_CUTOFF_PCT,
  LWP_USE_PROFILE_BOTH,
  SPEED_ZERO_DEADBAND_MPS,
  RECOVERY_REVERSE_CLEARANCE_METERS,
  STEER_CORRECTION_MIN_INTERVAL_MS,
  STEER_END_STATE,
  STEER_MAX_POWER,
  STEER_RELEASE_POWER,
  STEER_SPEED,
  STEER_STALL_MOTION_MIN_DEG,
  STEER_TARGET_TOLERANCE_DEG,
  TURN_90_TARGET_YAW_DEG,
  TURN_90_YAW_TOLERANCE_DEG,
  UTURN_IMU_WAIT_MS,
  UTURN_TARGET_YAW_DEG,
  UTURN_YAW_TOLERANCE_DEG,
  WATCHDOG_POLL_HZ,
  WATCHDOG_TIMEOUT_MS,
} from '../core/constants.ts';
import { DebugLogger } from '../core/debug-logger.ts';
import {
  RECOVERY_MANEUVER_KINDS,
  type BrakeMode,
  type BrakeResult,
  type DriverState,
  type HeadingHoldDisengageReason,
  type HeadingHoldStatus,
  type HubAdapter,
  type HubProfile,
  type ImuAccelTelemetry,
  type ImuOrientationTelemetry,
  type MotorTelemetry,
  type RecoveryManeuverKind,
  type RecoveryManeuverResult,
  type StallDirection,
  type SteeringCalibrationLimits,
  type SteeringCalibrationResult,
  type UTurnDirection,
  type UTurnResult,
  type VehicleProfile,
} from '../core/contracts.ts';
import {
  commitHubCalibration,
  getHubCalibrationEpoch,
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
  moveSteerAndWait,
  runDistanceCalibrationDrive,
  runSteeringCalibrationFlow,
  runStraightTrackingTrimFlow,
} from './calibration.ts';
import { DriveStallMonitor, type DriveStallReason } from './drive-stall.ts';
import { HeadingHoldController } from './heading-hold.ts';
import { UTurnController } from './maneuvers.ts';
import { assertActionAllowed, canPerformAction, type DriverAction } from './state-machine.ts';
import { SteeringReleaseController } from './steering-release.ts';
import {
  TelemetryStore,
  computeDistanceCalTargetDeg,
  computeMaxSpeedMps,
  computeSpeedMpsFromDegPerSec,
  computeTheoreticalMeters,
  type AttachedIoInfo,
} from './telemetry.ts';
import { AbortRegistry, HeartbeatPoller, WatchdogTimer } from './watchdog.ts';

const HANDSHAKE_BATTERY_TIMEOUT_MS = 3000;
/** Smoothing factor for the idle pack-voltage EMA used for battery percentage. */
const REST_VOLTAGE_EMA_ALPHA = 0.25;
const DISCONNECT_HOLD_POLL_MS = 25;
const WATCHDOG_POLL_SKIP_WINDOW_MS = 120;

/** Runtime coordinator owning the BLE Hub connection, safety interlocks, calibration, and teleop. */
export class VehicleDriver {
  private readonly adapter: HubAdapter;
  private readonly logger?: DebugLogger;
  private readonly telemetry = new TelemetryStore();
  private readonly portWatchdogs = new Map<number, WatchdogTimer>();
  private readonly lastMonitoredTelemetryAt = new Map<number, number>();
  private readonly poller = new HeartbeatPoller();
  private readonly abortRegistry = new AbortRegistry();
  private readonly brakeController = new BrakeController();
  private readonly driveStall = new DriveStallMonitor();
  private readonly headingHold = new HeadingHoldController();
  private readonly steerRelease = new SteeringReleaseController();

  private readonly stateListeners = new Set<() => void>();
  private readonly telemetryListeners = new Set<(portId: number, tel: MotorTelemetry) => void>();
  private readonly imuListeners = new Set<(imu: ImuOrientationTelemetry) => void>();

  private state: DriverState = 'DISCONNECTED';
  private hubProfile: HubProfile | null = null;
  private vehicleProfile: VehicleProfile = getVehicleProfile(DEFAULT_LEGO_SET_ID);
  private sessionSteering: SteeringCalibrationLimits | null = null;
  private lastSteeringCalResult: SteeringCalibrationResult | null = null;
  private userSteerNorm: number | null = null;
  private lastSteerTargetPos: number | null = null;
  private lastSteerCorrectionAt = 0;
  private lastSteerObservedDeg: number | null = null;
  private lastSteerProgressAt = 0;
  private steerCommandEpoch = 0;
  private steerReleaseEpoch = 0;
  private manualSteerInFlightCount = 0;
  private steerCorrectionInFlight = false;
  private headingHoldEnabled = true;
  private headingHoldMode: 'none' | 'driving' | 'distance-cal' = 'none';
  private headingHoldLastSentPos: number | null = null;
  private headingHoldLastWriteAt = 0;
  private headingHoldWriteInFlight = false;
  private headingHoldEngageLogged = false;
  private headingHoldDivergedLatch = false;
  private headingHoldStaleTimer: ReturnType<typeof setTimeout> | null = null;
  private activeCalibrationRunId = 0;
  private imuSubscribedPort: number | null = null;
  private imuSubscriptionEpoch = 0;
  private imuKeepaliveTimer: ReturnType<typeof setTimeout> | null = null;
  private imuKeepaliveInFlight = false;
  private lastImuPollAt = 0;
  private accelSubscribedPort: number | null = null;
  private accelSubscriptionEpoch = 0;
  private accelKeepaliveTimer: ReturnType<typeof setTimeout> | null = null;
  private accelKeepaliveInFlight = false;
  private lastAccelPollAt = 0;
  private distanceCalDrivePhase = false;
  private distanceCalTrimFallbackWarning: string | null = null;
  private distanceCalAbortReason: string | null = null;
  private unexpectedDisconnect = false;
  private lowBatteryCutoff = false;
  /** EMA-smoothed pack voltage sampled only while no motor is running; null until the first idle sample. */
  private restVoltageMv: number | null = null;
  private blocked = false;
  private blockedDirection: StallDirection | null = null;
  private emergencyStopPending = false;
  private disconnecting = false;
  private commandEpoch = 0;
  private commandedSpeedMps = 0;
  private monitoredPorts: number[] = [];
  private activeUTurn: UTurnController | null = null;
  private uTurnStarting = false;
  private uTurnStartToken = 0;
  private uTurnStartCancel: (() => void) | null = null;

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
    return this.sessionSteering !== null;
  }

  setHeadingHoldEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next === this.headingHoldEnabled) {
      return;
    }
    this.headingHoldEnabled = next;
    this.headingHoldDivergedLatch = false;
    if (!next) {
      if (this.headingHold.isEngaged()) {
        this.steerCommandEpoch += 1;
        this.disengageHeadingHold('disabled', true);
      }
    } else if (this.state === 'DRIVING' && this.commandedSpeedMps !== 0) {
      this.maybeEngageDrivingHeadingHold(Date.now());
    } else if (this.state === 'CALIBRATING' && this.distanceCalDrivePhase) {
      this.engageDistanceCalHeadingHold(Date.now());
    }
    this.notify();
  }

  isHeadingHoldEnabled(): boolean {
    return this.headingHoldEnabled;
  }

  getHeadingHoldStatus(): HeadingHoldStatus | null {
    return this.headingHold.getStatus();
  }

  /** True while an autonomous maneuver (U-turn) is starting or owns DRIVING. */
  isManeuverActive(): boolean {
    return this.activeUTurn !== null || this.uTurnStarting;
  }

  /**
   * Closed-loop autonomous U-turn from Ready. Subscribes orientation on demand and waits
   * for a fresh heading before moving any motor; resolves `aborted` on teleop/safety preemption.
   */
  async runUTurn(direction: UTurnDirection = 'left'): Promise<UTurnResult> {
    if (direction !== 'left' && direction !== 'right') {
      throw new Error(`Invalid U-turn direction: ${String(direction)}.`);
    }
    return this.executeClosedLoopManeuver({
      opName: 'runUTurn',
      logTag: 'UTurn',
      logDetail: `dir=${direction}`,
      direction,
      targetSignedYawDeg: UTURN_TARGET_YAW_DEG - UTURN_YAW_TOLERANCE_DEG,
      reverseClearanceMeters: 0,
    });
  }

  /**
   * Closed-loop stall recovery maneuver from Ready. Forward-stall escapes reverse straight
   * up to RECOVERY_REVERSE_CLEARANCE_METERS before turning; reverse-stall pull-outs start forward.
   */
  async runRecoveryManeuver(kind: RecoveryManeuverKind): Promise<RecoveryManeuverResult> {
    if (!(RECOVERY_MANEUVER_KINDS as readonly string[]).includes(kind)) {
      throw new Error(`Invalid recovery maneuver kind: ${String(kind)}.`);
    }
    const config = {
      reverse_left_90: {
        direction: 'left',
        targetSignedYawDeg: TURN_90_TARGET_YAW_DEG - TURN_90_YAW_TOLERANCE_DEG,
        reverseClearanceMeters: RECOVERY_REVERSE_CLEARANCE_METERS,
      },
      reverse_right_90: {
        direction: 'right',
        targetSignedYawDeg: TURN_90_TARGET_YAW_DEG - TURN_90_YAW_TOLERANCE_DEG,
        reverseClearanceMeters: RECOVERY_REVERSE_CLEARANCE_METERS,
      },
      reverse_uturn_180: {
        direction: 'left',
        targetSignedYawDeg: UTURN_TARGET_YAW_DEG - UTURN_YAW_TOLERANCE_DEG,
        reverseClearanceMeters: RECOVERY_REVERSE_CLEARANCE_METERS,
      },
      forward_left_90: {
        direction: 'left',
        targetSignedYawDeg: TURN_90_TARGET_YAW_DEG - TURN_90_YAW_TOLERANCE_DEG,
        reverseClearanceMeters: 0,
      },
      forward_right_90: {
        direction: 'right',
        targetSignedYawDeg: TURN_90_TARGET_YAW_DEG - TURN_90_YAW_TOLERANCE_DEG,
        reverseClearanceMeters: 0,
      },
    } as const satisfies Record<
      RecoveryManeuverKind,
      { direction: UTurnDirection; targetSignedYawDeg: number; reverseClearanceMeters: number }
    >;

    const spec = config[kind];
    const result = await this.executeClosedLoopManeuver({
      opName: 'runRecoveryManeuver',
      logTag: 'RecoveryManeuver',
      logDetail: `kind=${kind}`,
      direction: spec.direction,
      targetSignedYawDeg: spec.targetSignedYawDeg,
      reverseClearanceMeters: spec.reverseClearanceMeters,
    });
    return {
      completed: result.completed,
      reason: result.reason,
      kind,
      legsUsed: result.legsUsed,
      turnedDeg: result.turnedDeg,
      durationMs: result.durationMs,
    };
  }

  private async executeClosedLoopManeuver(params: {
    opName: 'runUTurn' | 'runRecoveryManeuver';
    logTag: string;
    logDetail: string;
    direction: UTurnDirection;
    targetSignedYawDeg: number;
    reverseClearanceMeters: number;
  }): Promise<UTurnResult> {
    this.assertCanStartUTurn(params.opName);

    const startToken = ++this.uTurnStartToken;
    this.uTurnStarting = true;
    this.notify();
    let hasHeading: boolean;
    try {
      this.enableImuNotifications();
      hasHeading = await this.waitForUTurnHeading(startToken);
    } finally {
      if (this.uTurnStartToken === startToken) {
        this.uTurnStartCancel = null;
      }
      this.uTurnStarting = false;
    }

    if (this.uTurnStartToken !== startToken) {
      if (this.state === 'READY' && !this.disconnecting) {
        this.disableImuNotifications();
      }
      this.notify();
      throw new Error(`${params.opName} start was preempted.`);
    }
    try {
      if (!hasHeading || this.telemetry.getHeadingDeg() === null) {
        throw new Error(`Cannot start ${params.opName} without live heading.`);
      }
      this.assertCanStartUTurn(params.opName);
    } catch (error) {
      if (this.state === 'READY' && !this.disconnecting) {
        this.disableImuNotifications();
      }
      this.notify();
      throw error;
    }

    const cal = this.sessionSteering as SteeringCalibrationLimits;
    const hub = this.hubProfile as HubProfile;
    const drivePort = this.vehicleProfile.drivePort;
    const drivePolarity = this.vehicleProfile.drivePolarity;
    const driveGearRatio = this.vehicleProfile.driveGearRatio;

    this.brakeController.cancel();
    this.cancelSteerSettleRelease();
    this.steerCommandEpoch += 1;
    this.headingHoldDivergedLatch = false;
    this.disengageHeadingHold('user_steer', false);
    this.blocked = false;
    this.blockedDirection = null;
    this.driveStall.reset();
    const epoch = ++this.commandEpoch;

    const owns = () =>
      this.activeUTurn === controller &&
      this.commandEpoch === epoch &&
      !this.disconnecting &&
      !this.lowBatteryCutoff &&
      this.state === 'DRIVING' &&
      this.adapter.isConnected();

    const controller: UTurnController = new UTurnController({
      direction: params.direction,
      targetSignedYawDeg: params.targetSignedYawDeg,
      reverseClearanceMeters: params.reverseClearanceMeters,
      getHeadingDeg: () => this.telemetry.getHeadingDeg(),
      getDriveTravelDeg: () => {
        const tel = this.telemetry.getPortTelemetry(drivePort);
        return tel ? tel.angleDeg * drivePolarity : null;
      },
      driveDegToMeters: (deg) =>
        computeTheoreticalMeters(Math.abs(deg), hub.tireDiameterMm, driveGearRatio) *
        hub.calibration.kCal,
      sendDriveSpeed: async (mps) => {
        if (!owns()) return;
        const speedPct = this.mapMpsToSpeedPct(mps);
        const nextCommanded = speedPct === 0 ? 0 : mps;
        const changed = nextCommanded !== this.commandedSpeedMps;
        this.commandedSpeedMps = nextCommanded;
        if (changed) {
          this.notify();
        }
        await this.sendOrdinary(encodeStartSpeed(drivePort, speedPct, 100, 0));
      },
      sendSteer: async (norm) => {
        if (!owns()) return;
        // Non-straight lock clears straight intention so heading hold can never engage mid-maneuver.
        this.userSteerNorm = norm;
        this.steerCommandEpoch += 1;
        this.cancelSteerSettleRelease();
        const targetPos = this.computeSteerTarget(norm, cal);
        const prevTargetPos = this.lastSteerTargetPos;
        this.rememberSteerTarget(targetPos);
        if (prevTargetPos !== targetPos) {
          this.notify();
        }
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
      },
      sendBrakeHold: async () => {
        if (!owns()) return;
        const changed = this.commandedSpeedMps !== 0;
        this.commandedSpeedMps = 0;
        if (changed) {
          this.notify();
        }
        await this.sendOrdinary(encodeStartPower(drivePort, 127));
      },
      subscribeDriveTelemetry: (listener) =>
        this.subscribeTelemetry((portId) => {
          if (portId === drivePort) listener();
        }),
      subscribeImu: (listener) => this.subscribeImu(() => listener()),
    });

    this.activeUTurn = controller;
    this.disableAccelNotifications();
    this.transitionState('DRIVING');
    this.startWatchdog(drivePort);
    this.logger?.record({ dir: 'state', tag: params.logTag, detail: `start ${params.logDetail}` });
    this.notify();

    const result = await controller.run();

    if (this.activeUTurn === controller) {
      this.activeUTurn = null;
      if (!this.disconnecting && this.state === 'DRIVING' && this.commandEpoch === epoch) {
        this.commandedSpeedMps = 0;
        this.driveStall.reset();
        this.stopWatchdog();
        this.userSteerNorm = 0;
        this.steerCommandEpoch += 1;
        this.disableImuNotifications();
        this.disableAccelNotifications();
        this.transitionState('READY');
        this.armSteerSettleRelease(this.steerReleaseEpoch);
      }
    }
    this.logger?.record({
      dir: 'state',
      tag: params.logTag,
      detail: `end reason=${result.reason} legs=${result.legsUsed} turned=${result.turnedDeg.toFixed(1)}° ms=${result.durationMs}`,
    });
    this.notify();
    return result;
  }

  getLastSteeringCalibrationResult(): SteeringCalibrationResult | null {
    return this.lastSteeringCalResult ? { ...this.lastSteeringCalResult } : null;
  }

  isBlocked(): boolean {
    return this.blocked;
  }

  getBlockedDirection(): StallDirection | null {
    return this.blockedDirection;
  }

  getDistanceCalibrationTheoreticalMeters(): number {
    const tireDiameterMm =
      this.hubProfile?.tireDiameterMm ?? this.vehicleProfile.stockTireDiameterMm;
    const targetDeg = computeDistanceCalTargetDeg(
      tireDiameterMm,
      this.vehicleProfile.driveGearRatio,
      DISTANCE_CAL_TARGET_METERS,
    );
    return computeTheoreticalMeters(targetDeg, tireDiameterMm, this.vehicleProfile.driveGearRatio);
  }

  getDistanceCalibrationWarning(): string | null {
    return this.distanceCalTrimFallbackWarning;
  }

  clearDistanceCalibrationWarning(): void {
    if (this.distanceCalTrimFallbackWarning !== null) {
      this.distanceCalTrimFallbackWarning = null;
      this.notify();
    }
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

  /** Chemistry-curved battery estimate from idle voltage; falls back to raw Hub `0x06` before the first idle voltage. */
  getBatteryPct(): number | null {
    if (this.restVoltageMv !== null) {
      return estimateBatteryPctFromVoltage(
        this.restVoltageMv,
        this.hubProfile?.batteryType ?? 'alkaline',
      );
    }
    return this.telemetry.getBatteryPct();
  }

  /** Raw Hub Property `0x06` battery percentage. */
  getHubBatteryPct(): number | null {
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

  getImuAccelTelemetry(): ImuAccelTelemetry | null {
    return this.telemetry.getImuAccelTelemetry();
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

  getTargetSpeedMps(): number {
    return Math.abs(this.commandedSpeedMps) < SPEED_ZERO_DEADBAND_MPS ? 0 : this.commandedSpeedMps;
  }

  /** Returns calibrated vehicle steering position normalized to [-1, +1] (0 when uncalibrated/centered). */
  getCurrentSteerNorm(): number {
    const cal = this.sessionSteering;
    if (!cal) {
      return 0;
    }
    const steerTel = this.getSteerTelemetry();
    if (steerTel) {
      return this.computeActualSteerNorm(steerTel.angleDeg, cal) ?? 0;
    }
    if (this.lastSteerTargetPos !== null) {
      return this.computeActualSteerNorm(this.lastSteerTargetPos, cal) ?? 0;
    }
    return 0;
  }

  /** Returns the latest commanded steering target normalized to [-1, +1] (0 when uncalibrated or no target). */
  getTargetSteerNorm(): number {
    const cal = this.sessionSteering;
    if (!cal || this.lastSteerTargetPos === null) {
      return 0;
    }
    return this.computeActualSteerNorm(this.lastSteerTargetPos, cal) ?? 0;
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
    const prevLegoSetId = this.hubProfile.legoSetId;
    const found = listRememberedHubs().find((h) => h.hubId === this.hubProfile?.hubId);
    if (!found) {
      this.steerCommandEpoch += 1;
      this.cancelSteerSettleRelease();
      this.disengageHeadingHold('epoch', false);
      this.sessionSteering = null;
      this.lastSteeringCalResult = null;
      this.userSteerNorm = null;
      this.clearSteerTarget();
      this.distanceCalTrimFallbackWarning = null;
      this.notify();
      return;
    }
    this.hubProfile = found;
    this.vehicleProfile = getVehicleProfile(found.legoSetId);
    this.telemetry.setImuConfig(
      this.vehicleProfile.imuYawAxis,
      this.vehicleProfile.imuYawPolarity,
    );
    this.evaluateBatteryCutoff();
    if (found.legoSetId !== prevLegoSetId) {
      this.steerCommandEpoch += 1;
      this.cancelSteerSettleRelease();
      this.disengageHeadingHold('epoch', false);
      this.sessionSteering = null;
      this.lastSteeringCalResult = null;
      this.userSteerNorm = null;
      this.clearSteerTarget();
      this.distanceCalTrimFallbackWarning = null;
    }
    this.notify();
  }

  async connect(): Promise<void> {
    if (this.disconnecting) {
      throw new Error('Cannot connect while disconnecting.');
    }
    assertActionAllowed(this.state, 'connect');

    this.transitionState('CONNECTING');
    this.activeCalibrationRunId += 1;
    this.steerCommandEpoch += 1;
    this.manualSteerInFlightCount = 0;
    this.steerCorrectionInFlight = false;
    this.cancelSteerSettleRelease();
    this.headingHoldDivergedLatch = false;
    this.disengageHeadingHold('disconnect', false);
    this.unexpectedDisconnect = false;
    this.lowBatteryCutoff = false;
    this.blocked = false;
    this.blockedDirection = null;
    this.sessionSteering = null;
    this.lastSteeringCalResult = null;
    this.userSteerNorm = null;
    this.clearSteerTarget();
    this.imuSubscribedPort = null;
    this.imuSubscriptionEpoch += 1;
    this.lastImuPollAt = 0;
    this.clearImuKeepaliveTimer();
    this.accelSubscribedPort = null;
    this.accelSubscriptionEpoch += 1;
    this.lastAccelPollAt = 0;
    this.clearAccelKeepaliveTimer();
    this.distanceCalDrivePhase = false;
    this.distanceCalTrimFallbackWarning = null;
    this.emergencyStopPending = false;
    this.commandedSpeedMps = 0;
    this.driveStall.reset();
    this.telemetry.reset();
    this.restVoltageMv = null;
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
      await this.sendOrdinary(
        encodeSetAccTime(this.vehicleProfile.drivePort, DRIVE_ACC_TIME_MS),
      );
      await this.sendOrdinary(
        encodeSetDecTime(this.vehicleProfile.drivePort, DRIVE_DEC_TIME_MS),
      );

      const hubBatteryPct = await freshBatteryPromise;
      this.attachEpochListener(profile.hubId);
      const batteryPct = this.getBatteryPct() ?? hubBatteryPct;

      if (batteryPct < LOW_BATTERY_CUTOFF_PCT) {
        this.lowBatteryCutoff = true;
        await this.emergencyStop();
        return;
      }

      this.transitionState('READY');
      this.notify();
    } catch (error) {
      this.cancelSteerSettleRelease();
      this.rejectBatteryWaiter(error instanceof Error ? error : new Error(String(error)));
      this.detachAllListeners();
      this.driveStall.reset();
      this.telemetry.reset();
      this.restVoltageMv = null;
      this.hubProfile = null;
      this.sessionSteering = null;
      this.lastSteeringCalResult = null;
      this.userSteerNorm = null;
      this.clearSteerTarget();
      this.imuSubscribedPort = null;
      this.imuSubscriptionEpoch += 1;
      this.lastImuPollAt = 0;
      this.clearImuKeepaliveTimer();
      this.accelSubscribedPort = null;
      this.accelSubscriptionEpoch += 1;
      this.lastAccelPollAt = 0;
      this.clearAccelKeepaliveTimer();
      this.distanceCalDrivePhase = false;
      this.distanceCalTrimFallbackWarning = null;
      this.lowBatteryCutoff = false;
      this.blocked = false;
      this.blockedDirection = null;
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

    this.abortUTurn();
    this.disconnecting = true;
    this.commandEpoch += 1;
    this.steerCommandEpoch += 1;
    this.manualSteerInFlightCount = 0;
    this.steerCorrectionInFlight = false;
    this.cancelSteerSettleRelease();
    this.activeCalibrationRunId += 1;
    this.headingHoldDivergedLatch = false;
    this.distanceCalDrivePhase = false;
    this.distanceCalTrimFallbackWarning = null;
    this.brakeController.cancel();
    this.distanceCalAbortReason = 'Disconnected.';
    this.disengageHeadingHold('disconnect', false);
    this.disableImuNotifications(false);
    this.disableAccelNotifications(false);
    this.abortRegistry.abortAll();
    this.stopWatchdog();
    this.commandedSpeedMps = 0;
    this.blocked = false;
      this.blockedDirection = null;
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
      this.restVoltageMv = null;
      this.hubProfile = null;
      this.sessionSteering = null;
      this.lastSteeringCalResult = null;
      this.userSteerNorm = null;
      this.clearSteerTarget();
      this.imuSubscribedPort = null;
      this.imuSubscriptionEpoch += 1;
      this.lastImuPollAt = 0;
      this.clearImuKeepaliveTimer();
      this.accelSubscribedPort = null;
      this.accelSubscriptionEpoch += 1;
      this.lastAccelPollAt = 0;
      this.clearAccelKeepaliveTimer();
      this.distanceCalDrivePhase = false;
      this.distanceCalTrimFallbackWarning = null;
      this.lowBatteryCutoff = false;
      this.blocked = false;
      this.blockedDirection = null;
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

    this.abortUTurn();
    const wasBlocked = this.blocked;
    this.blocked = false;
      this.blockedDirection = null;
    this.brakeController.cancel();
    const epoch = ++this.commandEpoch;
    const prevCommanded = this.commandedSpeedMps;
    const prevDir = prevCommanded === 0 ? 0 : Math.sign(prevCommanded);
    const speedPct = this.mapMpsToSpeedPct(targetMps);
    const effectiveCommanded = speedPct === 0 ? 0 : targetMps;
    const nextDir = effectiveCommanded === 0 ? 0 : Math.sign(effectiveCommanded);
    const directionReversed = prevDir !== 0 && nextDir !== 0 && nextDir !== prevDir;
    this.commandedSpeedMps = effectiveCommanded;
    this.driveStall.onCommandedSpeed(effectiveCommanded, Date.now());
    if (speedPct === 0 || directionReversed) {
      this.steerCommandEpoch += 1;
      this.headingHoldDivergedLatch = false;
      if (directionReversed) {
        this.disengageHeadingHold('stopped', false);
      }
    }
    if (wasBlocked || prevCommanded !== effectiveCommanded) {
      this.notify();
    }

    if (speedPct !== 0 && !this.isWatchdogArmed()) {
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
      this.steerCommandEpoch += 1;
      this.headingHoldDivergedLatch = false;
      this.disengageHeadingHold('stopped', true);
      this.disableImuNotifications();
      this.disableAccelNotifications();
      this.transitionState('READY');
    } else {
      this.transitionState('DRIVING');
      this.enableImuNotifications();
      this.enableAccelNotifications();
      if (prevDir === 0 || directionReversed || !this.headingHold.isEngaged()) {
        this.maybeEngageDrivingHeadingHold(Date.now());
      }
    }
    this.notify();
  }

  async setSteering(angleNorm: number): Promise<void> {
    this.assertCanControl('setSteering');
    if (typeof angleNorm !== 'number' || !Number.isFinite(angleNorm)) {
      throw new Error('angleNorm must be a finite number.');
    }

    const cal = this.sessionSteering;
    if (!cal) {
      throw new Error('Steering is not calibrated and ready for this session.');
    }

    if (this.abortUTurn()) {
      if (this.state === 'DRIVING' && this.commandedSpeedMps === 0) {
        // Preempted while stopped between legs or during steer settle: hand back a parked Ready.
        this.driveStall.reset();
        this.stopWatchdog();
        this.disableImuNotifications();
        this.disableAccelNotifications();
        this.transitionState('READY');
        this.notify();
      } else if (this.state === 'DRIVING' && this.commandedSpeedMps !== 0) {
        this.enableAccelNotifications();
      }
    }

    const clamped = Math.max(-1, Math.min(1, angleNorm));
    const normalizedInput = Object.is(clamped, -0) ? 0 : clamped;
    this.userSteerNorm = normalizedInput;
    this.headingHoldDivergedLatch = false;
    const epoch = ++this.steerCommandEpoch;
    this.cancelSteerSettleRelease();
    const releaseEpoch = this.steerReleaseEpoch;
    const isStraight = Math.abs(normalizedInput) < HEADING_HOLD_STEER_DEADBAND;

    if (!isStraight) {
      this.disengageHeadingHold('user_steer', false);
    } else if (this.state === 'DRIVING' && this.commandedSpeedMps !== 0) {
      if (this.headingHold.isEngaged()) {
        this.disengageHeadingHold('user_steer', false);
      }
      this.headingHoldEngageLogged = false;
      this.maybeEngageDrivingHeadingHold(Date.now());
    }

    const targetPos = this.computeSteerTarget(normalizedInput, cal);
    if (isStraight && this.headingHold.isEngaged()) {
      this.headingHoldLastSentPos = targetPos;
    }

    const prevTargetPos = this.lastSteerTargetPos;
    this.rememberSteerTarget(targetPos);
    if (prevTargetPos !== targetPos) {
      this.notify();
    }
    this.manualSteerInFlightCount += 1;
    try {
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
    } finally {
      this.manualSteerInFlightCount = Math.max(0, this.manualSteerInFlightCount - 1);
    }
    if (this.steerCommandEpoch === epoch && isStraight && this.headingHold.isEngaged()) {
      this.headingHoldLastSentPos = targetPos;
    }
    if (this.steerCommandEpoch === epoch && !this.headingHold.isEngaged() && this.state === 'READY') {
      this.armSteerSettleRelease(releaseEpoch);
    }
  }

  async brake(mode: BrakeMode = 'full'): Promise<BrakeResult> {
    this.assertCanControl('brake');
    if (mode === 'full' || mode === 'step') {
      this.abortUTurn();
    }
    const brakeEpoch = ++this.commandEpoch;
    let lastSentSpeedPct: number | null = null;

    return this.brakeController.brake(mode, {
      getLiveSpeedMps: () => this.getCurrentSpeedMps(),
      getCommandedSpeedMps: () => this.commandedSpeedMps,
      getMaxSpeedMps: () => this.getMaxSpeedMps(),
      onAccepted: () => {
        if (this.blocked) {
          this.blocked = false;
          this.blockedDirection = null;
          this.notify();
        }
      },
      sendDriveSpeed: async (mps) => {
        if (this.commandEpoch !== brakeEpoch) {
          return;
        }
        const speedPct = this.mapMpsToSpeedPct(mps);
        const effectiveCommanded = speedPct === 0 ? 0 : mps;
        const targetChanged = effectiveCommanded !== this.commandedSpeedMps;
        this.commandedSpeedMps = effectiveCommanded;
        this.driveStall.onCommandedSpeed(effectiveCommanded, Date.now());
        if (speedPct !== lastSentSpeedPct) {
          await this.sendOrdinary(
            encodeStartSpeed(this.vehicleProfile.drivePort, speedPct, 100, 0),
          );
          lastSentSpeedPct = speedPct;
        }
        if (this.commandEpoch === brakeEpoch && this.state === 'READY' && speedPct !== 0) {
          this.transitionState('DRIVING');
          this.enableImuNotifications();
          this.enableAccelNotifications();
          this.notify();
        } else if (this.commandEpoch === brakeEpoch && this.state === 'DRIVING' && speedPct !== 0) {
          this.enableAccelNotifications();
          if (targetChanged) {
            this.notify();
          }
        } else if (this.commandEpoch === brakeEpoch && targetChanged) {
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
        this.steerCommandEpoch += 1;
        this.headingHoldDivergedLatch = false;
        this.disengageHeadingHold('stopped', true);
        this.disableImuNotifications();
        this.disableAccelNotifications();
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
    this.steerCommandEpoch += 1;
    this.cancelSteerSettleRelease();
    this.headingHoldDivergedLatch = false;
    this.distanceCalDrivePhase = false;
    this.distanceCalTrimFallbackWarning = null;
    this.disengageHeadingHold('calibration', false);
    this.disableImuNotifications();
    this.disableAccelNotifications();
    this.driveStall.reset();
    this.transitionState('CALIBRATING');
    this.sessionSteering = null;
    this.lastSteeringCalResult = null;
    this.userSteerNorm = null;
    this.clearSteerTarget();
    this.notify();
    this.startWatchdog([this.vehicleProfile.steerPort, this.vehicleProfile.drivePort]);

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
          const nextPorts =
            phase === 'homing-forward'
              ? [this.vehicleProfile.steerPort, this.vehicleProfile.drivePort]
              : [this.vehicleProfile.drivePort];
          const unchanged =
            nextPorts.length === this.monitoredPorts.length &&
            nextPorts.every((port, idx) => port === this.monitoredPorts[idx]);
          if (!unchanged) {
            this.startWatchdog(nextPorts);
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
        onCommitted: (limits) => {
          this.sessionSteering = limits;
          this.userSteerNorm = 0;
          this.clearSteerTarget();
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

  private waitForInitialImu(runId: number, imuSubscribeAt: number): Promise<boolean> {
    if (
      this.activeCalibrationRunId !== runId ||
      this.disconnecting ||
      this.lowBatteryCutoff ||
      this.state !== 'CALIBRATING'
    ) {
      return Promise.reject(new Error('Distance calibration aborted.'));
    }
    if (this.isImuFresh(Date.now())) {
      return Promise.resolve(true);
    }
    const remainingMs = Math.max(0, DISTANCE_CAL_IMU_WAIT_MS - (Date.now() - imuSubscribeAt));
    if (remainingMs <= 0) {
      return Promise.resolve(false);
    }

    return new Promise<boolean>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let unsubImu: (() => void) | null = null;
      let unregisterAbort: (() => void) | null = null;

      const cleanup = () => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        unsubImu?.();
        unsubImu = null;
        unregisterAbort?.();
        unregisterAbort = null;
      };

      const finish = (hasImu: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(hasImu);
      };

      const abortWait = () => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(new Error(this.distanceCalAbortReason ?? 'Distance calibration aborted.'));
      };

      unsubImu = this.subscribeImu(() => {
        finish(true);
      });

      timer = setTimeout(() => {
        finish(this.isImuFresh(Date.now()));
      }, remainingMs);

      unregisterAbort = this.abortRegistry.register(() => {
        abortWait();
      });
    });
  }

  async startDistanceCalibration(): Promise<void> {
    if (this.disconnecting) {
      throw new Error('Cannot start distance calibration while disconnecting.');
    }
    if (this.lowBatteryCutoff) {
      throw new Error('Cannot start distance calibration during low-battery cutoff.');
    }
    assertActionAllowed(this.state, 'startDistanceCalibration');
    if (!this.hubProfile) {
      throw new Error('Cannot start distance calibration without an active hub profile.');
    }

    const activeHub = this.hubProfile;
    const initialLimits = this.sessionSteering ? { ...this.sessionSteering } : null;
    if (initialLimits === null) {
      throw new Error('Run steering calibration before starting 1m distance calibration.');
    }

    const targetDeg = computeDistanceCalTargetDeg(
      activeHub.tireDiameterMm,
      this.vehicleProfile.driveGearRatio,
    );
    if (!Number.isFinite(targetDeg) || targetDeg < 1) {
      throw new Error(`Invalid distance calibration target displacement: ${targetDeg}°.`);
    }

    const expectedEpoch = getHubCalibrationEpoch(activeHub.hubId);
    const runId = ++this.activeCalibrationRunId;
    this.distanceCalTrimFallbackWarning = null;
    this.distanceCalAbortReason = null;
    this.steerCommandEpoch += 1;
    this.cancelSteerSettleRelease();
    this.headingHoldDivergedLatch = false;
    this.distanceCalDrivePhase = false;
    this.disengageHeadingHold('calibration', false);
    this.disableAccelNotifications();
    this.driveStall.reset();
    this.transitionState('CALIBRATING');
    this.notify();
    this.startWatchdog(this.vehicleProfile.drivePort);
    const imuSubscribeAt = Date.now();
    this.enableImuNotifications();

    const checkActiveRun = (): void => {
      if (
        this.activeCalibrationRunId !== runId ||
        this.disconnecting ||
        this.lowBatteryCutoff ||
        this.state !== 'CALIBRATING' ||
        getHubCalibrationEpoch(activeHub.hubId) !== expectedEpoch
      ) {
        throw new Error('Distance calibration aborted.');
      }
    };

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
            this.lowBatteryCutoff ||
            this.state !== 'CALIBRATING'
              ? new Error('Distance calibration aborted.')
              : null,
        },
        initialLimits.centerPos,
        STEER_SPEED,
        STEER_MAX_POWER,
      );
      checkActiveRun();

      const hasImu = await this.waitForInitialImu(runId, imuSubscribeAt);
      checkActiveRun();

      if (hasImu) {
        const trimResult = await runStraightTrackingTrimFlow({
          hubId: activeHub.hubId,
          drivePort: this.vehicleProfile.drivePort,
          drivePolarity: this.vehicleProfile.drivePolarity,
          steerPort: this.vehicleProfile.steerPort,
          steerPolarity: this.vehicleProfile.steerPolarity,
          tireDiameterMm: activeHub.tireDiameterMm,
          driveGearRatio: this.vehicleProfile.driveGearRatio,
          limits: initialLimits,
          send: (packet) => this.sendOrdinary(packet),
          getPortTelemetry: (portId) => this.telemetry.getPortTelemetry(portId),
          subscribeTelemetry: (listener) => this.subscribeTelemetry(listener),
          getImuTelemetry: () => this.telemetry.getImuTelemetry(),
          subscribeImu: (listener) => this.subscribeImu(listener),
          registerAbort: (cleanup) => this.abortRegistry.register(cleanup),
          isAborted: () =>
            this.activeCalibrationRunId !== runId ||
            this.disconnecting ||
            this.lowBatteryCutoff ||
            this.state !== 'CALIBRATING'
              ? new Error('Distance calibration aborted.')
              : null,
        });
        checkActiveRun();

        const updatedLimits: SteeringCalibrationLimits = {
          ...initialLimits,
          centerPos: trimResult.centerPos,
        };
        this.sessionSteering = updatedLimits;
        this.lastSteeringCalResult = { ...updatedLimits };
        this.userSteerNorm = 0;
        this.clearSteerTarget();
        this.logger?.record({
          dir: 'state',
          tag: 'DistanceCal',
          detail: `trim confirmed center=${trimResult.centerPos} attempts=${trimResult.attempts} yaw=${trimResult.measuredYawDeltaDeg.toFixed(1)}°`,
        });
        this.notify();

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
              this.lowBatteryCutoff ||
              this.state !== 'CALIBRATING'
                ? new Error('Distance calibration aborted.')
                : null,
          },
          trimResult.centerPos,
          STEER_SPEED,
          STEER_MAX_POWER,
        );
        checkActiveRun();
      } else {
        this.distanceCalTrimFallbackWarning =
          'Orientation sensor unavailable — skipped straight-tracking trim and drove using homed center.';
        this.logger?.record({
          dir: 'state',
          tag: 'DistanceCal',
          detail: 'trim skipped: orientation sensor unavailable (homed center fallback)',
        });
        this.notify();
      }

      this.userSteerNorm = 0;
      this.headingHoldDivergedLatch = false;
      this.steerCommandEpoch += 1;
      this.distanceCalDrivePhase = true;
      this.engageDistanceCalHeadingHold(Date.now());

      try {
        await runDistanceCalibrationDrive({
          hubId: activeHub.hubId,
          drivePort: this.vehicleProfile.drivePort,
          drivePolarity: this.vehicleProfile.drivePolarity,
          tireDiameterMm: activeHub.tireDiameterMm,
          driveGearRatio: this.vehicleProfile.driveGearRatio,
          send: (packet) => this.sendOrdinary(packet),
          getPortTelemetry: (portId) => this.telemetry.getPortTelemetry(portId),
          subscribeTelemetry: (listener) => this.subscribeTelemetry(listener),
          registerAbort: (cleanup) => this.abortRegistry.register(cleanup),
          isAborted: () =>
            this.activeCalibrationRunId !== runId ||
            this.disconnecting ||
            this.lowBatteryCutoff ||
            this.state !== 'CALIBRATING'
              ? new Error(this.distanceCalAbortReason ?? 'Distance calibration aborted.')
              : null,
        });
      } catch (err) {
        this.distanceCalDrivePhase = false;
        this.steerCommandEpoch += 1;
        this.disengageHeadingHold('calibration', false);
        throw err;
      }

      this.distanceCalDrivePhase = false;
      if (this.activeCalibrationRunId === runId) {
        this.stopWatchdog();
      }
      await commitHubCalibration(
        activeHub.hubId,
        expectedEpoch,
        { kCal: 1.0 },
        (profile) => {
          this.hubProfile = profile;
        },
        () => checkActiveRun(),
      );
      if (
        this.activeCalibrationRunId === runId &&
        !this.disconnecting &&
        this.state === 'CALIBRATING'
      ) {
        this.transitionState('READY');
      }
      this.steerCommandEpoch += 1;
      const wasHeadingHoldEngaged = this.headingHold.isEngaged();
      this.disengageHeadingHold('stopped', true);
      if (!wasHeadingHoldEngaged) {
        this.armSteerSettleRelease(this.steerReleaseEpoch);
      }
      this.disableImuNotifications();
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
        this.distanceCalDrivePhase = false;
        this.stopWatchdog();
        this.disableImuNotifications();
      }
    }
  }

  async saveDistanceCalibration(measuredMeters: number): Promise<HubProfile> {
    if (this.disconnecting) {
      throw new Error('Cannot save distance calibration while disconnecting.');
    }
    assertActionAllowed(this.state, 'saveDistanceCalibration');
    if (!this.adapter.isConnected() || !this.hubProfile) {
      throw new Error('Cannot save distance calibration: hub is not connected.');
    }
    if (
      typeof measuredMeters !== 'number' ||
      !Number.isFinite(measuredMeters) ||
      measuredMeters <= 0
    ) {
      throw new Error('Measured distance must be a finite number greater than 0.');
    }

    const activeHub = this.hubProfile;
    const expectedEpoch = getHubCalibrationEpoch(activeHub.hubId);
    const expectedMeters = this.getDistanceCalibrationTheoreticalMeters();
    const kCal = measuredMeters / expectedMeters;

    const updated = await commitHubCalibration(
      activeHub.hubId,
      expectedEpoch,
      { kCal },
      (profile) => {
        this.hubProfile = profile;
      },
      () => {
        if (
          this.disconnecting ||
          !this.adapter.isConnected() ||
          this.hubProfile?.hubId !== activeHub.hubId ||
          !canPerformAction(this.state, 'saveDistanceCalibration')
        ) {
          throw new Error('Distance calibration save invalidated.');
        }
      },
    );

    this.distanceCalTrimFallbackWarning = null;
    this.notify();
    return updated;
  }

  async emergencyStop(): Promise<void> {
    const reason: HeadingHoldDisengageReason = this.lowBatteryCutoff
      ? 'low_battery'
      : 'emergency_stop';
    this.abortUTurn();
    this.commandEpoch += 1;
    this.steerCommandEpoch += 1;
    this.manualSteerInFlightCount = 0;
    this.steerCorrectionInFlight = false;
    this.cancelSteerSettleRelease();
    this.activeCalibrationRunId += 1;
    this.headingHoldDivergedLatch = false;
    this.distanceCalDrivePhase = false;
    this.brakeController.cancel();
    this.distanceCalAbortReason = 'Distance calibration aborted by emergency stop.';
    this.driveStall.reset();
    this.disengageHeadingHold(reason, false);
    const prevImuPort = this.disableImuNotifications(false);
    const prevAccelPort = this.disableAccelNotifications(false);
    this.abortRegistry.abortAll();
    this.stopWatchdog();
    this.commandedSpeedMps = 0;
    this.blocked = false;
      this.blockedDirection = null;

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
      if (prevImuPort !== null && this.adapter.isConnected() && !this.disconnecting) {
        void this.sendOrdinary(
          encodePortInputFormatSetup(prevImuPort, 0x00, HUB_IMU_DELTA_DEG, false),
        ).catch(() => undefined);
      }
      if (prevAccelPort !== null && this.adapter.isConnected() && !this.disconnecting) {
        void this.sendOrdinary(
          encodePortInputFormatSetup(prevAccelPort, 0x00, HUB_IMU_ACCEL_DELTA_RAW, false),
        ).catch(() => undefined);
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
    const batteryPct = this.getBatteryPct();
    if (this.lowBatteryCutoff || (batteryPct !== null && batteryPct < LOW_BATTERY_CUTOFF_PCT)) {
      throw new Error(`Cannot resume while battery is below ${LOW_BATTERY_CUTOFF_PCT}%.`);
    }

    this.transitionState('READY');
    this.notify();
  }

  private assertCanStartUTurn(opName: 'runUTurn' | 'runRecoveryManeuver' = 'runUTurn'): void {
    if (this.disconnecting) {
      throw new Error(`Cannot call ${opName} while disconnecting.`);
    }
    if (this.lowBatteryCutoff) {
      throw new Error(`Cannot call ${opName} during low-battery cutoff.`);
    }
    if (this.state !== 'READY') {
      throw new Error(`Cannot call ${opName} while driver is in ${this.state} state.`);
    }
    if (!this.adapter.isConnected() || !this.hubProfile) {
      throw new Error(`Cannot call ${opName}: hub is not connected.`);
    }
    const batteryPct = this.getBatteryPct();
    if (batteryPct !== null && batteryPct < LOW_BATTERY_CUTOFF_PCT) {
      throw new Error(`Cannot call ${opName} while battery is below ${LOW_BATTERY_CUTOFF_PCT}%.`);
    }
    if (!this.sessionSteering) {
      throw new Error('Steering is not calibrated and ready for this session.');
    }
    if (this.activeUTurn !== null || this.uTurnStarting) {
      throw new Error('A maneuver is already active.');
    }
  }

  private waitForUTurnHeading(startToken: number): Promise<boolean> {
    if (this.isImuFresh(Date.now())) {
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubImu();
        resolve(value);
      };
      const unsubImu = this.subscribeImu(() => finish(true));
      const timer = setTimeout(() => finish(this.isImuFresh(Date.now())), UTURN_IMU_WAIT_MS);
      if (this.uTurnStartToken === startToken) {
        this.uTurnStartCancel = () => finish(false);
      }
    });
  }

  /** Synchronously cancel a starting or active U-turn; returns true when one was running. */
  private abortUTurn(): boolean {
    if (this.uTurnStarting) {
      this.uTurnStartToken += 1;
      const cancel = this.uTurnStartCancel;
      this.uTurnStartCancel = null;
      cancel?.();
    }
    const active = this.activeUTurn;
    if (!active) {
      return false;
    }
    this.activeUTurn = null;
    active.abort();
    return true;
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

  private computeSteerTarget(angleNorm: number, cal: SteeringCalibrationLimits): number {
    const clamped = Math.max(-1, Math.min(1, angleNorm));
    const signedNorm = clamped * this.vehicleProfile.steerPolarity;
    const targetPos =
      signedNorm >= 0
        ? Math.round(cal.centerPos + signedNorm * (cal.rightLimit - cal.centerPos))
        : Math.round(cal.centerPos + signedNorm * (cal.centerPos - cal.leftLimit));
    return Object.is(targetPos, -0) ? 0 : targetPos;
  }

  private computeActualSteerNorm(angleDeg: number, cal: SteeringCalibrationLimits): number | null {
    const offset = angleDeg - cal.centerPos;
    const span = offset >= 0 ? cal.rightLimit - cal.centerPos : cal.centerPos - cal.leftLimit;
    if (span <= 0) {
      return null;
    }
    const rawNorm = (offset / span) * this.vehicleProfile.steerPolarity;
    const clamped = Math.max(-1, Math.min(1, rawNorm));
    return Object.is(clamped, -0) ? 0 : clamped;
  }

  private isStraightIntention(): boolean {
    return (
      this.sessionSteering !== null &&
      this.userSteerNorm !== null &&
      Math.abs(this.userSteerNorm) < HEADING_HOLD_STEER_DEADBAND
    );
  }

  private isImuFresh(now = Date.now()): boolean {
    const imu = this.telemetry.getImuTelemetry();
    return imu !== null && now - imu.updatedAt <= HEADING_HOLD_IMU_STALE_MS;
  }

  private rememberSteerTarget(targetPos: number, sentAt = Date.now()): void {
    this.lastSteerTargetPos = targetPos;
    this.lastSteerCorrectionAt = sentAt;
    this.lastSteerObservedDeg =
      this.telemetry.getPortTelemetry(this.vehicleProfile.steerPort)?.angleDeg ?? null;
    this.lastSteerProgressAt = sentAt;
  }

  private clearSteerTarget(): void {
    this.lastSteerTargetPos = null;
    this.lastSteerCorrectionAt = 0;
    this.lastSteerObservedDeg = null;
    this.lastSteerProgressAt = 0;
  }

  private maybeCorrectSteerTarget(tel: MotorTelemetry | null, now: number): void {
    if (
      !tel ||
      this.state !== 'DRIVING' ||
      this.sessionSteering === null ||
      this.lastSteerTargetPos === null ||
      !this.adapter.isConnected() ||
      this.disconnecting ||
      this.lowBatteryCutoff ||
      this.headingHold.isEngaged() ||
      this.headingHoldWriteInFlight ||
      this.manualSteerInFlightCount > 0 ||
      this.steerCorrectionInFlight
    ) {
      return;
    }

    const target = this.lastSteerTargetPos;
    if (this.lastSteerObservedDeg === null) {
      this.lastSteerObservedDeg = tel.angleDeg;
    } else if (Math.abs(tel.angleDeg - this.lastSteerObservedDeg) >= STEER_STALL_MOTION_MIN_DEG) {
      const prevDist = Math.abs(this.lastSteerObservedDeg - target);
      const nextDist = Math.abs(tel.angleDeg - target);
      this.lastSteerObservedDeg = tel.angleDeg;
      if (nextDist < prevDist) {
        this.lastSteerProgressAt = now;
        return;
      }
    }

    if (Math.abs(tel.angleDeg - target) <= STEER_TARGET_TOLERANCE_DEG) {
      return;
    }
    if (
      this.lastSteerProgressAt !== 0 &&
      now - this.lastSteerProgressAt < STEER_CORRECTION_MIN_INTERVAL_MS
    ) {
      return;
    }
    if (
      this.lastSteerCorrectionAt !== 0 &&
      now - this.lastSteerCorrectionAt < STEER_CORRECTION_MIN_INTERVAL_MS
    ) {
      return;
    }

    this.lastSteerCorrectionAt = now;
    this.lastSteerProgressAt = now;
    this.lastSteerObservedDeg = tel.angleDeg;
    this.steerCorrectionInFlight = true;
    void this.sendOrdinary(
      encodeGoToAbsolutePosition(
        this.vehicleProfile.steerPort,
        target,
        STEER_SPEED,
        STEER_MAX_POWER,
        STEER_END_STATE,
        0,
      ),
    )
      .catch(() => undefined)
      .finally(() => {
        this.steerCorrectionInFlight = false;
      });
    this.logger?.record({
      dir: 'state',
      tag: 'steer:correct',
      detail: `target=${target} at=${tel.angleDeg}`,
    });
  }

  private cancelSteerSettleRelease(): void {
    this.steerReleaseEpoch += 1;
    this.steerRelease.cancel();
  }

  private armSteerSettleRelease(releaseEpoch: number): void {
    if (
      this.steerReleaseEpoch !== releaseEpoch ||
      !this.adapter.isConnected() ||
      this.disconnecting ||
      this.lowBatteryCutoff ||
      this.sessionSteering === null ||
      this.state !== 'READY' ||
      this.headingHold.isEngaged()
    ) {
      return;
    }

    this.steerRelease.arm({
      steerPort: this.vehicleProfile.steerPort,
      getPortTelemetry: (portId) => this.telemetry.getPortTelemetry(portId),
      subscribeTelemetry: (listener) => this.subscribeTelemetry(listener),
      isStillValid: () =>
        this.steerReleaseEpoch === releaseEpoch &&
        this.adapter.isConnected() &&
        !this.disconnecting &&
        !this.lowBatteryCutoff &&
        this.sessionSteering !== null &&
        this.state === 'READY' &&
        !this.headingHold.isEngaged(),
      sendRelease: async () => {
        if (this.steerReleaseEpoch !== releaseEpoch) {
          return;
        }
        await this.sendOrdinary(
          encodeStartPower(this.vehicleProfile.steerPort, STEER_RELEASE_POWER),
        );
        this.logger?.record({
          dir: 'state',
          tag: 'steer:release',
          detail: `power=${STEER_RELEASE_POWER}`,
        });
      },
    });
  }

  private maybeEngageDrivingHeadingHold(now: number): void {
    if (
      this.activeUTurn !== null ||
      !this.headingHoldEnabled ||
      this.headingHoldDivergedLatch ||
      this.disconnecting ||
      this.lowBatteryCutoff ||
      this.state !== 'DRIVING' ||
      this.commandedSpeedMps === 0 ||
      !this.isStraightIntention() ||
      !this.isImuFresh(now)
    ) {
      return;
    }
    const cal = this.sessionSteering;
    if (!cal) {
      return;
    }
    this.cancelSteerSettleRelease();
    const dir: 1 | -1 = this.commandedSpeedMps >= 0 ? 1 : -1;
    this.headingHoldMode = 'driving';
    this.headingHoldLastSentPos = cal.centerPos;
    this.rememberSteerTarget(cal.centerPos, 0);
    this.headingHoldLastWriteAt = 0;
    this.headingHoldWriteInFlight = false;
    this.headingHoldEngageLogged = false;
    this.headingHold.engage(now, dir);
    this.armHeadingHoldStaleTimer();
  }

  private engageDistanceCalHeadingHold(now: number): void {
    if (
      !this.headingHoldEnabled ||
      this.headingHoldDivergedLatch ||
      this.disconnecting ||
      this.lowBatteryCutoff ||
      this.state !== 'CALIBRATING' ||
      !this.distanceCalDrivePhase ||
      !this.isStraightIntention() ||
      !this.isImuFresh(now)
    ) {
      return;
    }
    const imu = this.telemetry.getImuTelemetry();
    const cal = this.sessionSteering;
    if (!imu || !cal) {
      return;
    }
    this.cancelSteerSettleRelease();
    this.headingHoldMode = 'distance-cal';
    this.headingHoldLastSentPos = cal.centerPos;
    this.headingHoldLastWriteAt = 0;
    this.headingHoldWriteInFlight = false;
    this.headingHold.engage(now, 1, imu.headingDeg);
    this.headingHoldEngageLogged = true;
    this.logger?.record({
      dir: 'state',
      tag: 'HeadingHold',
      detail: `engage ref=${imu.headingDeg.toFixed(1)}° dir=fwd`,
    });
    this.armHeadingHoldStaleTimer();
    this.notify();
  }

  private disengageHeadingHold(
    reason: HeadingHoldDisengageReason,
    recenterIfStraight: boolean,
  ): void {
    if (this.headingHoldStaleTimer !== null) {
      clearTimeout(this.headingHoldStaleTimer);
      this.headingHoldStaleTimer = null;
    }
    if (!this.headingHold.isEngaged()) {
      return;
    }

    this.cancelSteerSettleRelease();
    const releaseEpoch = this.steerReleaseEpoch;
    const cal = this.sessionSteering;
    const shouldRecenter =
      recenterIfStraight &&
      cal !== null &&
      this.isStraightIntention() &&
      this.adapter.isConnected() &&
      !this.disconnecting &&
      !this.lowBatteryCutoff &&
      this.state !== 'EMERGENCY_STOP' &&
      this.state !== 'DISCONNECTED';

    this.headingHold.reset();
    this.headingHoldMode = 'none';
    this.headingHoldLastSentPos = null;
    this.headingHoldLastWriteAt = 0;
    this.headingHoldWriteInFlight = false;

    if (this.headingHoldEngageLogged) {
      this.headingHoldEngageLogged = false;
      this.logger?.record({
        dir: 'state',
        tag: 'HeadingHold',
        detail: `disengage reason=${reason}`,
      });
    }

    if (shouldRecenter && cal) {
      this.rememberSteerTarget(cal.centerPos);
      void this.sendOrdinary(
        encodeGoToAbsolutePosition(
          this.vehicleProfile.steerPort,
          cal.centerPos,
          STEER_SPEED,
          STEER_MAX_POWER,
          STEER_END_STATE,
          0,
        ),
      )
        .then(() => {
          this.armSteerSettleRelease(releaseEpoch);
        })
        .catch(() => undefined);
    }
  }

  private clearImuKeepaliveTimer(): void {
    if (this.imuKeepaliveTimer !== null) {
      clearTimeout(this.imuKeepaliveTimer);
      this.imuKeepaliveTimer = null;
    }
    this.imuKeepaliveInFlight = false;
  }

  private armImuKeepaliveTimer(): void {
    if (this.imuKeepaliveTimer !== null) {
      clearTimeout(this.imuKeepaliveTimer);
      this.imuKeepaliveTimer = null;
    }
    if (
      this.imuSubscribedPort === null ||
      this.imuKeepaliveInFlight ||
      !this.adapter.isConnected() ||
      this.disconnecting ||
      this.state === 'DISCONNECTED' ||
      this.state === 'EMERGENCY_STOP'
    ) {
      return;
    }
    const imuPort = this.imuSubscribedPort;
    const epoch = this.imuSubscriptionEpoch;
    const lastActivityAt = Math.max(
      this.telemetry.getImuTelemetry()?.updatedAt ?? 0,
      this.lastImuPollAt,
    );
    const delayMs = Math.max(1, WATCHDOG_POLL_SKIP_WINDOW_MS - (Date.now() - lastActivityAt));
    this.imuKeepaliveTimer = setTimeout(() => {
      this.imuKeepaliveTimer = null;
      if (
        this.imuSubscriptionEpoch !== epoch ||
        this.imuSubscribedPort !== imuPort ||
        !this.adapter.isConnected() ||
        this.disconnecting ||
        this.state === 'DISCONNECTED' ||
        this.state === 'EMERGENCY_STOP'
      ) {
        return;
      }
      const latest = this.telemetry.getImuTelemetry();
      const latestActivityAt = Math.max(latest?.updatedAt ?? 0, this.lastImuPollAt);
      if (Date.now() - latestActivityAt < WATCHDOG_POLL_SKIP_WINDOW_MS) {
        this.armImuKeepaliveTimer();
        return;
      }
      this.imuKeepaliveInFlight = true;
      this.lastImuPollAt = Date.now();
      void this.sendOrdinary(encodePortValueRequest(imuPort))
        .catch(() => undefined)
        .finally(() => {
          if (this.imuSubscriptionEpoch !== epoch) {
            return;
          }
          this.imuKeepaliveInFlight = false;
          this.lastImuPollAt = Math.max(this.lastImuPollAt, Date.now());
          if (this.imuSubscribedPort === imuPort) {
            this.armImuKeepaliveTimer();
          }
        });
    }, delayMs);
  }

  private enableImuNotifications(): void {
    if (
      !this.adapter.isConnected() ||
      this.disconnecting ||
      this.state === 'EMERGENCY_STOP' ||
      !this.telemetry.isImuOrientationPortAvailable()
    ) {
      return;
    }
    const imuPort = this.telemetry.getImuOrientationPort();
    if (this.imuSubscribedPort === imuPort) {
      return;
    }
    this.clearImuKeepaliveTimer();
    this.imuSubscribedPort = imuPort;
    this.lastImuPollAt = Date.now();
    const epoch = ++this.imuSubscriptionEpoch;
    void this.sendOrdinary(
      encodePortInputFormatSetup(imuPort, 0x00, HUB_IMU_DELTA_DEG, true),
    )
      .then(() => {
        if (
          this.imuSubscriptionEpoch !== epoch ||
          this.imuSubscribedPort !== imuPort ||
          !this.adapter.isConnected() ||
          this.disconnecting
        ) {
          return;
        }
        return this.sendOrdinary(encodePortValueRequest(imuPort));
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.imuSubscriptionEpoch === epoch && this.imuSubscribedPort === imuPort) {
          this.lastImuPollAt = Math.max(this.lastImuPollAt, Date.now());
          this.armImuKeepaliveTimer();
        }
      });
  }

  private disableImuNotifications(sendDisableWrite = true): number | null {
    const prevPort = this.imuSubscribedPort;
    this.imuSubscribedPort = null;
    this.imuSubscriptionEpoch += 1;
    this.lastImuPollAt = 0;
    this.clearImuKeepaliveTimer();
    this.telemetry.clearImu();
    if (
      sendDisableWrite &&
      prevPort !== null &&
      this.adapter.isConnected() &&
      !this.disconnecting
    ) {
      void this.sendOrdinary(
        encodePortInputFormatSetup(prevPort, 0x00, HUB_IMU_DELTA_DEG, false),
      ).catch(() => undefined);
    }
    return prevPort;
  }

  private clearAccelKeepaliveTimer(): void {
    if (this.accelKeepaliveTimer !== null) {
      clearTimeout(this.accelKeepaliveTimer);
      this.accelKeepaliveTimer = null;
    }
    this.accelKeepaliveInFlight = false;
  }

  private armAccelKeepaliveTimer(): void {
    if (this.accelKeepaliveTimer !== null) {
      clearTimeout(this.accelKeepaliveTimer);
      this.accelKeepaliveTimer = null;
    }
    if (
      this.accelSubscribedPort === null ||
      this.accelKeepaliveInFlight ||
      !this.adapter.isConnected() ||
      this.disconnecting ||
      this.state !== 'DRIVING' ||
      this.activeUTurn !== null
    ) {
      return;
    }
    const accelPort = this.accelSubscribedPort;
    const epoch = this.accelSubscriptionEpoch;
    const lastActivityAt = Math.max(
      this.telemetry.getImuAccelTelemetry()?.updatedAt ?? 0,
      this.lastAccelPollAt,
    );
    const delayMs = Math.max(1, WATCHDOG_POLL_SKIP_WINDOW_MS - (Date.now() - lastActivityAt));
    this.accelKeepaliveTimer = setTimeout(() => {
      this.accelKeepaliveTimer = null;
      if (
        this.accelSubscriptionEpoch !== epoch ||
        this.accelSubscribedPort !== accelPort ||
        !this.adapter.isConnected() ||
        this.disconnecting ||
        this.state !== 'DRIVING' ||
        this.activeUTurn !== null
      ) {
        return;
      }
      const latest = this.telemetry.getImuAccelTelemetry();
      const latestActivityAt = Math.max(latest?.updatedAt ?? 0, this.lastAccelPollAt);
      if (Date.now() - latestActivityAt < WATCHDOG_POLL_SKIP_WINDOW_MS) {
        this.armAccelKeepaliveTimer();
        return;
      }
      this.accelKeepaliveInFlight = true;
      this.lastAccelPollAt = Date.now();
      void this.sendOrdinary(encodePortValueRequest(accelPort))
        .catch(() => undefined)
        .finally(() => {
          if (this.accelSubscriptionEpoch !== epoch) {
            return;
          }
          this.accelKeepaliveInFlight = false;
          this.lastAccelPollAt = Math.max(this.lastAccelPollAt, Date.now());
          if (this.accelSubscribedPort === accelPort) {
            this.armAccelKeepaliveTimer();
          }
        });
    }, delayMs);
  }

  private enableAccelNotifications(): void {
    if (
      !this.adapter.isConnected() ||
      this.disconnecting ||
      this.state !== 'DRIVING' ||
      this.activeUTurn !== null ||
      !this.telemetry.isImuAccelPortAvailable()
    ) {
      return;
    }
    const accelPort = this.telemetry.getImuAccelPort();
    if (this.accelSubscribedPort === accelPort) {
      return;
    }
    this.clearAccelKeepaliveTimer();
    this.accelSubscribedPort = accelPort;
    this.lastAccelPollAt = Date.now();
    const epoch = ++this.accelSubscriptionEpoch;
    void this.sendOrdinary(
      encodePortInputFormatSetup(accelPort, 0x00, HUB_IMU_ACCEL_DELTA_RAW, true),
    )
      .then(() => {
        if (
          this.accelSubscriptionEpoch !== epoch ||
          this.accelSubscribedPort !== accelPort ||
          !this.adapter.isConnected() ||
          this.disconnecting ||
          this.state !== 'DRIVING' ||
          this.activeUTurn !== null
        ) {
          return;
        }
        return this.sendOrdinary(encodePortValueRequest(accelPort));
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.accelSubscriptionEpoch === epoch && this.accelSubscribedPort === accelPort) {
          this.lastAccelPollAt = Math.max(this.lastAccelPollAt, Date.now());
          this.armAccelKeepaliveTimer();
        }
      });
  }

  private disableAccelNotifications(sendDisableWrite = true): number | null {
    const prevPort = this.accelSubscribedPort;
    this.accelSubscribedPort = null;
    this.accelSubscriptionEpoch += 1;
    this.lastAccelPollAt = 0;
    this.clearAccelKeepaliveTimer();
    this.telemetry.clearAccel();
    if (
      sendDisableWrite &&
      prevPort !== null &&
      this.adapter.isConnected() &&
      !this.disconnecting
    ) {
      void this.sendOrdinary(
        encodePortInputFormatSetup(prevPort, 0x00, HUB_IMU_ACCEL_DELTA_RAW, false),
      ).catch(() => undefined);
    }
    return prevPort;
  }

  private armHeadingHoldStaleTimer(): void {
    if (this.headingHoldStaleTimer !== null) {
      clearTimeout(this.headingHoldStaleTimer);
      this.headingHoldStaleTimer = null;
    }
    if (!this.headingHold.isEngaged()) {
      return;
    }
    const imu = this.telemetry.getImuTelemetry();
    if (!imu) {
      this.steerCommandEpoch += 1;
      this.disengageHeadingHold('stale_imu', true);
      this.notify();
      return;
    }
    const remainingMs = Math.max(
      1,
      HEADING_HOLD_IMU_STALE_MS + 1 - (Date.now() - imu.updatedAt),
    );
    this.headingHoldStaleTimer = setTimeout(() => {
      this.headingHoldStaleTimer = null;
      if (!this.headingHold.isEngaged()) {
        return;
      }
      const latest = this.telemetry.getImuTelemetry();
      if (!latest || Date.now() - latest.updatedAt > HEADING_HOLD_IMU_STALE_MS) {
        this.steerCommandEpoch += 1;
        this.disengageHeadingHold('stale_imu', true);
        this.notify();
      } else {
        this.armHeadingHoldStaleTimer();
      }
    }, remainingMs);
  }

  private stepHeadingHoldOnImu(now: number): void {
    if (!this.headingHold.isEngaged()) {
      return;
    }
    if (!this.headingHoldEnabled) {
      this.steerCommandEpoch += 1;
      this.disengageHeadingHold('disabled', true);
      return;
    }
    if (this.disconnecting || this.lowBatteryCutoff || !this.isStraightIntention()) {
      return;
    }
    if (this.headingHoldMode === 'driving') {
      if (this.state !== 'DRIVING') {
        this.steerCommandEpoch += 1;
        this.disengageHeadingHold('stopped', true);
        return;
      }
      if (this.commandedSpeedMps === 0) {
        return;
      }
    } else if (this.headingHoldMode === 'distance-cal' && this.state !== 'CALIBRATING') {
      this.steerCommandEpoch += 1;
      this.disengageHeadingHold('calibration', false);
      return;
    }

    this.armHeadingHoldStaleTimer();

    const imu = this.telemetry.getImuTelemetry();
    const result = this.headingHold.update(
      now,
      imu?.headingDeg ?? null,
      imu?.updatedAt ?? null,
      this.getCurrentSpeedMps(),
    );
    if (result === null) {
      return;
    }
    if ('stale' in result) {
      this.steerCommandEpoch += 1;
      this.disengageHeadingHold('stale_imu', true);
      return;
    }
    if ('diverging' in result) {
      this.steerCommandEpoch += 1;
      this.headingHoldDivergedLatch = true;
      this.disengageHeadingHold('diverging', false);
      return;
    }

    if (result.lockedNow) {
      const status = this.headingHold.getStatus();
      if (status) {
        this.headingHoldEngageLogged = true;
        this.logger?.record({
          dir: 'state',
          tag: 'HeadingHold',
          detail: `engage ref=${status.referenceHeadingDeg.toFixed(1)}° dir=${this.headingHold.getDirectionSign() > 0 ? 'fwd' : 'rev'}`,
        });
      }
    }

    const cal = this.sessionSteering;
    if (!cal || this.headingHoldWriteInFlight) {
      return;
    }

    const targetPos = this.computeSteerTarget(result.correctionNorm, cal);
    const stepMoved =
      this.headingHoldLastSentPos === null ||
      Math.abs(targetPos - this.headingHoldLastSentPos) >= HEADING_HOLD_MIN_STEP_DEG;
    const minIntervalMs = 1000 / HEADING_HOLD_MAX_HZ;
    const rateOk =
      this.headingHoldLastWriteAt === 0 || now - this.headingHoldLastWriteAt >= minIntervalMs;

    if (!stepMoved || !rateOk) {
      return;
    }

    const steerTel = this.telemetry.getPortTelemetry(this.vehicleProfile.steerPort);
    if (this.headingHoldLastSentPos !== null && steerTel !== null) {
      const lag = this.headingHoldLastSentPos - steerTel.angleDeg;
      const desired = targetPos - steerTel.angleDeg;
      const isSmallSameDirPullBack =
        Math.abs(lag) > HEADING_HOLD_LAG_GUARD_DEG &&
        desired * lag > 0 &&
        Math.abs(desired) < Math.abs(lag) &&
        Math.abs(targetPos - this.headingHoldLastSentPos) < HEADING_HOLD_PREEMPT_BACKOFF_DEG;
      if (isSmallSameDirPullBack) {
        return;
      }
    }

    const epoch = this.steerCommandEpoch;
    this.cancelSteerSettleRelease();
    this.headingHoldWriteInFlight = true;
    this.rememberSteerTarget(targetPos);
    void this.sendOrdinary(
      encodeGoToAbsolutePosition(
        this.vehicleProfile.steerPort,
        targetPos,
        STEER_SPEED,
        STEER_MAX_POWER,
        STEER_END_STATE,
        0,
      ),
    )
      .then(() => {
        if (this.steerCommandEpoch !== epoch || !this.headingHold.isEngaged()) {
          return;
        }
        this.headingHoldLastSentPos = targetPos;
        this.headingHoldLastWriteAt = now;
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.steerCommandEpoch === epoch) {
          this.headingHoldWriteInFlight = false;
        }
      });
  }

  private mapMpsToSpeedPct(targetMps: number): number {
    const maxSpeedMps = this.getMaxSpeedMps();
    if (maxSpeedMps <= 0 || targetMps === 0) {
      return 0;
    }
    const ratio = Math.max(-1, Math.min(1, targetMps / maxSpeedMps));
    return Math.round(ratio * 100) * this.vehicleProfile.drivePolarity;
  }

  private getRemainingWatchdogBudgetMs(): number | null {
    let minRemaining: number | null = null;
    for (const timer of this.portWatchdogs.values()) {
      if (!timer.isArmed()) {
        continue;
      }
      const remaining = timer.getRemainingBudgetMs();
      if (remaining !== null) {
        minRemaining = minRemaining === null ? remaining : Math.min(minRemaining, remaining);
      }
    }
    return minRemaining;
  }

  private isWatchdogArmed(): boolean {
    for (const timer of this.portWatchdogs.values()) {
      if (timer.isArmed()) {
        return true;
      }
    }
    return false;
  }

  private sendOrdinary(packet: Uint8Array): Promise<void> {
    const remainingBudget = this.getRemainingWatchdogBudgetMs();
    const timeoutMs =
      remainingBudget !== null
        ? Math.min(GATT_WRITE_TIMEOUT_MS, remainingBudget)
        : GATT_WRITE_TIMEOUT_MS;
    return this.adapter.send(packet, { priority: 'ordinary', timeoutMs });
  }

  private sendEmergency(packet: Uint8Array): Promise<void> {
    return this.adapter.send(packet, { priority: 'emergency', timeoutMs: GATT_WRITE_TIMEOUT_MS });
  }

  private startWatchdog(ports: number | readonly number[]): void {
    const nextPorts = Array.isArray(ports) ? [...ports] : [ports];
    this.stopWatchdog();
    this.monitoredPorts = nextPorts;
    for (const portId of nextPorts) {
      const timer = new WatchdogTimer();
      timer.arm(WATCHDOG_TIMEOUT_MS, () => {
        void this.emergencyStop();
      });
      this.portWatchdogs.set(portId, timer);
      this.lastMonitoredTelemetryAt.set(portId, 0);
    }
    this.poller.start(1000 / WATCHDOG_POLL_HZ, async () => {
      if (!this.adapter.isConnected() || this.state === 'DISCONNECTED' || this.disconnecting) {
        return;
      }
      this.driveStall.expireStale(Date.now());
      for (const portId of [...this.monitoredPorts]) {
        if (
          !this.adapter.isConnected() ||
          this.getState() === 'DISCONNECTED' ||
          this.disconnecting ||
          !this.isWatchdogArmed()
        ) {
          return;
        }
        const lastAt = this.lastMonitoredTelemetryAt.get(portId) ?? 0;
        if (lastAt > 0 && Date.now() - lastAt < WATCHDOG_POLL_SKIP_WINDOW_MS) {
          continue;
        }
        await this.sendOrdinary(encodePortValueRequest(portId));
      }
    });
  }

  private stopWatchdog(): void {
    this.monitoredPorts = [];
    for (const timer of this.portWatchdogs.values()) {
      timer.disarm();
    }
    this.portWatchdogs.clear();
    this.lastMonitoredTelemetryAt.clear();
    this.poller.stop();
  }

  private attachAdapterListeners(): void {
    this.detachAllListeners();
    this.unsubMessage = this.adapter.onMessage((packet) => this.handleInboundPacket(packet));
    this.unsubDisconnect = this.adapter.onDisconnect(() => this.handleUnexpectedDisconnect());
  }

  private attachEpochListener(hubId: string): void {
    this.unsubEpoch?.();
    this.unsubEpoch = onHubCalibrationEpochChange((changedHubId, _epoch, scope) => {
      if (changedHubId !== hubId) {
        return;
      }
      const wasCalibrating = this.state === 'CALIBRATING';
      const wasUTurn = this.abortUTurn();
      if (wasUTurn) {
        this.commandEpoch += 1;
      }
      this.activeCalibrationRunId += 1;
      this.steerCommandEpoch += 1;
      this.distanceCalDrivePhase = false;
      this.distanceCalTrimFallbackWarning = null;
      if (scope === 'full') {
        this.cancelSteerSettleRelease();
        this.sessionSteering = null;
        this.lastSteeringCalResult = null;
        this.userSteerNorm = null;
        this.clearSteerTarget();
      } else if (wasCalibrating) {
        this.cancelSteerSettleRelease();
      }
      this.disengageHeadingHold('epoch', false);
      this.disableImuNotifications();
      this.disableAccelNotifications();
      this.distanceCalAbortReason = 'Calibration invalidated by profile reset or change.';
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
      if (wasUTurn && this.state === 'DRIVING') {
        this.stopWatchdog();
        this.commandedSpeedMps = 0;
        this.driveStall.reset();
        if (this.adapter.isConnected() && !this.disconnecting) {
          void this.sendOrdinary(encodeStartPower(this.vehicleProfile.drivePort, 127)).catch(
            () => undefined,
          );
        }
        this.transitionState('READY');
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
    const now = Date.now();
    const decoded = this.telemetry.ingest(packet, now, {
      ignoreImu: this.imuSubscribedPort === null,
      ignoreAccel: this.accelSubscribedPort === null,
    });

    if (decoded.messageType === 0x04 && 'port' in decoded) {
      if (
        decoded.attached &&
        decoded.ioTypeId === HUB_IMU_ORIENTATION_IO_TYPE_ID &&
        this.imuSubscribedPort !== null &&
        decoded.port !== this.imuSubscribedPort &&
        this.adapter.isConnected() &&
        !this.disconnecting
      ) {
        this.imuSubscribedPort = null;
        this.enableImuNotifications();
      }
      if (this.accelSubscribedPort !== null && !this.telemetry.isImuAccelPortAvailable()) {
        this.disableAccelNotifications(false);
      } else if (
        decoded.attached &&
        decoded.ioTypeId === HUB_IMU_ACCEL_IO_TYPE_ID &&
        this.accelSubscribedPort !== null &&
        decoded.port !== this.accelSubscribedPort &&
        this.adapter.isConnected() &&
        !this.disconnecting &&
        this.state === 'DRIVING' &&
        this.activeUTurn === null
      ) {
        this.accelSubscribedPort = null;
        this.enableAccelNotifications();
      }
      if (this.imuSubscribedPort !== null && !this.telemetry.isImuOrientationPortAvailable()) {
        this.disableImuNotifications(false);
      }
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

      this.evaluateBatteryCutoff();
    }

    if (
      decoded.messageType === 0x45 &&
      'port' in decoded &&
      decoded.port === HUB_VOLTAGE_PORT &&
      (this.state === 'CONNECTING' ||
        this.state === 'READY' ||
        this.state === 'EMERGENCY_STOP')
    ) {
      const voltageMv = this.telemetry.getVoltageMv();
      if (voltageMv !== null) {
        this.restVoltageMv =
          this.restVoltageMv === null
            ? voltageMv
            : this.restVoltageMv + REST_VOLTAGE_EMA_ALPHA * (voltageMv - this.restVoltageMv);
        this.evaluateBatteryCutoff();
      }
    }

    const isOrientationPort =
      this.telemetry.isImuOrientationPortAvailable() &&
      decoded.messageType === 0x45 &&
      'port' in decoded &&
      decoded.port === this.telemetry.getImuOrientationPort();

    const isAccelPort =
      this.telemetry.isImuAccelPortAvailable() &&
      decoded.messageType === 0x45 &&
      'port' in decoded &&
      decoded.port === this.telemetry.getImuAccelPort();

    if (this.imuSubscribedPort !== null && isOrientationPort && decoded.int16Tuple) {
      this.armImuKeepaliveTimer();
      const imuSample = this.telemetry.getImuTelemetry();
      if (imuSample) {
        for (const listener of Array.from(this.imuListeners)) {
          listener(imuSample);
        }
      }
      if (
        this.state === 'DRIVING' &&
        !this.headingHold.isEngaged() &&
        this.commandedSpeedMps !== 0
      ) {
        this.maybeEngageDrivingHeadingHold(now);
      } else if (
        this.state === 'CALIBRATING' &&
        this.distanceCalDrivePhase &&
        !this.headingHold.isEngaged()
      ) {
        this.engageDistanceCalHeadingHold(now);
      } else if (this.headingHold.isEngaged()) {
        this.stepHeadingHoldOnImu(now);
      }
    }

    if (this.accelSubscribedPort !== null && isAccelPort && decoded.int16Tuple) {
      this.armAccelKeepaliveTimer();
    }

    if (
      decoded.messageType === 0x45 &&
      'port' in decoded &&
      decoded.port !== HUB_TEMP_PORT &&
      decoded.port !== HUB_VOLTAGE_PORT &&
      !isOrientationPort &&
      !isAccelPort
    ) {
      const portWatchdog = this.portWatchdogs.get(decoded.port);
      if (portWatchdog?.isArmed()) {
        this.lastMonitoredTelemetryAt.set(decoded.port, now);
        portWatchdog.feed();
      }
      const tel = this.telemetry.getPortTelemetry(decoded.port, now);
      if (tel) {
        for (const listener of Array.from(this.telemetryListeners)) {
          listener(decoded.port, tel);
        }
        if (decoded.port === this.vehicleProfile.steerPort) {
          this.maybeCorrectSteerTarget(tel, now);
        }
        if (
          decoded.port === this.vehicleProfile.drivePort &&
          this.state === 'DRIVING' &&
          this.activeUTurn === null &&
          !this.disconnecting &&
          !this.lowBatteryCutoff
        ) {
          const measuredSpeedMps = this.getCurrentSpeedMps();
          const steerTel =
            this.sessionSteering !== null
              ? this.telemetry.getPortTelemetry(this.vehicleProfile.steerPort, now)
              : null;
          const actualSteerNorm =
            this.sessionSteering !== null && steerTel !== null
              ? this.computeActualSteerNorm(steerTel.angleDeg, this.sessionSteering)
              : null;
          const imuSample = this.telemetry.getImuTelemetry();
          const accelSample = this.telemetry.getImuAccelTelemetry();
          const stallReason = this.driveStall.evaluate({
            state: this.state,
            commandedSpeedMps: this.commandedSpeedMps,
            measuredSpeedMps,
            frameAtMs: tel.updatedAt,
            actualSteerNorm,
            headingDeg: imuSample?.headingDeg ?? null,
            headingUpdatedAtMs: imuSample?.updatedAt ?? null,
            orientationRawAxes: imuSample?.rawAxes ?? null,
            accelMps2Tuple: accelSample?.accelMps2Tuple ?? null,
            accelUpdatedAtMs: accelSample?.updatedAt ?? null,
            imuForwardAxis: this.vehicleProfile.imuForwardAxis,
            imuForwardPolarity: this.vehicleProfile.imuForwardPolarity,
            imuPitchAxis: this.vehicleProfile.imuPitchAxis,
            imuPitchPolarity: this.vehicleProfile.imuPitchPolarity,
          });
          if (stallReason !== null) {
            this.handleDriveStall(measuredSpeedMps, stallReason);
          }
        }
      }
    }

    this.notify();
  }

  private handleDriveStall(measuredSpeedMps: number, reason: DriveStallReason): void {
    const prevCommanded = this.commandedSpeedMps;
    this.commandEpoch += 1;
    this.steerCommandEpoch += 1;
    this.headingHoldDivergedLatch = false;
    this.brakeController.cancel();
    this.driveStall.reset();
    this.disengageHeadingHold('drive_stall', false);
    this.disableImuNotifications();
    this.disableAccelNotifications();
    this.commandedSpeedMps = 0;
    this.blocked = true;
    this.blockedDirection = prevCommanded > 0 ? 'forward' : prevCommanded < 0 ? 'reverse' : null;
    this.stopWatchdog();
    this.logger?.record({
      dir: 'state',
      tag: 'drive:stall',
      detail: `Blocked: drive stalled (reason=${reason}, dir=${this.blockedDirection ?? 'unknown'}, cmd=${prevCommanded.toFixed(2)} m/s, measured=${measuredSpeedMps.toFixed(3)} m/s)`,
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
    this.abortUTurn();
    this.commandEpoch += 1;
    this.steerCommandEpoch += 1;
    this.manualSteerInFlightCount = 0;
    this.steerCorrectionInFlight = false;
    this.cancelSteerSettleRelease();
    this.activeCalibrationRunId += 1;
    this.headingHoldDivergedLatch = false;
    this.distanceCalDrivePhase = false;
    this.distanceCalTrimFallbackWarning = null;
    this.brakeController.cancel();
    this.distanceCalAbortReason = 'BLE disconnected.';
    this.driveStall.reset();
    this.disengageHeadingHold('disconnect', false);
    this.abortRegistry.abortAll();
    this.stopWatchdog();
    this.rejectBatteryWaiter(new Error('BLE disconnected during handshake.'));
    this.detachAllListeners();
    this.telemetry.reset();
    this.restVoltageMv = null;
    this.hubProfile = null;
    this.sessionSteering = null;
    this.lastSteeringCalResult = null;
    this.userSteerNorm = null;
    this.clearSteerTarget();
    this.imuSubscribedPort = null;
    this.imuSubscriptionEpoch += 1;
    this.lastImuPollAt = 0;
    this.clearImuKeepaliveTimer();
    this.accelSubscribedPort = null;
    this.accelSubscriptionEpoch += 1;
    this.lastAccelPollAt = 0;
    this.clearAccelKeepaliveTimer();
    this.lowBatteryCutoff = false;
    this.blocked = false;
      this.blockedDirection = null;
    this.emergencyStopPending = false;
    this.commandedSpeedMps = 0;
    this.unexpectedDisconnect = wasActive;
    this.transitionState('DISCONNECTED');
    this.notify();
  }

  /** Latch or clear low-battery protection from the effective battery percentage. */
  private evaluateBatteryCutoff(): void {
    const pct = this.getBatteryPct();
    if (pct === null) {
      return;
    }
    if (pct < LOW_BATTERY_CUTOFF_PCT) {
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

  private subscribeImu(listener: (imu: ImuOrientationTelemetry) => void): () => void {
    this.imuListeners.add(listener);
    return () => {
      this.imuListeners.delete(listener);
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
    if (next === 'DRIVING') {
      this.cancelSteerSettleRelease();
      const steerTel = this.telemetry.getPortTelemetry(this.vehicleProfile.steerPort);
      this.lastSteerObservedDeg = steerTel?.angleDeg ?? null;
      this.maybeCorrectSteerTarget(steerTel, Date.now());
    } else if (prev === 'DRIVING' && next === 'READY') {
      this.armSteerSettleRelease(this.steerReleaseEpoch);
    }
  }

  private notify(): void {
    for (const listener of Array.from(this.stateListeners)) {
      listener();
    }
  }
}
