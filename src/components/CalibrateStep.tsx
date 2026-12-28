import { useEffect, useState } from 'react';
import { DISTANCE_CAL_TARGET_METERS } from '../core/constants.ts';
import type { VehicleSession } from '../session/vehicle-session.ts';
import { DistanceCalRuler } from './DistanceCalRuler.tsx';

export interface CalibrateStepProps {
  session: VehicleSession;
  onBack: () => void;
  onNext: () => void;
}

/** Wizard Step 2: required session steering calibration and collapsible optional 1m distance calibration. */
export function CalibrateStep({ session, onBack, onNext }: CalibrateStepProps) {
  const [distExpanded, setDistExpanded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const state = session.getState();
  const caps = session.getCapabilities();
  const profile = session.hub.getProfile();
  const steeringReady = session.drive.isSteeringReady();
  const steerResult = session.calibration.getLastSteeringCalibrationResult();
  const theoreticalMeters = session.calibration.getDistanceTheoreticalMeters();
  const calWarning = session.calibration.getWarning();

  const [measuredMeters, setMeasuredMeters] = useState<number>(() =>
    profile
      ? Number((profile.calibration.kCal * theoreticalMeters).toFixed(2))
      : DISTANCE_CAL_TARGET_METERS,
  );

  useEffect(() => {
    setMeasuredMeters(
      profile
        ? Number((profile.calibration.kCal * theoreticalMeters).toFixed(2))
        : DISTANCE_CAL_TARGET_METERS,
    );
  }, [profile?.hubId, profile?.calibration.kCal, theoreticalMeters]);

  const runAction = async (fn: () => Promise<unknown>) => {
    setErrorMsg(null);
    setSavedNotice(null);
    try {
      await fn();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <section
      data-testid="wizard-step-2"
      className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 py-4"
    >
      <div
        style={
          steeringReady
            ? undefined
            : {
                backgroundColor: 'var(--theme-surface, #071c26)',
                borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
              }
        }
        className={`space-y-3 rounded-xl border p-4 ${
          steeringReady ? 'border-emerald-500/60 bg-emerald-950/20' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Steering Calibration</h2>
            <p style={{ color: 'var(--theme-text-muted, #94becb)' }} className="text-xs">
              Homes left/right stops and centers front wheels.
            </p>
          </div>
          <span
            data-testid="step2-steer-badge"
            className={`rounded-full border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${
              steeringReady
                ? 'border-emerald-400/60 bg-emerald-950 text-emerald-300'
                : 'border-amber-400/60 bg-amber-950 text-amber-300'
            }`}
          >
            {steeringReady ? 'Calibrated ✓' : 'Required'}
          </span>
        </div>

        <div
          data-testid="step2-steer-summary"
          style={{
            backgroundColor: 'var(--theme-track, #05151e)',
            borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
            color: steerResult ? undefined : 'var(--theme-text-muted, #94becb)',
          }}
          className={`flex min-h-9 items-center rounded-lg border px-3 font-mono text-xs ${
            steerResult ? 'text-emerald-200' : ''
          }`}
        >
          {steerResult
            ? `Left ${steerResult.leftLimit}° · Center ${steerResult.centerPos >= 0 ? '+' : ''}${steerResult.centerPos}° · Right ${steerResult.rightLimit >= 0 ? '+' : ''}${steerResult.rightLimit}°`
            : 'Steering Cal: --'}
        </div>

        <button
          type="button"
          data-testid="step2-calibrate-steering-btn"
          disabled={!caps.canCalibrate}
          onClick={() => void runAction(() => session.calibration.runSteering())}
          style={{
            backgroundColor: 'var(--theme-accent, #22d3ee)',
            color: 'var(--theme-on-accent, #020617)',
          }}
          className="w-full rounded-xl px-4 py-2.5 text-sm font-extrabold transition hover:brightness-110 disabled:opacity-50"
        >
          {state === 'CALIBRATING'
            ? 'Calibrating...'
            : steeringReady
              ? 'Re-run Steering Cal'
              : 'Calibrate Steering'}
        </button>
      </div>

      <div
        style={{
          backgroundColor: 'var(--theme-surface, #071c26)',
          borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
        }}
        className="rounded-xl border p-4"
      >
        <button
          type="button"
          data-testid="step2-distance-toggle"
          aria-expanded={distExpanded}
          onClick={() => setDistExpanded((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div>
            <div className="text-sm font-bold text-white">Optional: 1m Distance Cal</div>
            <div
              style={{ color: 'var(--theme-text-muted, #94becb)' }}
              className="font-mono text-xs"
            >
              Current kCal: {profile ? profile.calibration.kCal.toFixed(3) : '1.000'}
            </div>
          </div>
          <span
            style={{
              backgroundColor: 'var(--theme-surface-elevated, #0c2836)',
              borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
            }}
            className="rounded-lg border px-2.5 py-1 font-mono text-xs text-slate-200"
          >
            {distExpanded ? 'Hide ▲' : 'Open ▼'}
          </span>
        </button>

        {distExpanded && (
          <div
            data-testid="step2-distance-panel"
            style={{ borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))' }}
            className="mt-3 space-y-3 border-t pt-3"
          >
            {calWarning && (
              <div
                role="alert"
                data-testid="step2-cal-warning"
                className="flex items-start justify-between gap-2 rounded-lg border border-amber-500/60 bg-amber-950/60 p-2 text-xs text-amber-200"
              >
                <span>{calWarning}</span>
                <button
                  type="button"
                  onClick={() => session.calibration.clearWarning()}
                  className="shrink-0 underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            <button
              type="button"
              data-testid="step2-distance-drive-btn"
              disabled={!caps.canStartDistanceCalibration}
              onClick={() => void runAction(() => session.calibration.startDistance())}
              style={{
                borderColor: 'var(--theme-accent-border, rgba(56, 189, 248, 0.6))',
                backgroundColor: 'var(--theme-accent-soft, rgba(14, 165, 233, 0.16))',
                color: 'var(--theme-accent-text, #e0f2fe)',
              }}
              className="w-full rounded-lg border px-3 py-2 text-xs font-bold transition hover:brightness-110 disabled:opacity-40"
            >
              Start 1m Drive
            </button>

            <DistanceCalRuler
              valueMeters={measuredMeters}
              theoreticalMeters={theoreticalMeters}
              disabled={!caps.canSaveDistanceCalibration}
              onChange={setMeasuredMeters}
            />

            <button
              type="button"
              data-testid="step2-distance-save-btn"
              disabled={!caps.canSaveDistanceCalibration}
              onClick={() =>
                void runAction(async () => {
                  const updated = await session.calibration.saveDistance(measuredMeters);
                  setSavedNotice(`Saved kCal = ${updated.calibration.kCal.toFixed(3)}`);
                })
              }
              className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              Save
            </button>

            {savedNotice && (
              <div className="font-mono text-xs text-emerald-300">{savedNotice}</div>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <p role="alert" className="rounded-lg border border-rose-500/60 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {errorMsg}
        </p>
      )}

      <div className="mt-auto grid grid-cols-3 gap-2 pt-2">
        <button
          type="button"
          data-testid="step2-back-btn"
          disabled={state === 'CALIBRATING'}
          onClick={onBack}
          className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-3 text-sm font-bold text-slate-100 hover:bg-slate-700 disabled:opacity-40"
        >
          Back
        </button>
        <button
          type="button"
          data-testid="step2-next-btn"
          disabled={!steeringReady || state !== 'READY' || session.drive.isLowBatteryCutoff()}
          onClick={onNext}
          style={
            steeringReady && state === 'READY' && !session.drive.isLowBatteryCutoff()
              ? {
                  backgroundColor: 'var(--theme-accent, #22d3ee)',
                  color: 'var(--theme-on-accent, #020617)',
                }
              : undefined
          }
          className="col-span-2 rounded-xl px-4 py-3 text-sm font-extrabold transition hover:brightness-110 disabled:bg-slate-800 disabled:text-slate-500"
        >
          Next
        </button>
      </div>
    </section>
  );
}
