import {
  GATT_WRITE_TIMEOUT_MS,
  LWP_CHARACTERISTIC_UUID,
  LWP_SERVICE_UUID,
} from '../core/constants.ts';
import type { HubAdapter, HubSendOptions } from '../core/contracts.ts';
import { assertSessionOnlyPacket, isMotorOutputPacket } from './codec.ts';

interface BluetoothRemoteGATTCharacteristicLike extends EventTarget {
  uuid: string;
  value?: DataView;
  startNotifications(): Promise<unknown>;
  writeValueWithResponse?(value: Uint8Array | BufferSource): Promise<void>;
  writeValue?(value: Uint8Array | BufferSource): Promise<void>;
  removeEventListener(type: string, callback: EventListenerOrEventListenerObject | null): void;
}

interface BluetoothRemoteGATTServerLike {
  connected: boolean;
  connect(): Promise<BluetoothRemoteGATTServerLike>;
  disconnect(): void;
  getPrimaryService(service: string | number): Promise<{
    getCharacteristic(characteristic: string | number): Promise<BluetoothRemoteGATTCharacteristicLike>;
  }>;
}

interface BluetoothDeviceLike extends EventTarget {
  id: string;
  name?: string;
  gatt?: BluetoothRemoteGATTServerLike;
  removeEventListener(type: string, callback: EventListenerOrEventListenerObject | null): void;
}

interface NavigatorWithBluetooth {
  bluetooth?: {
    requestDevice(options: {
      filters?: Array<{ services?: Array<string | number>; name?: string; namePrefix?: string }>;
      optionalServices?: Array<string | number>;
      acceptAllDevices?: boolean;
    }): Promise<BluetoothDeviceLike>;
  };
}

interface PendingWrite {
  packet: Uint8Array;
  priority: 'ordinary' | 'emergency';
  timeoutMs: number;
  deadlineAt: number | null;
  resolve: () => void;
  reject: (error: Error) => void;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** Web Bluetooth GATT transport adapter with serialized writes, emergency priority, and timeout recovery. */
export class WebBleHubAdapter implements HubAdapter {
  private device: BluetoothDeviceLike | null = null;
  private characteristic: BluetoothRemoteGATTCharacteristicLike | null = null;
  private connected = false;
  private connecting = false;
  private connectGeneration = 0;
  private sessionEpoch = 0;
  private hubId: string | null = null;
  private hubName: string | null = null;

  private readonly messageListeners = new Set<(data: Uint8Array) => void>();
  private readonly disconnectListeners = new Set<() => void>();
  private readonly emergencyQueue: PendingWrite[] = [];
  private ordinaryQueue: PendingWrite[] = [];
  private activeWrite: PendingWrite | null = null;
  private draining = false;

