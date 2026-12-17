import { describe, it, expect } from 'vitest';
import { HUB_LED_COLORS } from '../core/contracts.ts';
import {
  HUB_LED_COLOR_CODES,
  assertSessionOnlyPacket,
  decodeLwpMessage,
  encodeGoToAbsolutePosition,
  encodeHubProperty,
  encodePortInputFormatSetup,
  encodePortValueRequest,
  encodeSetAccTime,
  encodeSetDecTime,
  encodeSetHubLed,
  encodeStartPower,
  encodeStartSpeed,
  isMotorOutputPacket,
} from './codec.ts';

describe('LWP v3 Codec (src/lwp/codec.ts)', () => {
  it('encodes volatile HubProperty commands and rejects persistent Set/Reset operations', () => {
    expect(Array.from(encodeHubProperty(0x06, 0x02))).toEqual([0x05, 0x00, 0x01, 0x06, 0x02]);
    expect(Array.from(encodeHubProperty(0x06, 0x03))).toEqual([0x05, 0x00, 0x01, 0x06, 0x03]);
    expect(Array.from(encodeHubProperty(0x01, 0x05))).toEqual([0x05, 0x00, 0x01, 0x01, 0x05]);

    expect(() => encodeHubProperty(0x01, 0x01)).toThrow(/disallowed/i);
    expect(() => encodeHubProperty(0x01, 0x04)).toThrow(/disallowed/i);
    expect(() => encodeHubProperty(0x01, 0x99)).toThrow(/disallowed/i);

    expect(() => assertSessionOnlyPacket(encodeHubProperty(0x06, 0x02))).not.toThrow();
    expect(() => assertSessionOnlyPacket(encodeHubProperty(0x06, 0x03))).not.toThrow();
    expect(() => assertSessionOnlyPacket(encodeHubProperty(0x01, 0x05))).not.toThrow();
    expect(() => assertSessionOnlyPacket(encodePortValueRequest(0x00))).not.toThrow();
    expect(() => assertSessionOnlyPacket(encodePortInputFormatSetup(0x00, 0x02, 1, true))).not.toThrow();
    expect(() => assertSessionOnlyPacket(encodeStartSpeed(0x00, 40))).not.toThrow();
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x80, 0x01, 0x00, 0x21, 0x00, 0x00]))).not.toThrow();

    // Persistent Hub Property Set (0x01) / Reset (0x04), Hub Action (0x02), firmware/unknown ops
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x06, 0x00, 0x01, 0x01, 0x01, 0x41]))).toThrow(/disallowed/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x05, 0x00, 0x01, 0x01, 0x04]))).toThrow(/disallowed/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x80, 0x01, 0x00, 0x01, 0x01, 0x01]))).toThrow(/disallowed/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x04, 0x00, 0x02, 0x01]))).toThrow(/disallowed/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x03, 0x00, 0x12]))).toThrow(/disallowed/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x02, 0x00]))).toThrow(/shorter/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x80, 0x01, 0x00]))).toThrow(/missing message type/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x04, 0x00, 0x01, 0x01]))).toThrow(/missing property/i);
    expect(() => assertSessionOnlyPacket(new Uint8Array([0x04, 0x00, 0x81, 0x00]))).toThrow(/invalid outbound/i);
  });

  it('encodes port setup, value request, motor outputs, and Hub LED packets', () => {
    expect(Array.from(encodePortInputFormatSetup(0x00, 0x02, 1, true))).toEqual([
      0x0a, 0x00, 0x41, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01,
    ]);
    expect(Array.from(encodePortInputFormatSetup(0x3d, 0x00, 0x01020304, false))).toEqual([
      0x0a, 0x00, 0x41, 0x3d, 0x00, 0x04, 0x03, 0x02, 0x01, 0x00,
    ]);
    expect(Array.from(encodePortValueRequest(0x00))).toEqual([0x05, 0x00, 0x21, 0x00, 0x00]);

    // StartSpeed: -50 -> 0xce
    expect(Array.from(encodeStartSpeed(0x00, -50, 100))).toEqual([
      0x09, 0x00, 0x81, 0x00, 0x11, 0x07, 0xce, 100, 0x00,
    ]);

    // GoToAbsolutePosition: 90 = 0x5a, -10 = 0xfffffff6
    expect(Array.from(encodeGoToAbsolutePosition(0x01, 90, 100, 100, 127))).toEqual([
      0x0e, 0x00, 0x81, 0x01, 0x11, 0x0d, 0x5a, 0x00, 0x00, 0x00, 100, 100, 127, 0x00,
    ]);
    expect(Array.from(encodeGoToAbsolutePosition(0x01, -10, 30, 40, 127))).toEqual([
      0x0e, 0x00, 0x81, 0x01, 0x11, 0x0d, 0xf6, 0xff, 0xff, 0xff, 30, 40, 127, 0x00,
    ]);

    expect(Array.from(encodeSetHubLed('blue'))).toEqual([
      0x08, 0x00, 0x81, 0x32, 0x11, 0x51, 0x00, 0x03,
    ]);
    for (const color of HUB_LED_COLORS) {
      expect(HUB_LED_COLORS.indexOf(color) + 1).toBe(HUB_LED_COLOR_CODES[color]);
      expect(encodeSetHubLed(color)[7]).toBe(HUB_LED_COLOR_CODES[color]);
    }
    // SetAccTime(0x00, 600ms) -> 600 = 0x0258 LE = [0x58, 0x02]
    expect(Array.from(encodeSetAccTime(0x00, 600))).toEqual([
      0x09, 0x00, 0x81, 0x00, 0x11, 0x05, 0x58, 0x02, 0x00,
    ]);
    // SetDecTime(0x01, 250ms) -> 250 = 0x00fa LE = [0xfa, 0x00]
    expect(Array.from(encodeSetDecTime(0x01, 250))).toEqual([
      0x09, 0x00, 0x81, 0x01, 0x11, 0x06, 0xfa, 0x00, 0x00,
    ]);
    expect(Array.from(encodeStartPower(0x00, 127))).toEqual([
      0x08, 0x00, 0x81, 0x00, 0x11, 0x51, 0x00, 127,
    ]);
    expect(Array.from(encodeStartPower(0x01, 0))).toEqual([
      0x08, 0x00, 0x81, 0x01, 0x11, 0x51, 0x00, 0x00,
    ]);
  });

  it('classifies motor output packets vs non-motor packets', () => {
    expect(isMotorOutputPacket(encodeStartSpeed(0x00, 50))).toBe(true);
    expect(isMotorOutputPacket(encodeGoToAbsolutePosition(0x01, 0, 50))).toBe(true);
    expect(isMotorOutputPacket(encodeStartPower(0x00, 127))).toBe(true);
    expect(isMotorOutputPacket(encodeStartPower(0x01, 0))).toBe(true);

    expect(isMotorOutputPacket(encodeSetHubLed('cyan'))).toBe(false);
    expect(isMotorOutputPacket(encodeSetAccTime(0x00, 600))).toBe(false);
    expect(isMotorOutputPacket(encodeSetDecTime(0x00, 600))).toBe(false);
    expect(isMotorOutputPacket(encodeHubProperty(0x06, 0x05))).toBe(false);
    expect(isMotorOutputPacket(encodePortValueRequest(0x00))).toBe(false);
    expect(isMotorOutputPacket(new Uint8Array([0x03, 0x00]))).toBe(false);
  });

  it('decodes Hub Properties (0x01), Attached I/O (0x04), Port Values (0x45), and 2-byte headers', () => {
    // String property (0x01)
    const nameBytes = new TextEncoder().encode('Technic Hub');
    const nameMsg = decodeLwpMessage(
      new Uint8Array([5 + nameBytes.length, 0x00, 0x01, 0x01, 0x06, ...nameBytes]),
    );
    expect(nameMsg).toEqual({
      messageType: 0x01,
      property: 0x01,
      operation: 0x06,
      value: 'Technic Hub',
    });

    // BCD firmware version (0x03): major=1, minor=2, bugfix=34, build=5678
    const fwMsg = decodeLwpMessage(
      new Uint8Array([0x09, 0x00, 0x01, 0x03, 0x06, 0x78, 0x56, 0x34, 0x12]),
    );
    expect(fwMsg).toEqual({
      messageType: 0x01,
      property: 0x03,
      operation: 0x06,
      value: '1.2.34.5678',
    });

    // RSSI (0x05) signed int8: -65
    expect(decodeLwpMessage(new Uint8Array([0x06, 0x00, 0x01, 0x05, 0x06, 0xbf]))).toEqual({
      messageType: 0x01,
      property: 0x05,
      operation: 0x06,
      value: -65,
    });

    // Battery (0x06)
    expect(decodeLwpMessage(new Uint8Array([0x06, 0x00, 0x01, 0x06, 0x06, 85]))).toEqual({
      messageType: 0x01,
      property: 0x06,
      operation: 0x06,
      value: 85,
    });

    // MAC address (0x0d)
    expect(
      decodeLwpMessage(
        new Uint8Array([0x0b, 0x00, 0x01, 0x0d, 0x06, 0x90, 0x84, 0x2b, 0x01, 0xaa, 0x0f]),
      ),
    ).toEqual({
      messageType: 0x01,
      property: 0x0d,
      operation: 0x06,
      value: '90:84:2B:01:AA:0F',
    });

    // Empty and unknown property payloads
    expect(decodeLwpMessage(new Uint8Array([0x05, 0x00, 0x01, 0x01, 0x06]))).toEqual({
      messageType: 0x01,
      property: 0x01,
      operation: 0x06,
      value: '',
    });
    const rawProp = decodeLwpMessage(new Uint8Array([0x07, 0x00, 0x01, 0x0b, 0x06, 0xaa, 0xbb]));
    expect(rawProp.messageType).toBe(0x01);
    expect('value' in rawProp ? Array.from(rawProp.value as Uint8Array) : []).toEqual([0xaa, 0xbb]);

    // Attached I/O (0x04) attach + detach
    expect(
      decodeLwpMessage(new Uint8Array([0x0f, 0x00, 0x04, 0x00, 0x01, 0x2e, 0x00])),
    ).toEqual({
      messageType: 0x04,
      port: 0x00,
      event: 0x01,
      attached: true,
      ioTypeId: 0x002e,
    });
    expect(decodeLwpMessage(new Uint8Array([0x05, 0x00, 0x04, 0x00, 0x00]))).toEqual({
      messageType: 0x04,
      port: 0x00,
      event: 0x00,
      attached: false,
    });

    // Port Value Single (0x45): int8, int16 LE, int32 LE, and 2-byte length header
    expect(decodeLwpMessage(new Uint8Array([0x05, 0x00, 0x45, 0x00, 0xf6]))).toEqual({
      messageType: 0x45,
      port: 0x00,
      value: -10,
    });
    expect(decodeLwpMessage(new Uint8Array([0x06, 0x00, 0x45, 0x3d, 0xf5, 0x00]))).toEqual({
      messageType: 0x45,
      port: 0x3d,
      value: 245,
    });
    expect(
      decodeLwpMessage(new Uint8Array([0x08, 0x00, 0x45, 0x01, 0x9c, 0xff, 0xff, 0xff])),
    ).toEqual({
      messageType: 0x45,
      port: 0x01,
      value: -100,
    });
    expect(
      decodeLwpMessage(new Uint8Array([0x80, 0x01, 0x00, 0x45, 0x00, 0x2a])),
    ).toEqual({
      messageType: 0x45,
      port: 0x00,
      value: 42,
    });
    // Six-byte 0x45 IMU orientation frame: three little-endian Int16 values
    expect(
      decodeLwpMessage(new Uint8Array([0x0a, 0x00, 0x45, 0x63, 0xfe, 0xff, 0x0a, 0x00, 0x64, 0x00])),
    ).toEqual({
      messageType: 0x45,
      port: 0x63,
      value: -2,
      int16Tuple: [-2, 10, 100],
    });

    // Short / unknown message fallback
    expect(decodeLwpMessage(new Uint8Array([0x02, 0x00])).messageType).toBe(0);
    expect(decodeLwpMessage(new Uint8Array([0x80, 0x01, 0x00])).messageType).toBe(0);
    expect(decodeLwpMessage(new Uint8Array([0x04, 0x00, 0x82, 0x00])).messageType).toBe(0x82);
  });
});
