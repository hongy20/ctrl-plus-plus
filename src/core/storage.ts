import { getVehicleProfile } from './catalog.ts';
import {
  HUB_LED_COLORS,
  type HubCalibration,
  type HubCalibrationPatch,
  type HubLedColor,
  type HubParametersPatch,
  type HubProfile,
} from './contracts.ts';

const PROFILE_KEY_PREFIX = 'ctrlpp:hub:';
const EPOCH_KEY_PREFIX = 'ctrlpp:epoch:';
const EPOCH_CHANNEL_NAME = 'ctrlpp:hub-epochs';

const memoryProfiles = new Map<string, string>();
const memoryEpochs = new Map<string, string>();
const inProcessLocks = new Map<string, Promise<void>>();
const epochListeners = new Set<(hubId: string, epoch: string) => void>();

let broadcastChannel: BroadcastChannel | null = null;
let storageEventListenerAttached = false;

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

function isHubLedColor(value: unknown): value is HubLedColor {
  return typeof value === 'string' && (HUB_LED_COLORS as readonly string[]).includes(value);
}

function normalizeStoredLedColor(value: unknown): HubLedColor | null {
  if (isHubLedColor(value)) {
    return value;
  }
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= HUB_LED_COLORS.length
  ) {
    return HUB_LED_COLORS[value - 1] ?? null;
  }
  return null;
}

function validateCalibration(cal: HubCalibration): void {
  if (!isFinitePositive(cal.kCal)) {
    throw new Error('Invalid calibration: kCal must be a finite number greater than 0.');
  }

  const { leftLimit, rightLimit, centerPos } = cal;
  const allNull = leftLimit === null && rightLimit === null && centerPos === null;
  if (allNull) {
    return;
  }

  const allFinite =
    typeof leftLimit === 'number' &&
    Number.isFinite(leftLimit) &&
    typeof rightLimit === 'number' &&
    Number.isFinite(rightLimit) &&
    typeof centerPos === 'number' &&
    Number.isFinite(centerPos);

  if (!allFinite || leftLimit >= rightLimit || centerPos < leftLimit || centerPos > rightLimit) {
    throw new Error(
      'Invalid steering calibration: limits and center must be all null or finite with leftLimit < rightLimit and leftLimit <= centerPos <= rightLimit.',
    );
  }
}

function isValidHubProfile(value: unknown): value is HubProfile {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<HubProfile>;
  if (
    typeof candidate.hubId !== 'string' ||
    candidate.hubId.trim().length === 0 ||
    typeof candidate.name !== 'string' ||
    candidate.name.trim().length === 0 ||
    typeof candidate.legoSetId !== 'string' ||
    candidate.legoSetId.trim().length === 0 ||
    !isHubLedColor(candidate.ledColor) ||
    !isFinitePositive(candidate.tireDiameterMm) ||
    typeof candidate.steeringClampRatio !== 'number' ||
    !Number.isFinite(candidate.steeringClampRatio) ||
    candidate.steeringClampRatio <= 0 ||
    candidate.steeringClampRatio > 1 ||
    typeof candidate.defaultBrakeIntensity !== 'number' ||
    !Number.isFinite(candidate.defaultBrakeIntensity) ||
    candidate.defaultBrakeIntensity < 0 ||
    candidate.defaultBrakeIntensity > 1 ||
    typeof candidate.lastConnectedAt !== 'number' ||
    !Number.isFinite(candidate.lastConnectedAt) ||
    !candidate.calibration ||
    typeof candidate.calibration !== 'object'
  ) {
    return false;
  }

  try {
    validateCalibration(candidate.calibration);
    return true;
  } catch {
    return false;
  }
}

function cloneProfile(profile: HubProfile): HubProfile {
  return {
    ...profile,
    calibration: { ...profile.calibration },
  };
}

function readStoredProfile(hubId: string): HubProfile | null {
  const raw = readRaw(`${PROFILE_KEY_PREFIX}${hubId}`, memoryProfiles);
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    const normalizedLedColor = normalizeStoredLedColor(candidate.ledColor);
    if (!normalizedLedColor) {
      return null;
    }
    const normalized = { ...candidate, ledColor: normalizedLedColor };
    return isValidHubProfile(normalized) ? cloneProfile(normalized) : null;
  } catch {
    return null;
  }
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

function notifyEpochListeners(hubId: string, epoch: string): void {
  for (const listener of epochListeners) {
    listener(hubId, epoch);
  }
}

