import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeWebSocketBinaryBase64,
  formatHexAsciiDump,
  formatWebSocketTextPayload,
} from './websocket';

describe('WebSocket binary and text frame helpers', () => {
  it('decodes Base64 binary frames into hex dump and UTF-8 preview', () => {
    const b64 = Buffer.from([0x50, 0x52, 0x49, 0x53, 0x4d, 0x00, 0x01, 0xff]).toString('base64');
    const decoded = decodeWebSocketBinaryBase64(b64);
    assert.equal(decoded.byteLength, 8);
    assert.ok(decoded.hexDump.includes('50 52 49 53 4d 00 01 ff'));
    assert.ok(decoded.hexDump.includes('|PRISM...'));
    assert.equal(decoded.hasPrintableText, true);
  });

  it('handles empty payloads cleanly in hex dump', () => {
    assert.equal(formatHexAsciiDump(new Uint8Array(0)), '(empty 0-byte frame)');
  });

  it('pretty-prints JSON WebSocket text payloads and reports byte size', () => {
    const res = formatWebSocketTextPayload('{"type":"ping","seq":42}');
    assert.equal(res.isJson, true);
    assert.ok(res.formatted.includes('\n'));
    assert.equal(res.byteLength, 24);
  });
});
