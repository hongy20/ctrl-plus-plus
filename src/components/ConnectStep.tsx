import { useState } from 'react';
import { getBatteryBarColor } from '../core/battery-curves.ts';
import { LOW_BATTERY_CUTOFF_PCT } from '../core/constants.ts';
import {
  BATTERY_TYPES,
  HUB_LED_COLORS,
  type BatteryType,
  type HubLedColor,
} from '../core/contracts.ts';
import type { VehicleSession } from '../session/vehicle-session.ts';

export interface ConnectStepProps {
  session: VehicleSession;
  onNext: () => void;
}

const LED_META = {
  pink: { label: 'Pink', hex: '#f472b6' },
  purple: { label: 'Purple', hex: '#a855f7' },
  blue: { label: 'Blue', hex: '#3b82f6' },
  'light-blue': { label: 'Light Blue', hex: '#7dd3fc' },
  cyan: { label: 'Cyan', hex: '#22d3ee' },
  green: { label: 'Green', hex: '#22c55e' },
  yellow: { label: 'Yellow', hex: '#facc15' },
  orange: { label: 'Orange', hex: '#fb923c' },
  red: { label: 'Red', hex: '#ef4444' },
  white: { label: 'White', hex: '#f8fafc' },
} as const satisfies Record<HubLedColor, { label: string; hex: string }>;

const BATTERY_LABELS = {
  alkaline: 'Alkaline (6×AA)',
  nimh: 'NiMH (6×AA)',
} as const satisfies Record<BatteryType, string>;

