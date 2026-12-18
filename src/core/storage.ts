import { getVehicleProfile } from './catalog.ts';
import {
  BATTERY_TYPES,
  type BatteryType,
  HUB_LED_COLORS,
  type HubCalibration,
  type HubCalibrationPatch,
  type HubLedColor,
  type HubParametersPatch,
  type HubProfile,
} from './contracts.ts';

export type CalibrationEpochScope = 'full' | 'distance';

const PROFILE_KEY_PREFIX = 'ctrlpp:hub:';
const EPOCH_KEY_PREFIX = 'ctrlpp:epoch:';
const EPOCH_CHANNEL_NAME = 'ctrlpp:hub-epochs';

const memoryProfiles = new Map<string, string>();
const memoryEpochs = new Map<string, string>();
const inProcessLocks = new Map<string, Promise<void>>();
const epochListeners = new Set<
  (hubId: string, epoch: string, scope: CalibrationEpochScope) => void
>();

let broadcastChannel: BroadcastChannel | null = null;
let storageEventListenerAttached = false;

function parseEpochScope(epoch: string): CalibrationEpochScope {
  return epoch.startsWith('distance:') ? 'distance' : 'full';
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage !== null) {
      return globalThis.localStorage;
    }
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      return window.localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

function readRaw(key: string, memoryMap: Map<string, string>): string | null {
  if (memoryMap.has(key)) {
    return memoryMap.get(key) ?? null;
  }
  const storage = getLocalStorage();
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return memoryMap.get(key) ?? null;
  }
}

function writeRaw(key: string, value: string, memoryMap: Map<string, string>): void {
  const storage = getLocalStorage();
  if (storage) {
    try {
      storage.setItem(key, value);
      memoryMap.delete(key);
      return;
    } catch {
      // Fall back to tab-local memory when localStorage throws (e.g. quota or disabled).
    }
  }
  memoryMap.set(key, value);
}

function removeRaw(key: string, memoryMap: Map<string, string>): void {
  const storage = getLocalStorage();
  if (storage) {
    try {
      storage.removeItem(key);
      memoryMap.delete(key);
      return;
    } catch {
      // Fall back to tab-local memory when localStorage throws.
    }
  }
  memoryMap.delete(key);
}

function listRawKeys(prefix: string, memoryMap: Map<string, string>): string[] {
  const keys = new Set<string>();
  const storage = getLocalStorage();
  if (storage) {
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(prefix)) {
          keys.add(key);
        }
      }
    } catch {
      // Ignore storage enumeration failure and rely on memory fallback keys.
    }
  }
  for (const key of memoryMap.keys()) {
    if (key.startsWith(prefix)) {
      keys.add(key);
    }
  }
  return Array.from(keys);
}

function isFinitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

const HUB_PROFILE_KEYS: Record<keyof HubProfile, true> = {
  hubId: true,
  name: true,
  legoSetId: true,
  ledColor: true,
  batteryType: true,
  tireDiameterMm: true,
  calibration: true,
  lastConnectedAt: true,
};

const HUB_CALIBRATION_KEYS: Record<keyof HubCalibration, true> = {
  kCal: true,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(obj: Record<string, unknown>, allowed: Record<string, true>): boolean {
  const keys = Object.keys(obj);
  const expectedKeys = Object.keys(allowed);
  return (
    keys.length === expectedKeys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(allowed, key))
  );
}

function isHubLedColor(value: unknown): value is HubLedColor {
  return typeof value === 'string' && (HUB_LED_COLORS as readonly string[]).includes(value);
}

function isBatteryType(value: unknown): value is BatteryType {
  return typeof value === 'string' && (BATTERY_TYPES as readonly string[]).includes(value);
}

function validateCalibration(cal: HubCalibration): void {
  if (!isFinitePositive(cal.kCal)) {
    throw new Error('Invalid calibration: kCal must be a finite number greater than 0.');
  }
}

