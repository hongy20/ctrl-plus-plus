import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GATT_WRITE_TIMEOUT_MS, LWP_CHARACTERISTIC_UUID, LWP_SERVICE_UUID } from '../core/constants.ts';
import { WebBleHubAdapter } from './adapter.ts';
import {
  encodeGoToAbsolutePosition,
  encodeSetHubLed,
  encodeStartPower,
  encodeStartSpeed,
} from './codec.ts';
import { MockHubAdapter } from '../__testing__/mock-hub-adapter.ts';

interface FakeCharacteristic extends EventTarget {
  uuid: string;
  value?: DataView;
  startNotifications: ReturnType<typeof vi.fn>;
  writeValueWithResponse: ReturnType<typeof vi.fn>;
}

function createFakeBluetooth(overrides?: {
  connectError?: Error;
  startNotificationsError?: Error;
  writeImpl?: (packet: Uint8Array) => Promise<void>;
}) {
  const characteristic = Object.assign(new EventTarget(), {
    uuid: LWP_CHARACTERISTIC_UUID,
    value: undefined as DataView | undefined,
    startNotifications: vi.fn(async () => {
      if (overrides?.startNotificationsError) {
        throw overrides.startNotificationsError;
      }
    }),
    writeValueWithResponse: vi.fn(async (packet: Uint8Array) => {
      if (overrides?.writeImpl) {
        await overrides.writeImpl(packet);
      }
    }),
  }) as FakeCharacteristic;

  const gatt = {
    connected: true,
    connect: vi.fn(async () => {
      if (overrides?.connectError) {
        throw overrides.connectError;
      }
      return gatt;
    }),
    disconnect: vi.fn(() => {
      gatt.connected = false;
    }),
    getPrimaryService: vi.fn(async (uuid: string) => {
      expect(uuid).toBe(LWP_SERVICE_UUID);
      return {
        getCharacteristic: vi.fn(async (charUuid: string) => {
          expect(charUuid).toBe(LWP_CHARACTERISTIC_UUID);
          return characteristic;
        }),
      };
    }),
  };

  const device = Object.assign(new EventTarget(), {
    id: 'ble-hub-42124',
    name: 'Technic Hub',
    gatt,
  });

  const requestDevice = vi.fn(async () => device);
  vi.stubGlobal('navigator', {
    bluetooth: {
      requestDevice,
    },
  });

  return { requestDevice, device, gatt, characteristic };
}