function handleBroadcastMessage(event: MessageEvent): void {
  const payload = event.data as { hubId?: unknown; epoch?: unknown } | null;
  if (payload && typeof payload.hubId === 'string' && typeof payload.epoch === 'string') {
    notifyEpochListeners(payload.hubId, payload.epoch);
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
    notifyEpochListeners(hubId, event.newValue);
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
  const created = generateUuid();
  writeRaw(key, created, memoryEpochs);
  return created;
}

function rotateHubCalibrationEpoch(hubId: string): string {
  const normalizedId = hubId.trim();
  const nextEpoch = generateUuid();
  writeRaw(`${EPOCH_KEY_PREFIX}${normalizedId}`, nextEpoch, memoryEpochs);

  if (broadcastChannel) {
    try {
      broadcastChannel.postMessage({ hubId: normalizedId, epoch: nextEpoch });
    } catch {
      // Best-effort cross-tab broadcast.
    }
  } else if (typeof globalThis.BroadcastChannel === 'function') {
    try {
      const tempChannel = new globalThis.BroadcastChannel(EPOCH_CHANNEL_NAME);
      tempChannel.postMessage({ hubId: normalizedId, epoch: nextEpoch });
      tempChannel.close();
    } catch {
      // Best-effort cross-tab broadcast.
    }
  }

  notifyEpochListeners(normalizedId, nextEpoch);
  return nextEpoch;
}

/** Subscribe to per-hub calibration epoch rotations (local and cross-tab). */
export function onHubCalibrationEpochChange(
  listener: (hubId: string, epoch: string) => void,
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
    getHubCalibrationEpoch(normalizedId);
    const existing = readStoredProfile(normalizedId);
    if (existing) {
      const updated: HubProfile = {
        ...existing,
        lastConnectedAt: Date.now(),
      };
      writeStoredProfile(updated);
      return cloneProfile(updated);
    }

    const vehicle = getVehicleProfile(legoSetId);
    const seeded: HubProfile = {
      hubId: normalizedId,
      name: hubName.trim() || vehicle.displayName,
      legoSetId: vehicle.legoSetId,
      ledColor: randomHubLedColor(),
      tireDiameterMm: vehicle.stockTireDiameterMm,
      steeringClampRatio: vehicle.defaultSteeringClampRatio,
      defaultBrakeIntensity: vehicle.defaultBrakeIntensity,
      calibration: {
        leftLimit: null,
        rightLimit: null,
        centerPos: null,
        kCal: 1.0,
      },
      lastConnectedAt: Date.now(),
    };
    writeStoredProfile(seeded);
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
    ...existing.calibration,
    ...patch,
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

/** Merge and persist empirical calibration fields under per-hub locking. */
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

function validateParametersPatch(patch: HubParametersPatch): void {
  if (patch.name !== undefined && (typeof patch.name !== 'string' || patch.name.trim().length === 0)) {
    throw new Error('Invalid hub name: must be a non-empty string.');
  }
  if (patch.ledColor !== undefined && !isHubLedColor(patch.ledColor)) {
    throw new Error(`Invalid ledColor: must be one of ${HUB_LED_COLORS.join(', ')}.`);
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
  if (
    patch.steeringClampRatio !== undefined &&
    (typeof patch.steeringClampRatio !== 'number' ||
      !Number.isFinite(patch.steeringClampRatio) ||
      patch.steeringClampRatio <= 0 ||
      patch.steeringClampRatio > 1)
  ) {
    throw new Error('Invalid steeringClampRatio: must be within (0, 1].');
  }
  if (
    patch.defaultBrakeIntensity !== undefined &&
    (typeof patch.defaultBrakeIntensity !== 'number' ||
      !Number.isFinite(patch.defaultBrakeIntensity) ||
      patch.defaultBrakeIntensity < 0 ||
      patch.defaultBrakeIntensity > 1)
  ) {
    throw new Error('Invalid defaultBrakeIntensity: must be within [0, 1].');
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
    const nextSteeringClampRatio =
      patch.steeringClampRatio ??
      (vehicle ? vehicle.defaultSteeringClampRatio : existing.steeringClampRatio);
    const nextBrakeIntensity =
      patch.defaultBrakeIntensity ??
      (vehicle ? vehicle.defaultBrakeIntensity : existing.defaultBrakeIntensity);

    const diameterChanged = !presetChanged && nextTireDiameterMm !== existing.tireDiameterMm;
    const nextCalibration: HubCalibration = presetChanged
      ? { leftLimit: null, rightLimit: null, centerPos: null, kCal: 1.0 }
      : diameterChanged
        ? { ...existing.calibration, kCal: 1.0 }
        : { ...existing.calibration };

    const updated: HubProfile = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      ledColor: patch.ledColor ?? existing.ledColor,
      legoSetId: nextLegoSetId,
      tireDiameterMm: nextTireDiameterMm,
      steeringClampRatio: nextSteeringClampRatio,
      defaultBrakeIntensity: nextBrakeIntensity,
      calibration: nextCalibration,
    };

    writeStoredProfile(updated);
    if (presetChanged || diameterChanged) {
      rotateHubCalibrationEpoch(normalizedId);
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
      steeringClampRatio: vehicle.defaultSteeringClampRatio,
      defaultBrakeIntensity: vehicle.defaultBrakeIntensity,
      calibration: {
        leftLimit: null,
        rightLimit: null,
        centerPos: null,
        kCal: 1.0,
      },
    };
    writeStoredProfile(updated);
    rotateHubCalibrationEpoch(normalizedId);
    return cloneProfile(updated);
  });
}

/** Delete a remembered hub profile and advance its calibration epoch. */
export async function forgetHub(hubId: string): Promise<void> {
  const normalizedId = hubId.trim();
  return withHubLock(normalizedId, () => {
    removeRaw(`${PROFILE_KEY_PREFIX}${normalizedId}`, memoryProfiles);
    rotateHubCalibrationEpoch(normalizedId);
  });
}