function isValidHubProfile(value: unknown, expectedHubId: string): value is HubProfile {
  if (!isPlainObject(value) || !hasExactKeys(value, HUB_PROFILE_KEYS)) {
    return false;
  }
  if (
    typeof value.hubId !== 'string' ||
    value.hubId !== expectedHubId ||
    value.hubId.length === 0 ||
    value.hubId.trim() !== value.hubId ||
    typeof value.name !== 'string' ||
    value.name.trim().length === 0 ||
    typeof value.legoSetId !== 'string' ||
    value.legoSetId.trim().length === 0 ||
    !isHubLedColor(value.ledColor) ||
    !isBatteryType(value.batteryType) ||
    !isFinitePositive(value.tireDiameterMm) ||
    typeof value.lastConnectedAt !== 'number' ||
    !Number.isFinite(value.lastConnectedAt) ||
    !isPlainObject(value.calibration) ||
    !hasExactKeys(value.calibration, HUB_CALIBRATION_KEYS) ||
    !isFinitePositive(value.calibration.kCal)
  ) {
    return false;
  }

  return true;
}

function cloneProfile(profile: HubProfile): HubProfile {
  return {
    hubId: profile.hubId,
    name: profile.name,
    legoSetId: profile.legoSetId,
    ledColor: profile.ledColor,
    batteryType: profile.batteryType,
    tireDiameterMm: profile.tireDiameterMm,
    calibration: { kCal: profile.calibration.kCal },
    lastConnectedAt: profile.lastConnectedAt,
  };
}

function readStoredProfile(hubId: string): HubProfile | null {
  const key = `${PROFILE_KEY_PREFIX}${hubId}`;
  const raw = readRaw(key, memoryProfiles);
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isValidHubProfile(parsed, hubId)) {
      return cloneProfile(parsed);
    }
  } catch {
    // Fall through to purge unparseable entry.
  }
  removeRaw(key, memoryProfiles);
  return null;
}

function writeStoredProfile(profile: HubProfile): void {
  writeRaw(`${PROFILE_KEY_PREFIX}${profile.hubId}`, JSON.stringify(profile), memoryProfiles);
}

function randomHubLedColor(): HubLedColor {
  const index = Math.floor(Math.random() * HUB_LED_COLORS.length);
  return HUB_LED_COLORS[index] ?? HUB_LED_COLORS[0];
}

function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function notifyEpochListeners(hubId: string, epoch: string, scope: CalibrationEpochScope): void {
  for (const listener of epochListeners) {
    listener(hubId, epoch, scope);
  }
}

function handleBroadcastMessage(event: MessageEvent): void {
  const payload = event.data as { hubId?: unknown; epoch?: unknown; scope?: unknown } | null;
  if (payload && typeof payload.hubId === 'string' && typeof payload.epoch === 'string') {
    const scope: CalibrationEpochScope =
      payload.scope === 'full' || payload.scope === 'distance'
        ? payload.scope
        : parseEpochScope(payload.epoch);
    notifyEpochListeners(payload.hubId, payload.epoch, scope);
  }
}

function handleStorageEvent(event: StorageEvent): void {
  if (
    event.key &&
    event.key.startsWith(EPOCH_KEY_PREFIX) &&
    typeof event.newValue === 'string' &&
    event.newValue.length > 0
  ) {
    const hubId = event.key.slice(EPOCH_KEY_PREFIX.length);
    notifyEpochListeners(hubId, event.newValue, parseEpochScope(event.newValue));
  }
}

function ensureCrossTabListeners(): void {
  if (!broadcastChannel && typeof globalThis.BroadcastChannel === 'function') {
    try {
      broadcastChannel = new globalThis.BroadcastChannel(EPOCH_CHANNEL_NAME);
      broadcastChannel.addEventListener('message', handleBroadcastMessage);
    } catch {
      broadcastChannel = null;
    }
  }
  if (!storageEventListenerAttached && typeof globalThis.addEventListener === 'function') {
    try {
      globalThis.addEventListener('storage', handleStorageEvent);
      storageEventListenerAttached = true;
    } catch {
      storageEventListenerAttached = false;
    }
  }
}

