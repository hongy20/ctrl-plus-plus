import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HUB_LED_COLORS, type HubLedColor } from './contracts.ts';
import {
  type CalibrationEpochScope,
  commitHubCalibration,
  forgetHub,
  getHubCalibrationEpoch,
  getOrCreateHubProfile,
  listRememberedHubs,
  onHubCalibrationEpochChange,
  resetHubCalibration,
  saveHubCalibration,
  updateHubParameters,
  verifyHubCalibrationCommit,
  withHubLock,
} from './storage.ts';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('Per-Hub Profile Storage (src/core/storage.ts)', () => {
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', mockStorage);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('seeds unknown hub from 42124 defaults and preserves custom name/tuning on reconnect', async () => {
    await expect(getOrCreateHubProfile('   ', 'Blank')).rejects.toThrow(/non-empty/i);

    const seeded = await getOrCreateHubProfile('hub-1', 'Buggy Hub');
    expect(seeded.legoSetId).toBe('42124');
    expect(seeded.name).toBe('Buggy Hub');
    expect(HUB_LED_COLORS).toContain(seeded.ledColor);
    expect(seeded.batteryType).toBe('alkaline');
    expect(seeded.tireDiameterMm).toBe(75.1);
    expect(seeded.calibration).toEqual({ kCal: 1.0 });

    await updateHubParameters('hub-1', {
      name: 'My Buggy',
      ledColor: 'light-blue',
      tireDiameterMm: 80,
    });
    await saveHubCalibration('hub-1', { kCal: 1.05 });

    vi.spyOn(Date, 'now').mockReturnValue(seeded.lastConnectedAt + 5000);
    const reconnected = await getOrCreateHubProfile('hub-1', 'Technic Hub');
    expect(reconnected.name).toBe('My Buggy');
    expect(reconnected.ledColor).toBe('light-blue');
    expect(reconnected.tireDiameterMm).toBe(80);
    expect(reconnected.calibration).toEqual({ kCal: 1.05 });
    expect(reconnected.lastConnectedAt).toBe(seeded.lastConnectedAt + 5000);
  });

  it('handles corrupt JSON and unavailable localStorage via in-memory fallback', async () => {
    mockStorage.setItem('ctrlpp:hub:hub-corrupt', '{bad json');
    const recovered = await getOrCreateHubProfile('hub-corrupt', 'Recovered Hub');
    expect(recovered.legoSetId).toBe('42124');
    expect(recovered.name).toBe('Recovered Hub');

    const throwingStorage: Storage = {
      get length(): number {
        throw new Error('SecurityError');
      },
      clear() {
        throw new Error('SecurityError');
      },
      getItem() {
        throw new Error('SecurityError');
      },
      key() {
        throw new Error('SecurityError');
      },
      removeItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };
    vi.stubGlobal('localStorage', throwingStorage);

    const memProfile = await getOrCreateHubProfile('hub-mem', 'Memory Hub');
    expect(memProfile.name).toBe('Memory Hub');
    const updated = await updateHubParameters('hub-mem', { name: 'Memory Updated' });
    expect(updated.name).toBe('Memory Updated');
    expect(listRememberedHubs().some((h) => h.hubId === 'hub-mem')).toBe(true);
    await forgetHub('hub-mem');
    expect(listRememberedHubs().some((h) => h.hubId === 'hub-mem')).toBe(false);

    // Non-conforming entry in in-memory fallback is deleted on load
    vi.spyOn(JSON, 'stringify').mockReturnValueOnce('{"bad":true}');
    await getOrCreateHubProfile('hub-mem-bad', 'Bad Mem');
    const parseSpy = vi.spyOn(JSON, 'parse');
    expect(listRememberedHubs().some((h) => h.hubId === 'hub-mem-bad')).toBe(false);
    expect(parseSpy).toHaveBeenCalledTimes(1);
    parseSpy.mockClear();
    expect(listRememberedHubs().some((h) => h.hubId === 'hub-mem-bad')).toBe(false);
    expect(parseSpy).not.toHaveBeenCalled();
    await expect(updateHubParameters('hub-mem-bad', { name: 'X' })).rejects.toThrow(/not found/i);
    parseSpy.mockRestore();
  });

  it('validates speed calibration patches and enforces epoch checks and atomic steering verification', async () => {
    await getOrCreateHubProfile('hub-1', 'Hub 1');

    const withSpeed = await saveHubCalibration('hub-1', { kCal: 1.05 });
    expect(withSpeed.calibration).toEqual({ kCal: 1.05 });

    const updatedSpeed = await saveHubCalibration('hub-1', { kCal: 1.08 });
    expect(updatedSpeed.calibration).toEqual({ kCal: 1.08 });

    await expect(saveHubCalibration('hub-1', { kCal: Infinity })).rejects.toThrow();
    await expect(saveHubCalibration('hub-1', { kCal: NaN })).rejects.toThrow();
    await expect(saveHubCalibration('hub-1', { kCal: 0 })).rejects.toThrow();
    await expect(saveHubCalibration('missing-hub', { kCal: 1.0 })).rejects.toThrow(/not found/i);

    const currentEpoch = getHubCalibrationEpoch('hub-1');
    await expect(saveHubCalibration('hub-1', { kCal: 1.2 }, 'stale-epoch')).rejects.toThrow(/epoch/i);

    const verifiedSpy = vi.fn();
    await verifyHubCalibrationCommit('hub-1', currentEpoch, verifiedSpy);
    expect(verifiedSpy).toHaveBeenCalledTimes(1);
    await expect(verifyHubCalibrationCommit('hub-1', 'stale-epoch', verifiedSpy)).rejects.toThrow(
      /epoch/i,
    );
    await expect(verifyHubCalibrationCommit('missing-hub', currentEpoch, verifiedSpy)).rejects.toThrow(
      /not found/i,
    );
    expect(verifiedSpy).toHaveBeenCalledTimes(1);

    let committedName = '';
    const committed = await commitHubCalibration('hub-1', currentEpoch, { kCal: 1.12 }, (p) => {
      committedName = p.name;
    });
    expect(committed.calibration.kCal).toBe(1.12);
    expect(committedName).toBe('Hub 1');

    // Throwing beforeCommit aborts inside withHubLock without writing or invoking onCommitted
    const onCommittedSpy = vi.fn();
    let sawLock = false;
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, cb: () => Promise<unknown>) => {
          sawLock = true;
          return cb();
        },
      },
    });
    await expect(
      commitHubCalibration(
        'hub-1',
        currentEpoch,
        { kCal: 1.44 },
        onCommittedSpy,
        () => {
          expect(sawLock).toBe(true);
          throw new Error('Aborted before commit');
        },
      ),
    ).rejects.toThrow(/aborted before commit/i);
    expect(onCommittedSpy).not.toHaveBeenCalled();
    expect(listRememberedHubs().find((h) => h.hubId === 'hub-1')?.calibration.kCal).toBe(1.12);

    // Non-throwing beforeCommit runs inside lock and allows commit
    const okBefore = vi.fn();
    const committedAfterGuard = await commitHubCalibration(
      'hub-1',
      currentEpoch,
      { kCal: 1.15 },
      onCommittedSpy,
      okBefore,
    );
    expect(okBefore).toHaveBeenCalledTimes(1);
    expect(onCommittedSpy).toHaveBeenCalledTimes(1);
    expect(committedAfterGuard.calibration.kCal).toBe(1.15);
  });

  it('validates parameter overrides and rotates scoped epochs on diameter vs preset changes', async () => {
    await getOrCreateHubProfile('hub-1', 'Hub 1');
    await saveHubCalibration('hub-1', { kCal: 1.15 });

    const observed: Array<{ hubId: string; scope: CalibrationEpochScope }> = [];
    const unsubscribe = onHubCalibrationEpochChange((hubId, _epoch, scope) => {
      observed.push({ hubId, scope });
    });

    const overridden = await updateHubParameters('hub-1', {
      name: 'Desert Racer',
      ledColor: 'cyan',
      tireDiameterMm: 81.6,
    });
    expect(overridden.name).toBe('Desert Racer');
    expect(overridden.ledColor).toBe('cyan');
    expect(overridden.tireDiameterMm).toBe(81.6);
    expect(overridden.calibration).toEqual({ kCal: 1.0 });
    expect(observed).toEqual([{ hubId: 'hub-1', scope: 'distance' }]);

    await expect(
      saveHubCalibration('hub-1', { kCal: 1.3 }, 'prior-epoch'),
    ).rejects.toThrow(/epoch/i);

    await expect(
      updateHubParameters('hub-1', { name: '   ', tireDiameterMm: -10 }),
    ).rejects.toThrow();
    await expect(updateHubParameters('hub-1', { tireDiameterMm: Infinity })).rejects.toThrow();
    await expect(updateHubParameters('hub-1', { legoSetId: '   ' })).rejects.toThrow();
    await expect(updateHubParameters('hub-1', { ledColor: 'magenta' as HubLedColor })).rejects.toThrow(
      /must be one of/i,
    );
    await expect(updateHubParameters('hub-1', { ledColor: 5 as unknown as HubLedColor })).rejects.toThrow(
      /must be one of/i,
    );
    await expect(updateHubParameters('missing-hub', { name: 'X' })).rejects.toThrow(/not found/i);

    const afterInvalid = listRememberedHubs().find((h) => h.hubId === 'hub-1');
    expect(afterInvalid?.name).toBe('Desert Racer');
    expect(afterInvalid?.tireDiameterMm).toBe(81.6);

    const switched = await updateHubParameters('hub-1', { legoSetId: 'other-set' });
    expect(switched.legoSetId).toBe('other-set');
    expect(switched.tireDiameterMm).toBe(75.1);
    expect(switched.calibration).toEqual({ kCal: 1.0 });
    expect(observed).toEqual([
      { hubId: 'hub-1', scope: 'distance' },
      { hubId: 'hub-1', scope: 'full' },
    ]);
    unsubscribe();
  });

  it('lists hubs newest first, resets calibration keeping identity, and broadcasts scoped epoch rotations', async () => {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1000);
    await getOrCreateHubProfile('hub-old', 'Old Hub');
    nowSpy.mockReturnValue(3000);
    await getOrCreateHubProfile('hub-new', 'New Hub');
    mockStorage.setItem('ctrlpp:hub:hub-broken', 'not-json');
    mockStorage.setItem('ctrlpp:hub:hub-invalid-shape', JSON.stringify({ hubId: 'x', ledColor: 99 }));

    const hubs = listRememberedHubs();
    expect(hubs.map((h) => h.hubId)).toEqual(['hub-new', 'hub-old']);
    expect(mockStorage.getItem('ctrlpp:hub:hub-broken')).toBeNull();
    expect(mockStorage.getItem('ctrlpp:hub:hub-invalid-shape')).toBeNull();

    await updateHubParameters('hub-new', { name: 'Custom New', ledColor: 'yellow', tireDiameterMm: 90 });
    await saveHubCalibration('hub-new', { kCal: 1.2 });

    const posted: unknown[] = [];
    const bcHandlers = new Set<(event: MessageEvent) => void>();
    class FakeBroadcastChannel {
      addEventListener(_type: string, handler: (event: MessageEvent) => void) {
        bcHandlers.add(handler);
      }
      removeEventListener(_type: string, handler: (event: MessageEvent) => void) {
        bcHandlers.delete(handler);
      }
      postMessage(data: unknown) {
        posted.push(data);
        for (const handler of bcHandlers) {
          handler({ data } as MessageEvent);
        }
      }
      close() {
        bcHandlers.clear();
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);

    const storageListeners = new Set<(event: StorageEvent) => void>();
    vi.stubGlobal('addEventListener', (_type: string, handler: (event: StorageEvent) => void) => {
      storageListeners.add(handler);
    });
    vi.stubGlobal('removeEventListener', (_type: string, handler: (event: StorageEvent) => void) => {
      storageListeners.delete(handler);
    });

    const observedEvents: Array<{ hubId: string; epoch: string; scope: CalibrationEpochScope }> = [];
    const unsubscribe = onHubCalibrationEpochChange((hubId, epoch, scope) => {
      observedEvents.push({ hubId, epoch, scope });
    });

    const epochBeforeReset = getHubCalibrationEpoch('hub-new');
    const resetProfile = await resetHubCalibration('hub-new');
    expect(resetProfile.name).toBe('Custom New');
    expect(resetProfile.ledColor).toBe('yellow');
    expect(resetProfile.tireDiameterMm).toBe(75.1);
    expect(resetProfile.calibration).toEqual({ kCal: 1.0 });
    expect(getHubCalibrationEpoch('hub-new')).not.toBe(epochBeforeReset);
    await expect(saveHubCalibration('hub-new', { kCal: 1.1 }, epochBeforeReset)).rejects.toThrow(
      /epoch/i,
    );
    await expect(resetHubCalibration('missing-hub')).rejects.toThrow(/not found/i);

    for (const listener of storageListeners) {
      listener({ key: 'ctrlpp:epoch:hub-remote', newValue: 'epoch-remote' } as StorageEvent);
      listener({ key: 'ctrlpp:epoch:hub-remote-distance', newValue: 'distance:remote-2' } as StorageEvent);
    }

    const epochBeforeForget = getHubCalibrationEpoch('hub-new');
    await forgetHub('hub-new');
    expect(listRememberedHubs().map((h) => h.hubId)).toEqual(['hub-old']);

    await getOrCreateHubProfile('hub-new', 'Recreated');
    await expect(saveHubCalibration('hub-new', { kCal: 1.1 }, epochBeforeForget)).rejects.toThrow(
      /epoch/i,
    );

    expect(posted.length).toBeGreaterThanOrEqual(2);
    expect(observedEvents).toContainEqual({
      hubId: 'hub-remote',
      epoch: 'epoch-remote',
      scope: 'full',
    });
    expect(observedEvents).toContainEqual({
      hubId: 'hub-remote-distance',
      epoch: 'distance:remote-2',
      scope: 'distance',
    });
    expect(observedEvents.some((e) => e.hubId === 'hub-new' && e.scope === 'full')).toBe(true);
    unsubscribe();
  });

  it('deletes unparseable, non-object, wrong-type, and extra/missing-property profiles on load', async () => {
    const validControl = {
      hubId: 'hub-valid-control',
      name: 'Control Buggy',
      legoSetId: '42124',
      ledColor: 'green',
      batteryType: 'alkaline',
      tireDiameterMm: 75.1,
      calibration: { kCal: 1.05 },
      lastConnectedAt: 9000,
    };
    mockStorage.setItem('ctrlpp:hub:hub-valid-control', JSON.stringify(validControl));

    // Unparseable or non-object entries
    const invalidRawEntries: Record<string, string> = {
      'ctrlpp:hub:hub-bad-json': '{bad',
      'ctrlpp:hub:hub-empty': '',
      'ctrlpp:hub:hub-array': '[1,2]',
      'ctrlpp:hub:hub-primitive': '42',
      'ctrlpp:hub:hub-null': 'null',
    };

    // Wrong data types
    const wrongTypeEntries: Record<string, unknown> = {
      'ctrlpp:hub:hub-type-led-1': { ...validControl, hubId: 'hub-type-led-1', ledColor: 1 },
      'ctrlpp:hub:hub-type-led-9': { ...validControl, hubId: 'hub-type-led-9', ledColor: 9 },
      'ctrlpp:hub:hub-type-led-10': { ...validControl, hubId: 'hub-type-led-10', ledColor: 10 },
      'ctrlpp:hub:hub-type-tire': { ...validControl, hubId: 'hub-type-tire', tireDiameterMm: '75.1' },
      'ctrlpp:hub:hub-type-cal-str': { ...validControl, hubId: 'hub-type-cal-str', calibration: 'bad' },
      'ctrlpp:hub:hub-type-cal-arr': { ...validControl, hubId: 'hub-type-cal-arr', calibration: [] },
      'ctrlpp:hub:hub-type-kcal': {
        ...validControl,
        hubId: 'hub-type-kcal',
        calibration: { kCal: '1.08' },
      },
      'ctrlpp:hub:hub-type-time': {
        ...validControl,
        hubId: 'hub-type-time',
        lastConnectedAt: '5000',
      },
    };

    // Missing or extra/obsolete properties
    const { ledColor: _omitLed, ...missingLed } = { ...validControl, hubId: 'hub-missing-led' };
    const { calibration: _omitCal, ...missingCal } = { ...validControl, hubId: 'hub-missing-cal' };
    const propertyEntries: Record<string, unknown> = {
      'ctrlpp:hub:hub-missing-led': missingLed,
      'ctrlpp:hub:hub-missing-cal': missingCal,
      'ctrlpp:hub:hub-missing-kcal': {
        ...validControl,
        hubId: 'hub-missing-kcal',
        calibration: {},
      },
      'ctrlpp:hub:hub-extra-top': {
        ...validControl,
        hubId: 'hub-extra-top',
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        extraField: true,
      },
      'ctrlpp:hub:hub-extra-steer-valid': {
        ...validControl,
        hubId: 'hub-extra-steer-valid',
        calibration: { leftLimit: -85, rightLimit: 85, centerPos: 0, kCal: 1.08 },
      },
      'ctrlpp:hub:hub-extra-steer-bad': {
        ...validControl,
        hubId: 'hub-extra-steer-bad',
        calibration: { leftLimit: 120, rightLimit: -10, centerPos: 500, kCal: 1.04 },
      },
    };

    for (const [key, raw] of Object.entries(invalidRawEntries)) {
      mockStorage.setItem(key, raw);
    }
    for (const [key, obj] of Object.entries({ ...wrongTypeEntries, ...propertyEntries })) {
      mockStorage.setItem(key, JSON.stringify(obj));
    }

    const remembered = listRememberedHubs();
    expect(remembered.map((h) => h.hubId)).toEqual(['hub-valid-control']);

    for (const key of [
      ...Object.keys(invalidRawEntries),
      ...Object.keys(wrongTypeEntries),
      ...Object.keys(propertyEntries),
    ]) {
      expect(mockStorage.getItem(key)).toBeNull();
    }
    expect(mockStorage.getItem('ctrlpp:hub:hub-valid-control')).not.toBeNull();

    // Connecting to a hub with legacy numeric ledColor and obsolete fields deletes & re-seeds clean defaults
    mockStorage.setItem(
      'ctrlpp:hub:hub-legacy-num-led',
      JSON.stringify({
        hubId: 'hub-legacy-num-led',
        name: 'Legacy Fox',
        legoSetId: '42124',
        ledColor: 9,
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: -85, rightLimit: 85, centerPos: 0, kCal: 1.08 },
        lastConnectedAt: 5000,
      }),
    );
    const reseeded = await getOrCreateHubProfile('hub-legacy-num-led', 'Technic Hub');
    expect(reseeded.name).toBe('Technic Hub');
    expect(HUB_LED_COLORS).toContain(reseeded.ledColor);
    expect(reseeded.tireDiameterMm).toBe(75.1);
    expect(reseeded.calibration).toEqual({ kCal: 1.0 });
    expect('steeringClampRatio' in reseeded).toBe(false);
    expect('defaultBrakeIntensity' in reseeded).toBe(false);
    const persistedRaw = JSON.parse(
      mockStorage.getItem('ctrlpp:hub:hub-legacy-num-led') ?? '{}',
    ) as Record<string, unknown>;
    expect(persistedRaw.name).toBe('Technic Hub');
    expect(persistedRaw.calibration).toEqual({ kCal: 1.0 });
    expect('steeringClampRatio' in persistedRaw).toBe(false);
  });

  it('deletes profiles with invalid values or hubId mismatches, rejects write lookups, and rotates pre-existing epochs on re-seed', async () => {
    const base = {
      hubId: 'hub-base',
      name: 'Valid Hub',
      legoSetId: '42124',
      ledColor: 'blue',
      batteryType: 'alkaline',
      tireDiameterMm: 75.1,
      calibration: { kCal: 1.05 },
      lastConnectedAt: 5000,
    };

    const invalidValueEntries: Record<string, unknown> = {
      'ctrlpp:hub:hub-val-name': { ...base, hubId: 'hub-val-name', name: '   ' },
      'ctrlpp:hub:hub-val-set': { ...base, hubId: 'hub-val-set', legoSetId: '   ' },
      'ctrlpp:hub:hub-val-led-str': { ...base, hubId: 'hub-val-led-str', ledColor: 'magenta' },
      'ctrlpp:hub:hub-val-led-0': { ...base, hubId: 'hub-val-led-0', ledColor: 0 },
      'ctrlpp:hub:hub-val-led-11': { ...base, hubId: 'hub-val-led-11', ledColor: 11 },
      'ctrlpp:hub:hub-val-tire-0': { ...base, hubId: 'hub-val-tire-0', tireDiameterMm: 0 },
      'ctrlpp:hub:hub-val-tire-neg': { ...base, hubId: 'hub-val-tire-neg', tireDiameterMm: -10 },
      'ctrlpp:hub:hub-val-kcal-0': {
        ...base,
        hubId: 'hub-val-kcal-0',
        calibration: { kCal: 0 },
      },
      'ctrlpp:hub:hub-val-kcal-neg': {
        ...base,
        hubId: 'hub-val-kcal-neg',
        calibration: { kCal: -1 },
      },
      'ctrlpp:hub:hub-key-a': { ...base, hubId: 'hub-key-b' },
      'ctrlpp:hub: hub-pad ': { ...base, hubId: ' hub-pad ' },
      'ctrlpp:hub:': { ...base, hubId: '' },
    };

    for (const [key, obj] of Object.entries(invalidValueEntries)) {
      mockStorage.setItem(key, JSON.stringify(obj));
    }

    expect(listRememberedHubs()).toEqual([]);
    for (const key of Object.keys(invalidValueEntries)) {
      expect(mockStorage.getItem(key)).toBeNull();
    }

    // Write and verification operations delete non-conforming stored entries and reject as not found
    const writeTargets = [
      'hub-write-upd',
      'hub-write-save',
      'hub-write-commit',
      'hub-write-verify',
      'hub-write-reset',
    ];
    for (const id of writeTargets) {
      mockStorage.setItem(`ctrlpp:hub:${id}`, JSON.stringify({ ...base, hubId: id, ledColor: 9 }));
    }

    await expect(updateHubParameters('hub-write-upd', { name: 'X' })).rejects.toThrow(/not found/i);
    await expect(saveHubCalibration('hub-write-save', { kCal: 1.1 })).rejects.toThrow(/not found/i);
    await expect(
      commitHubCalibration('hub-write-commit', 'any-epoch', { kCal: 1.1 }),
    ).rejects.toThrow(/not found/i);
    const verifiedSpy = vi.fn();
    await expect(
      verifyHubCalibrationCommit('hub-write-verify', 'any-epoch', verifiedSpy),
    ).rejects.toThrow(/not found/i);
    expect(verifiedSpy).not.toHaveBeenCalled();
    await expect(resetHubCalibration('hub-write-reset')).rejects.toThrow(/not found/i);

    for (const id of writeTargets) {
      expect(mockStorage.getItem(`ctrlpp:hub:${id}`)).toBeNull();
    }

    // Re-seeding a previously valid hub whose stored entry became non-conforming rotates its pre-existing epoch
    await getOrCreateHubProfile('hub-corrupt-epoch', 'Initial Hub');
    const priorEpoch = getHubCalibrationEpoch('hub-corrupt-epoch');
    mockStorage.setItem(
      'ctrlpp:hub:hub-corrupt-epoch',
      JSON.stringify({ ...base, hubId: 'hub-corrupt-epoch', steeringClampRatio: 0.9 }),
    );

    const reseeded = await getOrCreateHubProfile('hub-corrupt-epoch', 'Fresh Hub');
    expect(reseeded.name).toBe('Fresh Hub');
    expect(reseeded.calibration).toEqual({ kCal: 1.0 });
    expect(getHubCalibrationEpoch('hub-corrupt-epoch')).not.toBe(priorEpoch);
    await expect(saveHubCalibration('hub-corrupt-epoch', { kCal: 1.2 }, priorEpoch)).rejects.toThrow(
      /epoch/i,
    );
  });

  it('persists battery chemistry, rejects unsupported values, and keeps it across resets and preset switches', async () => {
    await getOrCreateHubProfile('hub-bat', 'Battery Hub');
    const nimh = await updateHubParameters('hub-bat', { batteryType: 'nimh' });
    expect(nimh.batteryType).toBe('nimh');

    await expect(
      updateHubParameters('hub-bat', { batteryType: 'lipo' as unknown as 'nimh' }),
    ).rejects.toThrow(/batteryType/i);
    expect(listRememberedHubs().find((h) => h.hubId === 'hub-bat')?.batteryType).toBe('nimh');

    const switched = await updateHubParameters('hub-bat', { legoSetId: 'other-set' });
    expect(switched.batteryType).toBe('nimh');
    const reset = await resetHubCalibration('hub-bat');
    expect(reset.batteryType).toBe('nimh');

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    const reconnected = await getOrCreateHubProfile('hub-bat', 'Technic Hub');
    expect(reconnected.batteryType).toBe('nimh');
  });

  it('deletes stored profiles missing or holding unsupported battery chemistry and re-seeds alkaline', async () => {
    const base = {
      name: 'Old Hub',
      legoSetId: '42124',
      ledColor: 'blue',
      tireDiameterMm: 75.1,
      calibration: { kCal: 1.05 },
      lastConnectedAt: 5000,
    };
    mockStorage.setItem(
      'ctrlpp:hub:hub-ok',
      JSON.stringify({ ...base, hubId: 'hub-ok', batteryType: 'nimh' }),
    );
    mockStorage.setItem('ctrlpp:hub:hub-legacy', JSON.stringify({ ...base, hubId: 'hub-legacy' }));
    mockStorage.setItem(
      'ctrlpp:hub:hub-lipo',
      JSON.stringify({ ...base, hubId: 'hub-lipo', batteryType: 'lipo' }),
    );

    expect(listRememberedHubs().map((h) => h.hubId)).toEqual(['hub-ok']);
    expect(mockStorage.getItem('ctrlpp:hub:hub-legacy')).toBeNull();
    expect(mockStorage.getItem('ctrlpp:hub:hub-lipo')).toBeNull();

    mockStorage.setItem('ctrlpp:hub:hub-legacy', JSON.stringify({ ...base, hubId: 'hub-legacy' }));
    const reseeded = await getOrCreateHubProfile('hub-legacy', 'Fresh');
    expect(reseeded.batteryType).toBe('alkaline');
    expect(reseeded.name).toBe('Fresh');
  });

  it('serializes concurrent operations with in-process mutex and navigator.locks when present', async () => {
    const order: string[] = [];
    await Promise.all([
      withHubLock('hub-lock', async () => {
        order.push('start-1');
        await new Promise((r) => setTimeout(r, 15));
        order.push('end-1');
      }),
      withHubLock('hub-lock', async () => {
        order.push('start-2');
        order.push('end-2');
      }),
    ]);
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);

    const lockRequests: string[] = [];
    vi.stubGlobal('navigator', {
      locks: {
        request: async (name: string, cb: () => Promise<unknown>) => {
          lockRequests.push(name);
          return cb();
        },
      },
    });

    await withHubLock('hub-web-lock', () => 'ok');
    expect(lockRequests).toEqual(['ctrlpp:hub:hub-web-lock']);
  });
});
