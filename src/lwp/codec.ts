import type { HubLedColor } from '../core/contracts.ts';

export type DecodedLwpMessage =
  | {
      messageType: 0x01;
      property: number;
      operation: number;
      value: string | number | Uint8Array;
    }
  | {
      messageType: 0x04;
      port: number;
      event: number;
      attached: boolean;
      ioTypeId?: number;
    }
  | {
      messageType: 0x45;
      port: number;
      value: number;
      int16Tuple?: readonly [number, number, number];
    }
  | {
      messageType: number;
      raw: Uint8Array;
    };

export const HUB_LED_COLOR_CODES = {
  pink: 0x01,
  purple: 0x02,
  blue: 0x03,
  'light-blue': 0x04,
  cyan: 0x05,
  green: 0x06,
  yellow: 0x07,
  orange: 0x08,
  red: 0x09,
  white: 0x0a,
} as const satisfies Record<HubLedColor, number>;

const VOLATILE_HUB_PROPERTY_OPS = new Set([0x02, 0x03, 0x05]);
const HUB_LED_PORT = 0x32;

/** Encode a volatile-only Hub Property command (0x02 enable, 0x03 disable, 0x05 request). */
export function encodeHubProperty(property: number, operation: number): Uint8Array {
  if (!VOLATILE_HUB_PROPERTY_OPS.has(operation)) {
    throw new Error(
      `Disallowed Hub Property operation 0x${operation.toString(16)}: only volatile operations (0x02, 0x03, 0x05) are permitted.`,
    );
  }
  return new Uint8Array([0x05, 0x00, 0x01, property, operation]);
}

const SESSION_ONLY_PORT_MESSAGE_TYPES = new Set([0x21, 0x41, 0x81]);

/** Validate that an outbound LWP packet is strictly session-only (never persists Hub settings or resets firmware). */
export function assertSessionOnlyPacket(packet: Uint8Array): void {
  if (packet.length < 3) {
    throw new Error('Invalid outbound LWP packet: packet is shorter than 3 bytes.');
  }
  const isTwoByteLength = (packet[0] & 0x80) !== 0;
  const headerOffset = isTwoByteLength ? 1 : 0;
  if (packet.length <= headerOffset + 2) {
    throw new Error('Invalid outbound LWP packet: missing message type.');
  }

  const messageType = packet[headerOffset + 2];
  if (messageType === 0x01) {
    if (packet.length < headerOffset + 5) {
      throw new Error('Invalid outbound Hub Property packet: missing property or operation byte.');
    }
    const operation = packet[headerOffset + 4];
    if (!VOLATILE_HUB_PROPERTY_OPS.has(operation)) {
      throw new Error(
        `Disallowed Hub Property operation 0x${operation.toString(16)}: only volatile operations (0x02, 0x03, 0x05) are permitted.`,
      );
    }
    return;
  }

  if (SESSION_ONLY_PORT_MESSAGE_TYPES.has(messageType)) {
    const minLen = messageType === 0x81 ? headerOffset + 6 : headerOffset + 5;
    if (packet.length < minLen) {
      throw new Error(`Invalid outbound LWP packet for message type 0x${messageType.toString(16)}.`);
    }
    return;
  }

  throw new Error(
    `Disallowed outbound LWP message type 0x${messageType.toString(16)}: only session-only commands are permitted.`,
  );
}

/** Encode Port Input Format Setup (0x41) with little-endian uint32 delta interval. */
export function encodePortInputFormatSetup(
  port: number,
  mode: number,
  deltaInterval: number,
  notificationEnabled: boolean,
): Uint8Array {
  const buf = new Uint8Array(10);
  buf[0] = 0x0a;
  buf[1] = 0x00;
  buf[2] = 0x41;
  buf[3] = port;
  buf[4] = mode;
  new DataView(buf.buffer, buf.byteOffset, buf.byteLength).setUint32(5, deltaInterval, true);
  buf[9] = notificationEnabled ? 0x01 : 0x00;
  return buf;
}