describe('WebBleHubAdapter & MockHubAdapter (src/lwp/adapter.ts)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rejects when navigator.bluetooth is missing', async () => {
    vi.stubGlobal('navigator', {});
    const adapter = new WebBleHubAdapter();
    await expect(adapter.connect()).rejects.toThrow(/Web Bluetooth is not supported/i);
    expect(adapter.isConnected()).toBe(false);
  });

  it('connects, binds notifications, dispatches messages, and disconnects cleanly', async () => {
    const { requestDevice, gatt, characteristic } = createFakeBluetooth();
    const adapter = new WebBleHubAdapter();

    await adapter.connect();
    expect(requestDevice).toHaveBeenCalledWith({ filters: [{ services: [LWP_SERVICE_UUID] }] });
    expect(adapter.isConnected()).toBe(true);
    expect(adapter.getHubId()).toBe('ble-hub-42124');
    expect(adapter.getHubName()).toBe('Technic Hub');

    const received: Uint8Array[] = [];
    const offMsg = adapter.onMessage((pkt) => received.push(pkt));
    characteristic.value = new DataView(new Uint8Array([0x05, 0x00, 0x45, 0x00, 0x0a]).buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    expect(received.length).toBe(1);
    expect(Array.from(received[0])).toEqual([0x05, 0x00, 0x45, 0x00, 0x0a]);

    offMsg();
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    expect(received.length).toBe(1);

    const onDisconnectSpy = vi.fn();
    adapter.onDisconnect(onDisconnectSpy);

    await adapter.disconnect();
    expect(gatt.disconnect).toHaveBeenCalled();
    expect(adapter.isConnected()).toBe(false);
    expect(adapter.getHubId()).toBeNull();
    expect(adapter.getHubName()).toBeNull();
    expect(onDisconnectSpy).not.toHaveBeenCalled();
    await expect(adapter.send(encodeSetHubLed('pink'))).rejects.toThrow(/not connected/i);
  });

  it('rolls back device listeners and GATT handle on partial connect failure', async () => {
    const { device, gatt } = createFakeBluetooth({
      startNotificationsError: new Error('GATT notification error'),
    });
    const removeDeviceListenerSpy = vi.spyOn(device, 'removeEventListener');
    const adapter = new WebBleHubAdapter();

    await expect(adapter.connect()).rejects.toThrow('GATT notification error');
    expect(gatt.disconnect).toHaveBeenCalledTimes(1);
    expect(removeDeviceListenerSpy).toHaveBeenCalledWith('gattserverdisconnected', expect.any(Function));
    expect(adapter.isConnected()).toBe(false);
    expect(adapter.getHubId()).toBeNull();
  });

  it('serializes ordinary writes in FIFO order', async () => {
    const events: string[] = [];
    let releaseFirst!: () => void;
    let callIdx = 0;

    createFakeBluetooth({
      writeImpl: async (packet) => {
        const idx = ++callIdx;
        events.push(`start-${idx}-cmd-${packet[3]}`);
        if (idx === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        events.push(`end-${idx}`);
      },
    });

    const adapter = new WebBleHubAdapter();
    await adapter.connect();

    const p1 = adapter.send(encodeStartSpeed(0x00, 40));
    const p2 = adapter.send(encodeSetHubLed('purple'));

    await vi.waitFor(() => {
      expect(events).toEqual(['start-1-cmd-0']);
    });

    releaseFirst();
    await Promise.all([p1, p2]);
    expect(events).toEqual(['start-1-cmd-0', 'end-1', 'start-2-cmd-50', 'end-2']);
  });

  it('supersedes queued ordinary motor writes when emergency-stop writes arrive', async () => {
    const writtenPorts: number[] = [];
    let releaseFirst!: () => void;
    let callIdx = 0;

    createFakeBluetooth({
      writeImpl: async (packet) => {
        callIdx += 1;
        writtenPorts.push(packet[3]);
        if (callIdx === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
      },
    });

    const adapter = new WebBleHubAdapter();
    await adapter.connect();

    const active = adapter.send(encodeStartSpeed(0x00, 30));
    const queuedDrive = adapter.send(encodeStartSpeed(0x00, 80));
    const queuedSteer = adapter.send(encodeGoToAbsolutePosition(0x01, 45, 50));
    const queuedLed = adapter.send(encodeSetHubLed('cyan'));

    const driveBrake = adapter.send(encodeStartPower(0x00, 127), { priority: 'emergency' });
    const steerCoast = adapter.send(encodeStartPower(0x01, 0), { priority: 'emergency' });

    await expect(queuedDrive).rejects.toThrow(/superseded/i);
    await expect(queuedSteer).rejects.toThrow(/superseded/i);

    releaseFirst();
    await Promise.all([active, driveBrake, steerCoast, queuedLed]);

    // First active write (0x00), then emergency drive (0x00), emergency steer (0x01), then remaining non-motor LED (0x32)
    expect(writtenPorts).toEqual([0x00, 0x00, 0x01, 0x32]);
  });

  it('invalidates session, disconnects GATT, and rejects queued writes on write timeout', async () => {
    vi.useFakeTimers();
    const { gatt } = createFakeBluetooth({
      writeImpl: () => new Promise<void>(() => undefined),
    });

    const adapter = new WebBleHubAdapter();
    await adapter.connect();
    const onDisconnect = vi.fn();
    adapter.onDisconnect(onDisconnect);

    const p1 = adapter.send(encodeStartSpeed(0x00, 50), { timeoutMs: 100 });
    const p2 = adapter.send(encodeSetHubLed('light-blue'));
    const p1Assert = expect(p1).rejects.toThrow(/timed out/i);
    const p2Assert = expect(p2).rejects.toThrow(/timed out/i);

    await vi.advanceTimersByTimeAsync(100);
    await p1Assert;
    await p2Assert;

    expect(gatt.disconnect).toHaveBeenCalled();
    expect(adapter.isConnected()).toBe(false);
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });

  it('invalidates session and disconnects GATT when an emergency-stop write rejects', async () => {
    const { gatt } = createFakeBluetooth({
      writeImpl: async () => {
        throw new Error('GATT write rejected');
      },
    });

    const adapter = new WebBleHubAdapter();
    await adapter.connect();
    const onDisconnect = vi.fn();
    adapter.onDisconnect(onDisconnect);

    const eBrake = adapter.send(encodeStartPower(0x00, 127), {
      priority: 'emergency',
      timeoutMs: GATT_WRITE_TIMEOUT_MS,
    });
    const pendingFollowUp = adapter.send(encodeStartPower(0x01, 0), { priority: 'emergency' });

    await expect(eBrake).rejects.toThrow('GATT write rejected');
    await expect(pendingFollowUp).rejects.toThrow('GATT write rejected');
    expect(gatt.disconnect).toHaveBeenCalled();
    expect(adapter.isConnected()).toBe(false);
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });

  it('keeps Bluetooth connected and continues draining queue when an ordinary write fails without timing out', async () => {
    let callIdx = 0;
    const { gatt } = createFakeBluetooth({
      writeImpl: async () => {
        callIdx += 1;
        if (callIdx === 1) {
          throw new Error('Transient ordinary GATT write error');
        }
      },
    });

    const adapter = new WebBleHubAdapter();
    await adapter.connect();
    const onDisconnect = vi.fn();
    adapter.onDisconnect(onDisconnect);

    const first = adapter.send(encodeStartSpeed(0x00, 30));
    const second = adapter.send(encodeSetHubLed('green'));

    await expect(first).rejects.toThrow('Transient ordinary GATT write error');
    await expect(second).resolves.toBeUndefined();
    expect(gatt.disconnect).not.toHaveBeenCalled();
    expect(adapter.isConnected()).toBe(true);
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it('handles unexpected gattserverdisconnected events', async () => {
    const { device } = createFakeBluetooth();
    const adapter = new WebBleHubAdapter();
    await adapter.connect();

    const onDisconnect = vi.fn();
    adapter.onDisconnect(onDisconnect);
    device.dispatchEvent(new Event('gattserverdisconnected'));

    expect(adapter.isConnected()).toBe(false);
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });

  it('supports deterministic recording and event simulation in MockHubAdapter', async () => {
    const mock = new MockHubAdapter('hub-test', 'Buggy');
    expect(mock.isConnected()).toBe(false);
    await expect(mock.send(encodeSetHubLed('pink'))).rejects.toThrow(/disconnected/i);

    mock.connectError = new Error('User cancelled');
    await expect(mock.connect()).rejects.toThrow('User cancelled');
    mock.connectError = null;

    await mock.connect();
    expect(mock.isConnected()).toBe(true);
    expect(mock.getHubId()).toBe('hub-test');
    expect(mock.getHubName()).toBe('Buggy');

    const inbound: Uint8Array[] = [];
    const offMsg = mock.onMessage((pkt) => inbound.push(pkt));
    const pkt = new Uint8Array([0x05, 0x00, 0x45, 0x00, 0x05]);
    mock.emitMessage(pkt);
    expect(inbound).toEqual([pkt]);
    offMsg();

    await mock.send(encodeStartPower(0x00, 127), { priority: 'emergency' });
    expect(mock.sentPackets.length).toBe(1);
    expect(mock.sentCalls[0].options?.priority).toBe('emergency');

    const onDisc = vi.fn();
    const offDisc = mock.onDisconnect(onDisc);
    mock.simulateUnexpectedDisconnect();
    expect(mock.isConnected()).toBe(false);
    expect(onDisc).toHaveBeenCalledTimes(1);
    offDisc();

    mock.clearSentPackets();
    expect(mock.sentPackets.length).toBe(0);
  });
});