/** Wizard Step 1: guide hub connection, display battery/temp, save chemistry and LED color. */
export function ConnectStep({ session, onNext }: ConnectStepProps) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const state = session.getState();
  const caps = session.getCapabilities();
  const profile = session.hub.getProfile();
  const batteryPct = session.hub.getBatteryPct();
  const voltageMv = session.hub.getVoltageMv();
  const tempDeciC = session.hub.getTemperatureDeciC();
  const connected = state !== 'DISCONNECTED' && state !== 'CONNECTING';
  const lowBattery =
    connected &&
    (session.drive.isLowBatteryCutoff() ||
      (batteryPct !== null && batteryPct < LOW_BATTERY_CUTOFF_PCT));

  const activeLed = profile?.ledColor ?? 'cyan';
  const activeBatteryType = profile?.batteryType ?? 'alkaline';

  const runAction = async (fn: () => Promise<unknown>) => {
    setErrorMsg(null);
    try {
      await fn();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <section
      data-testid="wizard-step-1"
      className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-4 py-4"
    >
      {!connected ? (
        <div
          style={{
            backgroundColor: 'var(--theme-surface, #071c26)',
            borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
          }}
          className="my-auto space-y-3 rounded-2xl border p-5 text-center"
        >
          <div
            style={{
              borderColor: 'var(--theme-accent-border, rgba(34, 211, 238, 0.4))',
              backgroundColor: 'var(--theme-accent-soft, rgba(34, 211, 238, 0.16))',
            }}
            className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border text-2xl"
          >
            🔌
          </div>
          <h2 className="text-lg font-bold text-white">Connect Your Hub</h2>
          <p
            style={{ color: 'var(--theme-text-muted, #94becb)' }}
            className="text-xs leading-relaxed"
          >
            Power on your LEGO Technic Hub until the LED blinks, then tap Connect Hub below.
          </p>
          {errorMsg && (
            <p role="alert" className="rounded-lg border border-rose-500/60 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </p>
          )}
          <button
            type="button"
            data-testid="step1-connect-btn"
            disabled={!caps.canConnect || state === 'CONNECTING'}
            onClick={() => void runAction(() => session.hub.connect())}
            style={{
              backgroundColor: 'var(--theme-accent, #22d3ee)',
              color: 'var(--theme-on-accent, #020617)',
            }}
            className="w-full rounded-xl px-4 py-3 text-sm font-extrabold transition hover:brightness-110 disabled:opacity-50"
          >
            {state === 'CONNECTING' ? 'Connecting...' : 'Connect Hub'}
          </button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          <div
            style={{
              backgroundColor: 'var(--theme-surface, #071c26)',
              borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
            }}
            className="flex items-center justify-between rounded-xl border p-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
                style={{
                  backgroundColor: LED_META[activeLed].hex,
                  boxShadow: `0 0 10px ${LED_META[activeLed].hex}`,
                }}
              />
              <div className="min-w-0">
                <div data-testid="step1-hub-name" className="truncate text-sm font-bold text-white">
                  {profile?.name ?? 'LEGO Hub'}
                </div>
                <div className="text-xs text-emerald-300">Connected · {state}</div>
              </div>
            </div>
            <button
              type="button"
              data-testid="step1-disconnect-btn"
              disabled={!caps.canDisconnect}
              onClick={() => void runAction(() => session.hub.disconnect())}
              style={{
                backgroundColor: 'var(--theme-surface-elevated, #0c2836)',
                borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
              }}
              className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:brightness-115 disabled:opacity-40"
            >
              Disconnect
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div
              style={
                lowBattery
                  ? undefined
                  : {
                      backgroundColor: 'var(--theme-surface, #071c26)',
                      borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
                    }
              }
              className={`rounded-xl border p-3 ${
                lowBattery ? 'border-rose-500 bg-rose-950/40' : ''
              }`}
            >
              <div style={{ color: 'var(--theme-text-muted, #94becb)' }} className="text-xs">
                Battery
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span
                  data-testid="step1-battery-pct"
                  className={`font-mono text-2xl font-black ${
                    lowBattery ? 'text-rose-300' : 'text-white'
                  }`}
                >
                  {batteryPct !== null ? `${batteryPct}%` : '--'}
                </span>
                <span
                  data-testid="step1-voltage"
                  style={{ color: 'var(--theme-text-muted, #94becb)' }}
                  className="font-mono text-xs"
                >
                  {voltageMv !== null ? `${(voltageMv / 1000).toFixed(2)}V` : '--'}
                </span>
              </div>
              <div
                style={{ backgroundColor: 'var(--theme-track, #05151e)' }}
                className="mt-2 h-2 w-full overflow-hidden rounded-full"
              >
                <div
                  data-testid="step1-battery-bar"
                  className="h-full rounded-full transition-colors"
                  style={{
                    width: `${Math.max(0, Math.min(100, batteryPct ?? 0))}%`,
                    backgroundColor: getBatteryBarColor(batteryPct ?? 0),
                  }}
                />
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'var(--theme-surface, #071c26)',
                borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
              }}
              className="flex flex-col justify-between rounded-xl border p-3"
            >
              <div style={{ color: 'var(--theme-text-muted, #94becb)' }} className="text-xs">
                Temperature
              </div>
              <div data-testid="step1-temp" className="font-mono text-2xl font-black text-white">
                {tempDeciC !== null ? `${(tempDeciC / 10).toFixed(1)}°C` : '--'}
              </div>
              <div className="text-xs text-emerald-300">Hub sensor</div>
            </div>
          </div>

          {lowBattery && (
            <div
              role="alert"
              data-testid="step1-low-battery-warning"
              className="rounded-xl border border-rose-500/80 bg-rose-950/60 p-2.5 text-xs text-rose-200"
            >
              <strong>Low battery (&lt; {LOW_BATTERY_CUTOFF_PCT}%):</strong> Next is disabled. Switch
              battery chemistry if incorrect, or replace batteries.
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="rounded-lg border border-rose-500/60 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </p>
          )}

          <div
            style={{
              backgroundColor: 'var(--theme-surface, #071c26)',
              borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
            }}
            className="space-y-2 rounded-xl border p-3"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Battery Type</span>
              <span style={{ color: 'var(--theme-text-muted, #94becb)' }}>Saved per hub</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {BATTERY_TYPES.map((batteryType) => {
                const active = activeBatteryType === batteryType;
                return (
                  <button
                    key={batteryType}
                    type="button"
                    data-testid={`step1-battery-${batteryType}`}
                    aria-pressed={active}
                    disabled={!profile}
                    onClick={() => {
                      if (!profile) return;
                      void runAction(() =>
                        session.hub.updateParameters(profile.hubId, { batteryType }),
                      );
                    }}
                    style={
                      active
                        ? {
                            borderColor: 'var(--theme-accent-border, rgba(34, 211, 238, 0.72))',
                            backgroundColor: 'var(--theme-accent-soft, rgba(34, 211, 238, 0.16))',
                            color: 'var(--theme-accent-text, #cffafe)',
                          }
                        : {
                            backgroundColor: 'var(--theme-track, #05151e)',
                            borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
                          }
                    }
                    className={`rounded-lg border px-3 py-2 text-xs font-bold transition disabled:opacity-40 ${
                      active ? '' : 'text-slate-300 hover:brightness-115'
                    }`}
                  >
                    {BATTERY_LABELS[batteryType]}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              backgroundColor: 'var(--theme-surface, #071c26)',
              borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.26))',
            }}
            className="space-y-2 rounded-xl border p-3"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Hub LED Color</span>
              <span className="font-mono text-slate-200">{LED_META[activeLed].label}</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {HUB_LED_COLORS.map((color) => {
                const meta = LED_META[color];
                const active = activeLed === color;
                return (
                  <button
                    key={color}
                    type="button"
                    data-testid={`step1-led-${color}`}
                    aria-label={`Set LED ${meta.label}`}
                    aria-pressed={active}
                    disabled={!caps.canSetLed}
                    onClick={() => void runAction(() => session.hub.setLed(color))}
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--theme-surface-elevated, #0c2836)',
                            borderColor: meta.hex,
                            boxShadow: `0 0 0 1px ${meta.hex}, 0 0 10px var(--theme-accent-glow)`,
                          }
                        : {
                            backgroundColor: 'var(--theme-track, #05151e)',
                            borderColor: 'var(--theme-border-subtle, rgba(34, 211, 238, 0.2))',
                          }
                    }
                    className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-xs transition hover:brightness-115 disabled:opacity-40 ${
                      active ? 'text-white' : 'text-slate-300'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 rounded-full border border-slate-500/70"
                      style={{ backgroundColor: meta.hex }}
                    />
                    <span className="w-full truncate text-center leading-none">
                      {meta.label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-auto pt-1">
            <button
              type="button"
              data-testid="step1-next-btn"
              disabled={lowBattery || state !== 'READY'}
              onClick={onNext}
              style={
                !lowBattery && state === 'READY'
                  ? {
                      backgroundColor: 'var(--theme-accent, #22d3ee)',
                      color: 'var(--theme-on-accent, #020617)',
                    }
                  : undefined
              }
              className="w-full rounded-xl px-4 py-3 text-sm font-extrabold transition hover:brightness-110 disabled:bg-slate-800 disabled:text-slate-500"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