function cleanupCrossTabListeners(): void {
  if (epochListeners.size > 0) {
    return;
  }
  if (broadcastChannel) {
    try {
      broadcastChannel.removeEventListener('message', handleBroadcastMessage);
      broadcastChannel.close();
    } catch {
      // Ignore close errors.
    }
    broadcastChannel = null;
  }
  if (storageEventListenerAttached && typeof globalThis.removeEventListener === 'function') {
    try {
      globalThis.removeEventListener('storage', handleStorageEvent);
    } catch {
      // Ignore cleanup errors.
    }
    storageEventListenerAttached = false;
  }
}

/** Serialize async operations per hubId across tabs (Web Locks) or within the current context. */
export async function withHubLock<T>(hubId: string, fn: () => Promise<T> | T): Promise<T> {
  const normalizedId = hubId.trim();
  const lockName = `${PROFILE_KEY_PREFIX}${normalizedId}`;
  const locks = typeof globalThis.navigator !== 'undefined' ? globalThis.navigator.locks : undefined;

  if (locks && typeof locks.request === 'function') {
    return locks.request(lockName, async () => await fn());
  }

  const previous = inProcessLocks.get(normalizedId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current);
  inProcessLocks.set(normalizedId, tail);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (inProcessLocks.get(normalizedId) === tail) {
      inProcessLocks.delete(normalizedId);
    }
  }
}

/** Read or initialize the per-hub calibration epoch token. */
export function getHubCalibrationEpoch(hubId: string): string {
  const key = `${EPOCH_KEY_PREFIX}${hubId.trim()}`;
  const existing = readRaw(key, memoryEpochs);
  if (existing && existing.length > 0) {
    return existing;
  }
  const created = `full:${generateUuid()}`;
  writeRaw(key, created, memoryEpochs);
  return created;
}

function rotateHubCalibrationEpoch(hubId: string, scope: CalibrationEpochScope = 'full'): string {
  const normalizedId = hubId.trim();
  const nextEpoch = `${scope}:${generateUuid()}`;
  writeRaw(`${EPOCH_KEY_PREFIX}${normalizedId}`, nextEpoch, memoryEpochs);

  if (broadcastChannel) {
    try {
      broadcastChannel.postMessage({ hubId: normalizedId, epoch: nextEpoch, scope });
    } catch {
      // Best-effort cross-tab broadcast.
    }
  } else if (typeof globalThis.BroadcastChannel === 'function') {
    try {
      const tempChannel = new globalThis.BroadcastChannel(EPOCH_CHANNEL_NAME);
      tempChannel.postMessage({ hubId: normalizedId, epoch: nextEpoch, scope });
      tempChannel.close();
    } catch {
      // Best-effort cross-tab broadcast.
    }
  }

  notifyEpochListeners(normalizedId, nextEpoch, scope);
  return nextEpoch;
}

/** Subscribe to per-hub calibration epoch rotations (local and cross-tab). */
export function onHubCalibrationEpochChange(
  listener: (hubId: string, epoch: string, scope: CalibrationEpochScope) => void,
): () => void {
  epochListeners.add(listener);
  ensureCrossTabListeners();
  return () => {
    epochListeners.delete(listener);
    cleanupCrossTabListeners();
  };
}

/** Load an existing HubProfile (updating lastConnectedAt) or seed a new one from the vehicle catalog. */
export async function getOrCreateHubProfile(
  hubId: string,
  hubName: string,
  legoSetId?: string,
): Promise<HubProfile> {
  const normalizedId = hubId.trim();
  if (!normalizedId) {
    throw new Error('hubId must be a non-empty string.');
  }

  return withHubLock(normalizedId, () => {
    const profileKey = `${PROFILE_KEY_PREFIX}${normalizedId}`;
    const hadStoredEntry = readRaw(profileKey, memoryProfiles) !== null;
    const existing = readStoredProfile(normalizedId);
    if (existing) {
      getHubCalibrationEpoch(normalizedId);
      const updated: HubProfile = {
        ...existing,
        lastConnectedAt: Date.now(),
      };
      writeStoredProfile(updated);
      return cloneProfile(updated);
    }

    const hadExistingEpoch = readRaw(`${EPOCH_KEY_PREFIX}${normalizedId}`, memoryEpochs) !== null;
    const vehicle = getVehicleProfile(legoSetId);
    const seeded: HubProfile = {
      hubId: normalizedId,
      name: hubName.trim() || vehicle.displayName,
      legoSetId: vehicle.legoSetId,
      ledColor: randomHubLedColor(),
      batteryType: 'alkaline',
      tireDiameterMm: vehicle.stockTireDiameterMm,
      calibration: {
        kCal: 1.0,
      },
      lastConnectedAt: Date.now(),
    };
    writeStoredProfile(seeded);
    if (hadStoredEntry && hadExistingEpoch) {
      rotateHubCalibrationEpoch(normalizedId, 'full');
    } else {
      getHubCalibrationEpoch(normalizedId);
    }
    return cloneProfile(seeded);
  });
}