/** Encode Port Value Request (0x21) to poll current port telemetry. */
export function encodePortValueRequest(port: number): Uint8Array {
  return new Uint8Array([0x05, 0x00, 0x21, port, 0x00]);
}

/** Encode SetAccTime (0x81 / 0x05) acceleration ramp duration in ms (0..10000) for a profile slot. */
export function encodeSetAccTime(port: number, timeMs: number, profileNo = 0x00): Uint8Array {
  const clamped = Math.min(10000, Math.max(0, Math.round(timeMs)));
  const buf = new Uint8Array(9);
  buf[0] = 0x09;
  buf[1] = 0x00;
  buf[2] = 0x81;
  buf[3] = port;
  buf[4] = 0x11;
  buf[5] = 0x05;
  new DataView(buf.buffer, buf.byteOffset, buf.byteLength).setUint16(6, clamped, true);
  buf[8] = profileNo;
  return buf;
}

/** Encode SetDecTime (0x81 / 0x06) deceleration ramp duration in ms (0..10000) for a profile slot. */
export function encodeSetDecTime(port: number, timeMs: number, profileNo = 0x00): Uint8Array {
  const clamped = Math.min(10000, Math.max(0, Math.round(timeMs)));
  const buf = new Uint8Array(9);
  buf[0] = 0x09;
  buf[1] = 0x00;
  buf[2] = 0x81;
  buf[3] = port;
  buf[4] = 0x11;
  buf[5] = 0x06;
  new DataView(buf.buffer, buf.byteOffset, buf.byteLength).setUint16(6, clamped, true);
  buf[8] = profileNo;
  return buf;
}

/** Encode StartSpeed (0x81 / 0x07) with immediate execution startup flag 0x11. */
export function encodeStartSpeed(
  port: number,
  speed: number,
  maxPower = 100,
  useProfile = 0,
): Uint8Array {
  const buf = new Uint8Array(9);
  buf[0] = 0x09;
  buf[1] = 0x00;
  buf[2] = 0x81;
  buf[3] = port;
  buf[4] = 0x11;
  buf[5] = 0x07;
  new DataView(buf.buffer, buf.byteOffset, buf.byteLength).setInt8(6, speed);
  buf[7] = maxPower;
  buf[8] = useProfile;
  return buf;
}

/** Encode GoToAbsolutePosition (0x81 / 0x0D) with int32 LE position and startup flag 0x11. */
export function encodeGoToAbsolutePosition(
  port: number,
  absPosition: number,
  speed: number,
  maxPower = 100,
  endState = 127,
  useProfile = 0,
): Uint8Array {
  const buf = new Uint8Array(14);
  buf[0] = 0x0e;
  buf[1] = 0x00;
  buf[2] = 0x81;
  buf[3] = port;
  buf[4] = 0x11;
  buf[5] = 0x0d;
  new DataView(buf.buffer, buf.byteOffset, buf.byteLength).setInt32(6, absPosition, true);
  buf[10] = speed;
  buf[11] = maxPower;
  buf[12] = endState;
  buf[13] = useProfile;
  return buf;
}

/** Encode volatile Hub RGB LED color command (0x81 on port 0x32, subcommand 0x51). */
export function encodeSetHubLed(color: HubLedColor, port = HUB_LED_PORT): Uint8Array {
  return new Uint8Array([0x08, 0x00, 0x81, port, 0x11, 0x51, 0x00, HUB_LED_COLOR_CODES[color]]);
}

/** Encode StartPower (0x81 / 0x51) with immediate execution startup flag 0x11 (127 = electrical brake). */
export function encodeStartPower(port: number, power = 0): Uint8Array {
  const buf = new Uint8Array([0x08, 0x00, 0x81, port, 0x11, 0x51, 0x00, 0x00]);
  new DataView(buf.buffer, buf.byteOffset, buf.byteLength).setInt8(7, power);
  return buf;
}

