import { useEffect, useRef, useState } from 'react';
import { BrakePedal } from '../components/BrakePedal.tsx';
import { GearBox } from '../components/GearBox.tsx';
import { VehicleStage } from '../components/VehicleStage.tsx';
import {
  INITIAL_MOTION_DRIVE_STATE,
  extractRollFromOrientation,
  selectDriveGear,
  stepMotionDrive,
  triggerBrakeFullStop,
  triggerBrakeStep,
  type DriveGear,
  type MotionDriveState,
  type RollSample,
} from '../core/motion-gesture.ts';

const SIM_TICK_MS = 20;

/**
 * Standalone simulated Motion Lab combining automatic eased tilt-to-turn steering,
 * bird's-eye VehicleStage (4-wheel treads + rotating floor), ribbed rubber BrakePedal (left),
 * and sequential vertical T-bar GearBox (right).
 * Accepts no VehicleSession prop so it cannot send hub motor commands.
 */
export function MotionLab() {
  const [driveState, setDriveState] = useState<MotionDriveState>(INITIAL_MOTION_DRIVE_STATE);

  const driveStateRef = useRef<MotionDriveState>(INITIAL_MOTION_DRIVE_STATE);
  const latestRollRef = useRef<RollSample | null>(null);
  const lastTickMsRef = useRef<number | null>(null);
  const permissionRequestedRef = useRef(false);

  const ensureOrientationPermission = () => {
    if (permissionRequestedRef.current) return;
    permissionRequestedRef.current = true;
    const ctor = (
      window as unknown as {
        DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
      }
    ).DeviceOrientationEvent;
    if (typeof ctor?.requestPermission === 'function') {
      void ctor.requestPermission().catch(() => undefined);
    }
  };

  useEffect(() => {
    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      const sample = extractRollFromOrientation(event.beta, event.gamma);
      if (sample) {
        latestRollRef.current = sample;
      }
    };

    window.addEventListener('deviceorientation', onDeviceOrientation);
    lastTickMsRef.current = Date.now();

    const timer = setInterval(() => {
      const now = Date.now();
      const dtSec = lastTickMsRef.current !== null ? (now - lastTickMsRef.current) / 1000 : 0;
      lastTickMsRef.current = now;

      const prev = driveStateRef.current;
      const next = stepMotionDrive(prev, latestRollRef.current, dtSec);
      if (
        next.speedPct !== prev.speedPct ||
        next.steerPct !== prev.steerPct ||
        next.isCentered !== prev.isCentered ||
        next.isInverted !== prev.isInverted ||
        next.activeGear !== prev.activeGear ||
        next.floorX !== prev.floorX ||
        next.floorY !== prev.floorY ||
        next.floorHeadingDeg !== prev.floorHeadingDeg ||
        next.wheelTreadOffsetPx !== prev.wheelTreadOffsetPx ||
        (next.brakeRamp !== null) !== (prev.brakeRamp !== null)
      ) {
        driveStateRef.current = next;
        setDriveState(next);
      }
    }, SIM_TICK_MS);

    return () => {
      clearInterval(timer);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
    };
  }, []);

  const handleSelectGear = (gear: DriveGear) => {
    const next = selectDriveGear(driveStateRef.current, gear);
    driveStateRef.current = next;
    setDriveState(next);
  };

  const handleBrakeStep = () => {
    const next = triggerBrakeStep(driveStateRef.current);
    driveStateRef.current = next;
    setDriveState(next);
  };

  const handleBrakeStop = () => {
    const next = triggerBrakeFullStop(driveStateRef.current);
    driveStateRef.current = next;
    setDriveState(next);
  };

  return (
    <div
      data-testid="motion-lab"
      onPointerDown={ensureOrientationPermission}
      className="space-y-3"
    >
      <VehicleStage
        activeGear={driveState.activeGear}
        speedPct={driveState.speedPct}
        steerPct={driveState.steerPct}
        isCentered={driveState.isCentered}
        isInverted={driveState.isInverted}
        isBraking={driveState.brakeRamp !== null}
        floorX={driveState.floorX}
        floorY={driveState.floorY}
        floorHeadingDeg={driveState.floorHeadingDeg}
        wheelTreadOffsetPx={driveState.wheelTreadOffsetPx}
      />

      <div data-testid="motion-controls-grid" className="grid grid-cols-2 items-stretch gap-2.5">
        <div className="flex flex-col gap-1.5">
          <span className="px-0.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
            Brake
          </span>
          <BrakePedal
            speedPct={driveState.speedPct}
            activeGear={driveState.activeGear}
            onBrakeStep={handleBrakeStep}
            onBrakeStop={handleBrakeStop}
            isBraking={driveState.brakeRamp !== null}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="px-0.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
            Gearbox
          </span>
          <GearBox
            activeGear={driveState.activeGear}
            onSelectGear={handleSelectGear}
            onSelectNeutral={handleBrakeStop}
          />
        </div>
      </div>
    </div>
  );
}
