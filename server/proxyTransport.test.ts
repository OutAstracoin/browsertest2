import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  buildWebSocketUpgradePayload,
  decodeCompressedBody,
  parseConnectTarget,
  sanitizeHttp2ResponseHeaders,
  stripBodyLengthHeaders,
  stripHttp2PseudoHeaders,
} from './proxyTransport';

describe('proxyTransport utilities', () => {
  describe('parseConnectTarget', () => {
    it('parses host:port, default port, and IPv6 bracketed targets', () => {
      assert.deepEqual(parseConnectTarget('api.example.com:8443'), {
        host: 'api.example.com',
        port: 8443,
      });
      assert.deepEqual(parseConnectTarget('example.com'), {
        host: 'example.com',
        port: 443,
      });
      assert.deepEqual(parseConnectTarget('[::1]:8443'), {
        host: '::1',
        port: 8443,
      });
      assert.deepEqual(parseConnectTarget('[2001:db8::1]'), {
        host: '2001:db8::1',
        port: 443,
      });
    });

    it('rejects empty, malformed, or out-of-range targets', () => {
      assert.equal(parseConnectTarget(''), null);
      assert.equal(parseConnectTarget('   '), null);
      assert.equal(parseConnectTarget('example.com:0'), null);
      assert.equal(parseConnectTarget('example.com:70000'), null);
      assert.equal(parseConnectTarget('example.com:abc'), null);
      assert.equal(parseConnectTarget('[::1'), null);
    });
  });

  describe('decodeCompressedBody', () => {
    it('decompresses gzip, deflate, and brotli payloads', () => {
      const sample = '{"ok":true,"message":"hello prism"}';
      const raw = Buffer.from(sample, 'utf8');

      assert.equal(decodeCompressedBody(zlib.gzipSync(raw), 'gzip'), sample);
      assert.equal(decodeCompressedBody(zlib.deflateSync(raw), 'deflate'), sample);
      assert.equal(decodeCompressedBody(zlib.brotliCompressSync(raw), 'br'), sample);
    });

    it('falls back to raw UTF-8 when payload is not valid compressed data', () => {
      const plain = Buffer.from('not-actually-gzipped', 'utf8');
      assert.equal(decodeCompressedBody(plain, 'gzip'), 'not-actually-gzipped');
      assert.equal(decodeCompressedBody(plain, undefined), 'not-actually-gzipped');
    });
  });

  describe('HTTP/2 and body-length header helpers', () => {
    it('strips HTTP/2 pseudo-headers and joins array header values', () => {
      const cleaned = stripHttp2PseudoHeaders({
        ':method': 'GET',
        ':path': '/items',
        ':authority': 'app.test',
        'x-trace': 'abc',
        'set-cookie': ['a=1', 'b=2'],
      });
      assert.deepEqual(cleaned, {
        'x-trace': 'abc',
        'set-cookie': 'a=1, b=2',
      });
    });

    it('removes hop-by-hop and pseudo-headers for HTTP/2 responses', () => {
      const sanitized = sanitizeHttp2ResponseHeaders({
        ':status': '200',
        Connection: 'keep-alive',
        'Transfer-Encoding': 'chunked',
        'Proxy-Connection': 'keep-alive',
        'Content-Type': 'application/json',
        'X-Custom': 'yes',
      });
      assert.deepEqual(sanitized, {
        'content-type': 'application/json',
        'x-custom': 'yes',
      });
    });

    it('strips Content-Length and Transfer-Encoding case-insensitively', () => {
      const result = stripBodyLengthHeaders({
        'Content-Type': 'application/json',
        'Content-Length': '123',
        'Transfer-Encoding': 'chunked',
        'X-Keep': '1',
      });
      assert.deepEqual(result, {
        'Content-Type': 'application/json',
        'X-Keep': '1',
      });
    });
  });

  describe('buildWebSocketUpgradePayload', () => {
    it('serializes HTTP/1.1 upgrade request and strips proxy credentials/hop headers', () => {
      const payload = buildWebSocketUpgradePayload('/ws/live?room=qa', {
        Host: 'example.test',
        Upgrade: 'websocket',
        Connection: 'Upgrade',
        'Proxy-Authorization': 'Basic c2VjcmV0OnBhc3M=',
        'Proxy-Connection': 'keep-alive',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
      });

      assert.ok(payload.startsWith('GET /ws/live?room=qa HTTP/1.1\r\n'));
      assert.ok(payload.includes('Upgrade: websocket\r\n'));
      assert.ok(payload.includes('Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n'));
      assert.ok(!payload.toLowerCase().includes('proxy-authorization'));
      assert.ok(!payload.toLowerCase().includes('proxy-connection'));
      assert.ok(payload.endsWith('\r\n\r\n'));
    });
  });
});
