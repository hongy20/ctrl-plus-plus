import type { HubAdapter, HubSendOptions } from '../core/contracts.ts';

export interface MockSentCall {
  packet: Uint8Array;
  options?: HubSendOptions;
}

/** Deterministic in-memory HubAdapter mock for unit and integration testing. */
export class MockHubAdapter implements HubAdapter {
  public sentPackets: Uint8Array[] = [];
  public sentCalls: MockSentCall[] = [];
  public hubId: string | null;
  public hubName: string | null;
  public connectError: Error | null = null;
  public connectHandler?: () => Promise<void> | void;
  public sendHandler?: (packet: Uint8Array, options?: HubSendOptions) => Promise<void> | void;

  private connected = false;
  private readonly messageListeners = new Set<(data: Uint8Array) => void>();
  private readonly disconnectListeners = new Set<() => void>();

  constructor(hubId = 'mock-hub-1', hubName = 'Technic Hub') {
    this.hubId = hubId;
    this.hubName = hubName;
  }

  async connect(): Promise<void> {
    if (this.connectError) {
      throw this.connectError;
    }
    if (this.connectHandler) {
      await this.connectHandler();
    }
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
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

  async send(packet: Uint8Array, options?: HubSendOptions): Promise<void> {
    if (!this.connected) {
      throw new Error('Cannot send packet: MockHubAdapter is disconnected.');
    }
    const copy = new Uint8Array(packet);
    this.sentPackets.push(copy);
    this.sentCalls.push({ packet: copy, options });
    if (this.sendHandler) {
      await this.sendHandler(copy, options);
    }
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

  /** Synchronously emit an inbound LWP packet to registered onMessage listeners. */
  emitMessage(packet: Uint8Array): void {
    for (const listener of Array.from(this.messageListeners)) {
      listener(packet);
    }
  }

  /** Synchronously simulate an unexpected BLE disconnect and fire onDisconnect listeners. */
  simulateUnexpectedDisconnect(): void {
    if (!this.connected) {
      return;
    }
    this.connected = false;
    for (const listener of Array.from(this.disconnectListeners)) {
      listener();
    }
  }

  /**
   * Simulate a steering servo: answer each GotoAbsolutePosition on `steerPort` with a position
   * notification at the target, a few microtasks after the write (once the driver is waiting on it).
   * Replaces `sendHandler`.
   */
  echoSteerGoTos(steerPort = 0x01): void {
    this.sendHandler = (packet) => {
      if (packet[2] !== 0x81 || packet[3] !== steerPort || packet[5] !== 0x0d) {
        return;
      }
      const position = new Uint8Array(8);
      position.set([0x08, 0x00, 0x45, steerPort]);
      position.set(packet.subarray(6, 10), 4);
      void (async () => {
        for (let i = 0; i < 10; i += 1) {
          await Promise.resolve();
        }
        this.emitMessage(position);
      })();
    };
  }

  clearSentPackets(): void {
    this.sentPackets = [];
    this.sentCalls = [];
  }
}