function applyCalibrationCommit(
  hubId: string,
  expectedEpoch: string | undefined,
  patch: HubCalibrationPatch,
  onCommitted?: (profile: HubProfile) => void,
  beforeCommit?: () => void,
): HubProfile {
  const normalizedId = hubId.trim();
  const existing = readStoredProfile(normalizedId);
  if (!existing) {
    throw new Error(`Hub profile not found: ${normalizedId}`);
  }

  if (expectedEpoch !== undefined && getHubCalibrationEpoch(normalizedId) !== expectedEpoch) {
    throw new Error(`Stale calibration epoch for hub ${normalizedId}; calibration was reset or modified.`);
  }

  beforeCommit?.();

  const nextCalibration: HubCalibration = {
    kCal: patch.kCal !== undefined ? patch.kCal : existing.calibration.kCal,
  };
  validateCalibration(nextCalibration);

  const updated: HubProfile = {
    ...existing,
    calibration: nextCalibration,
  };
  writeStoredProfile(updated);
  const cloned = cloneProfile(updated);
  onCommitted?.(cloneProfile(updated));
  return cloned;
}

/** Merge and persist empirical speed calibration fields under per-hub locking. */
export async function saveHubCalibration(
  hubId: string,
  patch: HubCalibrationPatch,
  expectedEpoch?: string,
): Promise<HubProfile> {
  const normalizedId = hubId.trim();
  return withHubLock(normalizedId, () => applyCalibrationCommit(normalizedId, expectedEpoch, patch));
}

/** Atomically verify calibration epoch, beforeCommit guard, save calibration, and invoke onCommitted inside one lock. */
export async function commitHubCalibration(
  hubId: string,
  expectedEpoch: string,
  patch: HubCalibrationPatch,
  onCommitted?: (profile: HubProfile) => void,
  beforeCommit?: () => void,
): Promise<HubProfile> {
  const normalizedId = hubId.trim();
  return withHubLock(normalizedId, () =>
    applyCalibrationCommit(normalizedId, expectedEpoch, patch, onCommitted, beforeCommit),
  );
}

/** Atomically verify profile presence and calibration epoch under per-hub lock without writing to storage. */
export async function verifyHubCalibrationCommit(
  hubId: string,
  expectedEpoch: string,
  onVerified: () => void,
): Promise<void> {
  const normalizedId = hubId.trim();
  return withHubLock(normalizedId, () => {
    const existing = readStoredProfile(normalizedId);
    if (!existing) {
      throw new Error(`Hub profile not found: ${normalizedId}`);
    }
    if (getHubCalibrationEpoch(normalizedId) !== expectedEpoch) {
      throw new Error(
        `Stale calibration epoch for hub ${normalizedId}; calibration was reset or modified.`,
      );
    }
    onVerified();
  });
}

function validateParametersPatch(patch: HubParametersPatch): void {
  if (patch.name !== undefined && (typeof patch.name !== 'string' || patch.name.trim().length === 0)) {
    throw new Error('Invalid hub name: must be a non-empty string.');
  }
  if (patch.ledColor !== undefined && !isHubLedColor(patch.ledColor)) {
    throw new Error(`Invalid ledColor: must be one of ${HUB_LED_COLORS.join(', ')}.`);
  }
  if (patch.batteryType !== undefined && !isBatteryType(patch.batteryType)) {
    throw new Error(`Invalid batteryType: must be one of ${BATTERY_TYPES.join(', ')}.`);
  }
  if (
    patch.legoSetId !== undefined &&
    (typeof patch.legoSetId !== 'string' || patch.legoSetId.trim().length === 0)
  ) {
    throw new Error('Invalid legoSetId: must be a non-empty string.');
  }
  if (patch.tireDiameterMm !== undefined && !isFinitePositive(patch.tireDiameterMm)) {
    throw new Error('Invalid tireDiameterMm: must be a finite number greater than 0.');
  }
}

