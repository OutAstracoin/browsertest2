import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyAnonymity, parseProxyEcho, parseProxyNetwork } from './proxyClassification';

function echo(origin: string, extra: Record<string, string> = {}) {
  return parseProxyEcho({ origin, headers: { Host: 'echo.test', 'X-Forwarded-For': origin, ...extra } });
}

const direct = echo('192.0.2.45');
const secure = echo('198.51.100.10');

test('elite requires both protocols, a changed IP and no new forwarding evidence', () => {
  assert.equal(classifyAnonymity(direct, secure, echo('198.51.100.10')).anonymity, 'elite');
  assert.equal(classifyAnonymity(null, secure, secure).anonymity, 'unknown');
  assert.equal(classifyAnonymity(direct, secure, null).anonymity, 'unknown');
  assert.equal(classifyAnonymity(echo('192.0.2.45, 192.0.2.46'), secure, secure).anonymity, 'unknown');
});

test('anonymous distinguishes proxy-added headers from the echo server’s own headers', () => {
  const result = classifyAnonymity(direct, secure, echo('198.51.100.10', { ViA: '1.1 fixture' }));
  assert.equal(result.anonymity, 'anonymous');
  assert.match(result.evidence, /via/);
  assert.doesNotMatch(result.evidence, /fixture/);
  assert.equal(classifyAnonymity(direct, secure, echo('198.51.100.10', { 'Proxy-Agent': 'relay' })).anonymity, 'anonymous');
  assert.equal(classifyAnonymity(direct, secure, echo('198.51.100.10, 203.0.113.1')).anonymity, 'anonymous');
  assert.equal(classifyAnonymity(echo('192.0.2.45', { Via: 'edge' }),
    echo('198.51.100.10', { Via: 'edge' }), echo('198.51.100.10', { Via: 'edge' })).anonymity, 'elite');
});

test('transparent takes precedence for matching origins and exact IPs in any header', () => {
  assert.equal(classifyAnonymity(direct, direct, null).anonymity, 'transparent');
  assert.equal(classifyAnonymity(direct, secure, echo('192.0.2.45, 198.51.100.10')).anonymity, 'transparent');
  for (const address of ['192.0.2.45:8080', '::ffff:192.0.2.45', 'for="192.0.2.45";proto=http']) {
    const result = classifyAnonymity(direct, secure, echo('198.51.100.10', { 'X-Original-Client': address }));
    assert.equal(result.anonymity, 'transparent');
    assert.doesNotMatch(result.evidence, /192\.0\.2/);
  }
  assert.equal(classifyAnonymity(echo('2001:0db8::1'), secure,
    echo('198.51.100.10', { Forwarded: 'for="[2001:db8:0:0::1]:8000"' })).anonymity, 'transparent');
  assert.equal(classifyAnonymity(direct, secure, echo('198.51.100.10', { 'X-Test': '192.0.2.450' })).anonymity, 'elite');
});

test('unusable echoes cannot establish a classification', () => {
  for (const value of [null, {}, { origin: 'invalid' }, { origin: '::1', headers: {} },
    { origin: '192.0.2.2, not-an-ip', headers: { Via: 'test' } }, { origin: '::1', headers: { Via: 1 } }]) {
    assert.throws(() => parseProxyEcho(value));
  }
});

test('network labels come only from an exact matching address and explicit provider type', () => {
  const lookup = (type: unknown) => ({
    status: 'ok',
    '2001:0db8::1': {
      network: { type, asn: 'AS64500', provider: 'Test ISP' },
      location: { country_name: 'Poland' },
      detections: { proxy: true, hosting: false, vpn: false, tor: 'false' },
    },
  });
  for (const type of ['Residential', 'Hosting', 'Business', 'Wireless']) {
    const result = parseProxyNetwork(lookup(type), '2001:db8::1');
    assert.deepEqual(result, {
      networkType: type.toLowerCase(), asn: 'AS64500', provider: 'Test ISP', country: 'Poland', detections: ['proxy'],
    });
  }
  assert.equal(parseProxyNetwork(lookup(null), '2001:db8::1').networkType, 'unknown');
  assert.equal(parseProxyNetwork(lookup('ISP'), '2001:db8::1').networkType, 'unknown');
  assert.throws(() => parseProxyNetwork(lookup('Residential'), '2001:db8::2'));
  assert.throws(() => parseProxyNetwork({ ...lookup('Residential'), status: 'denied' }, '2001:db8::1'));
});