  async connect(): Promise<void> {
    if (this.connected || this.connecting) {
      throw new Error('Already connected or connecting to a BLE hub.');
    }

    const nav =
      typeof navigator !== 'undefined' ? (navigator as unknown as NavigatorWithBluetooth) : null;
    if (!nav?.bluetooth) {
      throw new Error('Web Bluetooth is not supported in this browser environment.');
    }

    this.connecting = true;
    const generation = ++this.connectGeneration;

    let localDevice: BluetoothDeviceLike | null = null;
    let localGatt: BluetoothRemoteGATTServerLike | null = null;
    let localChar: BluetoothRemoteGATTCharacteristicLike | null = null;

    try {
      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: [LWP_SERVICE_UUID] }],
      });
      if (this.connectGeneration !== generation) {
        throw new Error('Connection aborted.');
      }

      localDevice = device;
      this.device = device;
      this.hubId = device.id;
      this.hubName = device.name ?? null;
      device.addEventListener('gattserverdisconnected', this.handleGattDisconnect);

      const gatt = await device.gatt?.connect();
      if (this.connectGeneration !== generation) {
        throw new Error('Connection aborted.');
      }
      if (!gatt) {
        throw new Error('Failed to connect to BLE GATT server.');
      }
      localGatt = gatt;

      const service = await gatt.getPrimaryService(LWP_SERVICE_UUID);
      if (this.connectGeneration !== generation) {
        throw new Error('Connection aborted.');
      }

      const characteristic = await service.getCharacteristic(LWP_CHARACTERISTIC_UUID);
      if (this.connectGeneration !== generation) {
        throw new Error('Connection aborted.');
      }

      localChar = characteristic;
      this.characteristic = characteristic;
      characteristic.addEventListener(
        'characteristicvaluechanged',
        this.handleCharacteristicValueChanged,
      );

      await characteristic.startNotifications();
      if (this.connectGeneration !== generation) {
        throw new Error('Connection aborted.');
      }

      this.connected = true;
      this.sessionEpoch += 1;
    } catch (error) {
      if (localChar) {
        localChar.removeEventListener(
          'characteristicvaluechanged',
          this.handleCharacteristicValueChanged,
        );
      }
      if (localDevice) {
        localDevice.removeEventListener('gattserverdisconnected', this.handleGattDisconnect);
      }
      if (localGatt) {
        try {
          localGatt.disconnect();
        } catch {
          // Ignore rollback disconnect failure.
        }
      }
      this.clearConnectionState();
      throw error;
    } finally {
      this.connecting = false;
    }
  }

  async disconnect(): Promise<void> {
    this.connectGeneration += 1;
    this.connecting = false;
    this.sessionEpoch += 1;

    this.rejectAllPending(new Error('Disconnected from BLE hub.'));
    this.cleanupGattHandles(true);
    this.clearConnectionState();
  }

  isConnected(): boolean {
    return this.connected;
  }

  getHubId(): string | null {
    return this.hubId;
  }

  getHubName(): string | null {
    return this.hubName;
  }

  send(packet: Uint8Array, options?: HubSendOptions): Promise<void> {
    if (!this.connected || !this.characteristic) {
      return Promise.reject(new Error('Cannot send packet: BLE hub is not connected.'));
    }

    try {
      assertSessionOnlyPacket(packet);
    } catch (error) {
      return Promise.reject(toError(error));
    }

    const priority = options?.priority ?? 'ordinary';
    const timeoutMs =
      priority === 'emergency'
        ? options?.timeoutMs !== undefined && options.timeoutMs > 0
          ? options.timeoutMs
          : GATT_WRITE_TIMEOUT_MS
        : (options?.timeoutMs ?? GATT_WRITE_TIMEOUT_MS);
    const deadlineAt =
      priority === 'ordinary' &&
      options?.timeoutMs !== undefined &&
      options.timeoutMs < GATT_WRITE_TIMEOUT_MS
        ? Date.now() + options.timeoutMs
        : null;

    if (priority === 'emergency') {
      const remaining: PendingWrite[] = [];
      for (const queued of this.ordinaryQueue) {
        if (isMotorOutputPacket(queued.packet)) {
          queued.reject(new Error('Superseded by emergency stop command.'));
        } else {
          remaining.push(queued);
        }
      }
      this.ordinaryQueue = remaining;
    }

    return new Promise<void>((resolve, reject) => {
      const item: PendingWrite = { packet, priority, timeoutMs, deadlineAt, resolve, reject };
      if (priority === 'emergency') {
        this.emergencyQueue.push(item);
      } else {
        this.ordinaryQueue.push(item);
      }
      void this.drainQueues();
    });
  }

  onMessage(handler: (data: Uint8Array) => void): () => void {
    this.messageListeners.add(handler);
    return () => {
      this.messageListeners.delete(handler);
    };
  }

  onDisconnect(handler: () => void): () => void {
    this.disconnectListeners.add(handler);
    return () => {
      this.disconnectListeners.delete(handler);
    };
  }

  private async drainQueues(): Promise<void> {
    if (this.draining) {
      return;
    }
    this.draining = true;

    try {
      while (
        this.connected &&
        this.characteristic &&
        (this.emergencyQueue.length > 0 || this.ordinaryQueue.length > 0)
      ) {
        const item = this.emergencyQueue.shift() ?? this.ordinaryQueue.shift()!;
        const char = this.characteristic;
        const writeEpoch = this.sessionEpoch;
        this.activeWrite = item;

        const effectiveTimeoutMs =
          item.deadlineAt !== null ? item.deadlineAt - Date.now() : item.timeoutMs;
        if (effectiveTimeoutMs <= 0) {
          this.invalidateSession(new Error('BLE write deadline exceeded (0 ms remaining).'), true);
          break;
        }

        try {
          await this.executeWriteWithTimeout(char, item.packet, effectiveTimeoutMs);
          if (this.sessionEpoch !== writeEpoch) {
            break;
          }
          this.activeWrite = null;
          item.resolve();
        } catch (error) {
          if (this.sessionEpoch !== writeEpoch) {
            break;
          }
          const err = toError(error);
          if (err instanceof WriteTimeoutError || item.priority === 'emergency') {
            this.invalidateSession(err, true);
            break;
          }
          this.activeWrite = null;
          item.reject(err);
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private executeWriteWithTimeout(
    char: BluetoothRemoteGATTCharacteristicLike,
    packet: Uint8Array,
    timeoutMs: number,
  ): Promise<void> {
    const writePromise =
      typeof char.writeValueWithResponse === 'function'
        ? char.writeValueWithResponse(packet)
        : typeof char.writeValue === 'function'
          ? char.writeValue(packet)
          : Promise.reject(new Error('GATT characteristic does not support write operations.'));

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new WriteTimeoutError(`BLE GATT write timed out after ${timeoutMs} ms.`));
        }
      }, timeoutMs);

      writePromise.then(
        () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve();
          }
        },
        (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(toError(err));
          }
        },
      );
    });
  }

  private invalidateSession(reason: Error, disconnectGatt: boolean): void {
    const wasConnected = this.connected;
    this.sessionEpoch += 1;
    this.cleanupGattHandles(disconnectGatt);
    this.clearConnectionState();
    this.rejectAllPending(reason);

    if (wasConnected) {
      for (const listener of Array.from(this.disconnectListeners)) {
        listener();
      }
    }
  }

  private rejectAllPending(reason: Error): void {
    if (this.activeWrite) {
      const current = this.activeWrite;
      this.activeWrite = null;
      current.reject(reason);
    }
    while (this.emergencyQueue.length > 0) {
      this.emergencyQueue.shift()?.reject(reason);
    }
    while (this.ordinaryQueue.length > 0) {
      this.ordinaryQueue.shift()?.reject(reason);
    }
  }

  private cleanupGattHandles(disconnectGatt: boolean): void {
    if (this.characteristic) {
      this.characteristic.removeEventListener(
        'characteristicvaluechanged',
        this.handleCharacteristicValueChanged,
      );
    }
    if (this.device) {
      this.device.removeEventListener('gattserverdisconnected', this.handleGattDisconnect);
      if (disconnectGatt && this.device.gatt) {
        try {
          this.device.gatt.disconnect();
        } catch {
          // Ignore GATT disconnect error.
        }
      }
    }
  }

  private clearConnectionState(): void {
    this.device = null;
    this.characteristic = null;
    this.hubId = null;
    this.hubName = null;
    this.connected = false;
  }

  private handleGattDisconnect = (): void => {
    if (!this.connected) {
      this.cleanupGattHandles(false);
      return;
    }
    this.invalidateSession(new Error('Unexpected BLE disconnect.'), false);
  };

  private handleCharacteristicValueChanged = (event: Event): void => {
    const target = event.target as { value?: DataView } | null;
    if (!target?.value) {
      return;
    }
    const dv = target.value;
    const packet = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    for (const listener of Array.from(this.messageListeners)) {
      listener(packet);
    }
  };
}

class WriteTimeoutError extends Error {}