/** Validate and persist user overrides; resets defaults/calibration on preset or tire diameter change. */
export async function updateHubParameters(
  hubId: string,
  patch: HubParametersPatch,
): Promise<HubProfile> {
  const normalizedId = hubId.trim();
  return withHubLock(normalizedId, () => {
    validateParametersPatch(patch);
    const existing = readStoredProfile(normalizedId);
    if (!existing) {
      throw new Error(`Hub profile not found: ${normalizedId}`);
    }

    const nextLegoSetId = patch.legoSetId !== undefined ? patch.legoSetId.trim() : existing.legoSetId;
    const presetChanged = nextLegoSetId !== existing.legoSetId;
    const vehicle = presetChanged ? getVehicleProfile(nextLegoSetId) : null;

    const nextTireDiameterMm =
      patch.tireDiameterMm ?? (vehicle ? vehicle.stockTireDiameterMm : existing.tireDiameterMm);

    const diameterChanged = !presetChanged && nextTireDiameterMm !== existing.tireDiameterMm;
    const nextCalibration: HubCalibration =
      presetChanged || diameterChanged
        ? { kCal: 1.0 }
        : { kCal: existing.calibration.kCal };

    const updated: HubProfile = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      ledColor: patch.ledColor ?? existing.ledColor,
      batteryType: patch.batteryType ?? existing.batteryType,
      legoSetId: nextLegoSetId,
      tireDiameterMm: nextTireDiameterMm,
      calibration: nextCalibration,
    };

    writeStoredProfile(updated);
    if (presetChanged) {
      rotateHubCalibrationEpoch(normalizedId, 'full');
    } else if (diameterChanged) {
      rotateHubCalibrationEpoch(normalizedId, 'distance');
    }
    return cloneProfile(updated);
  });
}

/** List all valid remembered hubs sorted by most recently connected first. */
export function listRememberedHubs(): HubProfile[] {
  const keys = listRawKeys(PROFILE_KEY_PREFIX, memoryProfiles);
  const profiles: HubProfile[] = [];
  for (const key of keys) {
    const hubId = key.slice(PROFILE_KEY_PREFIX.length);
    const profile = readStoredProfile(hubId);
    if (profile) {
      profiles.push(profile);
    }
  }
  profiles.sort((a, b) => b.lastConnectedAt - a.lastConnectedAt);
  return profiles;
}

/** Reset tuning defaults and calibration for a hub while keeping its nickname, LED color, and set ID. */
export async function resetHubCalibration(hubId: string): Promise<HubProfile> {
  const normalizedId = hubId.trim();
  return withHubLock(normalizedId, () => {
    const existing = readStoredProfile(normalizedId);
    if (!existing) {
      throw new Error(`Hub profile not found: ${normalizedId}`);
    }

    const vehicle = getVehicleProfile(existing.legoSetId);
    const updated: HubProfile = {
      ...existing,
      tireDiameterMm: vehicle.stockTireDiameterMm,
      calibration: {
        kCal: 1.0,
      },
    };
    writeStoredProfile(updated);
    rotateHubCalibrationEpoch(normalizedId, 'full');
    return cloneProfile(updated);
  });
}

/** Delete a remembered hub profile and advance its calibration epoch. */
export async function forgetHub(hubId: string): Promise<void> {
  const normalizedId = hubId.trim();
  return withHubLock(normalizedId, () => {
    removeRaw(`${PROFILE_KEY_PREFIX}${normalizedId}`, memoryProfiles);
    rotateHubCalibrationEpoch(normalizedId, 'full');
  });
}