/** Return true when a packet is an outbound LWP motor actuation command (drive or steering). */
export function isMotorOutputPacket(packet: Uint8Array): boolean {
  if (packet.length < 6 || packet[2] !== 0x81) {
    return false;
  }
  const port = packet[3];
  const subCommand = packet[5];
  if (subCommand === 0x07 || subCommand === 0x0d) {
    return true;
  }
  return subCommand === 0x51 && port !== HUB_LED_PORT;
}

function decodeHubProperty(
  packet: Uint8Array,
  headerOffset: number,
): Extract<DecodedLwpMessage, { messageType: 0x01 }> {
  const property = packet[headerOffset + 3];
  const operation = packet[headerOffset + 4];
  const payloadStart = headerOffset + 5;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  let value: string | number | Uint8Array;

  if (payloadStart >= packet.length) {
    value = '';
  } else if (property === 0x01 || property === 0x08 || property === 0x09) {
    value = new TextDecoder().decode(packet.subarray(payloadStart));
  } else if ((property === 0x03 || property === 0x04) && packet.length >= payloadStart + 4) {
    const b0 = packet[payloadStart];
    const b1 = packet[payloadStart + 1];
    const b2 = packet[payloadStart + 2];
    const b3 = packet[payloadStart + 3];
    const major = (b3 >> 4) & 0x0f;
    const minor = b3 & 0x0f;
    const bcd = (byte: number): number => ((byte >> 4) & 0x0f) * 10 + (byte & 0x0f);
    const bugfix = bcd(b2);
    const build = bcd(b1) * 100 + bcd(b0);
    value = `${major}.${minor}.${bugfix}.${build}`;
  } else if (property === 0x05) {
    value = view.getInt8(payloadStart);
  } else if (property === 0x06) {
    value = packet[payloadStart];
  } else if (property === 0x0d && packet.length >= payloadStart + 6) {
    value = Array.from(packet.subarray(payloadStart, payloadStart + 6))
      .map((byte) => byte.toString(16).padStart(2, '0').toUpperCase())
      .join(':');
  } else {
    value = packet.subarray(payloadStart);
  }

  return { messageType: 0x01, property, operation, value };
}

/** Decode an inbound LWP v3 notification packet. */
export function decodeLwpMessage(packet: Uint8Array): DecodedLwpMessage {
  if (packet.length < 3) {
    return { messageType: 0, raw: packet };
  }
  const isTwoByteLength = (packet[0] & 0x80) !== 0;
  const headerOffset = isTwoByteLength ? 1 : 0;
  if (packet.length <= headerOffset + 2) {
    return { messageType: 0, raw: packet };
  }
  const messageType = packet[headerOffset + 2];

  if (messageType === 0x01 && packet.length >= headerOffset + 5) {
    return decodeHubProperty(packet, headerOffset);
  }

  if (messageType === 0x04 && packet.length >= headerOffset + 5) {
    const port = packet[headerOffset + 3];
    const event = packet[headerOffset + 4];
    const attached = event === 0x01 || event === 0x02;
    if (attached && packet.length >= headerOffset + 7) {
      const ioTypeId = packet[headerOffset + 5] | (packet[headerOffset + 6] << 8);
      return { messageType: 0x04, port, event, attached, ioTypeId };
    }
    return { messageType: 0x04, port, event, attached };
  }

  if (messageType === 0x45 && packet.length >= headerOffset + 5) {
    const port = packet[headerOffset + 3];
    const payloadStart = headerOffset + 4;
    const payloadLen = packet.length - payloadStart;
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    if (payloadLen === 6) {
      const a0 = view.getInt16(payloadStart, true);
      const a1 = view.getInt16(payloadStart + 2, true);
      const a2 = view.getInt16(payloadStart + 4, true);
      return {
        messageType: 0x45,
        port,
        value: a0,
        int16Tuple: [a0, a1, a2] as const,
      };
    }
    let value = 0;
    if (payloadLen === 1) {
      value = view.getInt8(payloadStart);
    } else if (payloadLen === 2) {
      value = view.getInt16(payloadStart, true);
    } else if (payloadLen >= 4) {
      value = view.getInt32(payloadStart, true);
    }
    return { messageType: 0x45, port, value };
  }

  return { messageType, raw: packet };
}
