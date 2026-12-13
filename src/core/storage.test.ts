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
    expect(observed).toEqual([{ hubId: 'hub-1', scope: 'speed' }]);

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
      { hubId: 'hub-1', scope: 'speed' },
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
      listener({ key: 'ctrlpp:epoch:hub-remote-speed', newValue: 'speed:remote-2' } as StorageEvent);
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
      hubId: 'hub-remote-speed',
      epoch: 'speed:remote-2',
      scope: 'speed',
    });
    expect(observedEvents.some((e) => e.hubId === 'hub-new' && e.scope === 'full')).toBe(true);
    unsubscribe();
  });

  it('migrates legacy ledColor and strips obsolete tuning and steering calibration fields (even malformed)', async () => {
    mockStorage.setItem(
      'ctrlpp:hub:hub-legacy-red',
      JSON.stringify({
        hubId: 'hub-legacy-red',
        name: 'Legacy Buggy',
        legoSetId: '42124',
        ledColor: 9,
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: -85, rightLimit: 85, centerPos: 0, kCal: 1.08 },
        lastConnectedAt: 5000,
      }),
    );
    mockStorage.setItem(
      'ctrlpp:hub:hub-legacy-malformed-steer',
      JSON.stringify({
        hubId: 'hub-legacy-malformed-steer',
        name: 'Legacy Malformed Steer',
        legoSetId: '42124',
        ledColor: 'blue',
        tireDiameterMm: 75.1,
        calibration: { leftLimit: 120, rightLimit: -10, centerPos: 500, kCal: 1.04 },
        lastConnectedAt: 4500,
      }),
    );
    mockStorage.setItem(
      'ctrlpp:hub:hub-legacy-pink',
      JSON.stringify({
        hubId: 'hub-legacy-pink',
        name: 'Legacy Pink',
        legoSetId: '42124',
        ledColor: 1,
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 },
        lastConnectedAt: 4000,
      }),
    );
    mockStorage.setItem(
      'ctrlpp:hub:hub-legacy-white',
      JSON.stringify({
        hubId: 'hub-legacy-white',
        name: 'Legacy White',
        legoSetId: '42124',
        ledColor: 10,
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 },
        lastConnectedAt: 3000,
      }),
    );
    mockStorage.setItem(
      'ctrlpp:hub:hub-corrupt-zero',
      JSON.stringify({
        hubId: 'hub-corrupt-zero',
        name: 'Corrupt Zero',
        legoSetId: '42124',
        ledColor: 0,
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 },
        lastConnectedAt: 2000,
      }),
    );
    mockStorage.setItem(
      'ctrlpp:hub:hub-corrupt-eleven',
      JSON.stringify({
        hubId: 'hub-corrupt-eleven',
        name: 'Corrupt Eleven',
        legoSetId: '42124',
        ledColor: 11,
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 },
        lastConnectedAt: 1500,
      }),
    );
    mockStorage.setItem(
      'ctrlpp:hub:hub-corrupt-name',
      JSON.stringify({
        hubId: 'hub-corrupt-name',
        name: 'Corrupt Name',
        legoSetId: '42124',
        ledColor: 'magenta',
        tireDiameterMm: 75.1,
        steeringClampRatio: 0.9,
        defaultBrakeIntensity: 0.6,
        calibration: { leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 },
        lastConnectedAt: 1000,
      }),
    );

    const remembered = listRememberedHubs();
    expect(remembered.map((h) => [h.hubId, h.ledColor])).toEqual([
      ['hub-legacy-red', 'red'],
      ['hub-legacy-malformed-steer', 'blue'],
      ['hub-legacy-pink', 'pink'],
      ['hub-legacy-white', 'white'],
    ]);

    const migrated = await getOrCreateHubProfile('hub-legacy-red', 'Technic Hub');
    expect(migrated.name).toBe('Legacy Buggy');
    expect(migrated.ledColor).toBe('red');
    expect(migrated.tireDiameterMm).toBe(75.1);
    expect('steeringClampRatio' in migrated).toBe(false);
    expect('defaultBrakeIntensity' in migrated).toBe(false);
    expect(migrated.calibration).toEqual({ kCal: 1.08 });
    expect('leftLimit' in migrated.calibration).toBe(false);
    expect('rightLimit' in migrated.calibration).toBe(false);
    expect('centerPos' in migrated.calibration).toBe(false);

    const persistedRaw = JSON.parse(mockStorage.getItem('ctrlpp:hub:hub-legacy-red') ?? '{}') as Record<
      string,
      unknown
    >;
    expect(persistedRaw.ledColor).toBe('red');
    expect('steeringClampRatio' in persistedRaw).toBe(false);
    expect('defaultBrakeIntensity' in persistedRaw).toBe(false);
    expect(persistedRaw.calibration).toEqual({ kCal: 1.08 });

    const malformedSteer = await getOrCreateHubProfile('hub-legacy-malformed-steer', 'Technic Hub');
    expect(malformedSteer.calibration).toEqual({ kCal: 1.04 });
    expect('leftLimit' in malformedSteer.calibration).toBe(false);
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
