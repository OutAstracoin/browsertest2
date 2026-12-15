import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TLS_CIPHER_CATALOG,
  TLS_FINGERPRINT_PRESETS,
  buildNodeTlsOptions,
  computeTlsFingerprintSummary,
  evaluateCertificatePins,
  getQuickCipherSelection,
  matchesPinHost,
  md5Hex,
  moveCipherInList,
  normalizePinHash,
  parseAndValidatePinHashes,
  parseCipherList,
  sanitizeCertificatePins,
  sha256Hex,
  toggleCipherInList,
  validatePinHostPattern,
} from './tls';
import type { CertificatePinRule } from './types';

describe('TLS JA3/JA4 fingerprint helpers', () => {
  it('computes RFC 1321 MD5 and SHA-256 test vectors accurately', () => {
    assert.equal(md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
    assert.equal(
      sha256Hex('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('produces distinct deterministic JA3 & JA4 hashes across Chrome, Firefox, and Safari presets', () => {
    const chrome = computeTlsFingerprintSummary(TLS_FINGERPRINT_PRESETS[1].config);
    const firefox = computeTlsFingerprintSummary(TLS_FINGERPRINT_PRESETS[2].config);
    const safari = computeTlsFingerprintSummary(TLS_FINGERPRINT_PRESETS[3].config);

    assert.equal(chrome.ja3Hash.length, 32);
    assert.ok(chrome.ja4String.startsWith('t13d'));
    assert.notEqual(chrome.ja3Hash, firefox.ja3Hash);
    assert.notEqual(chrome.ja4String, firefox.ja4String);
    assert.notEqual(firefox.ja3Hash, safari.ja3Hash);
  });

  it('builds strict Node TLS options keeping rejectUnauthorized true', () => {
    const disabledOpts = buildNodeTlsOptions(TLS_FINGERPRINT_PRESETS[0].config);
    assert.equal(disabledOpts.rejectUnauthorized, true);
    assert.equal(disabledOpts.ciphers, undefined);

    const enabledOpts = buildNodeTlsOptions(TLS_FINGERPRINT_PRESETS[1].config);
    assert.equal(enabledOpts.rejectUnauthorized, true);
    assert.equal(enabledOpts.minVersion, 'TLSv1.2');
    assert.equal(enabledOpts.maxVersion, 'TLSv1.3');
    assert.deepEqual(enabledOpts.ALPNProtocols, ['h2', 'http/1.1']);
    assert.ok(enabledOpts.ciphers?.includes('TLS_AES_128_GCM_SHA256'));
  });
});

describe('Granular TLS cipher suite selection helpers', () => {
  it('toggles, deduplicates, and reorders cipher suites while mutating JA3 hash', () => {
    const base = 'TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384';
    assert.deepEqual(parseCipherList(`${base}:TLS_AES_128_GCM_SHA256`), [
      'TLS_AES_128_GCM_SHA256',
      'TLS_AES_256_GCM_SHA384',
    ]);

    const added = toggleCipherInList(base, 'TLS_CHACHA20_POLY1305_SHA256');
    assert.equal(added, 'TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256');

    const movedUp = moveCipherInList(added, 'TLS_CHACHA20_POLY1305_SHA256', 'up');
    assert.equal(movedUp, 'TLS_AES_128_GCM_SHA256:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_256_GCM_SHA384');

    const movedDown = moveCipherInList(movedUp, 'TLS_AES_128_GCM_SHA256', 'down');
    assert.equal(movedDown, 'TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384');

    const removed = toggleCipherInList(movedDown, 'TLS_AES_256_GCM_SHA384');
    assert.equal(removed, 'TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256');

    const sumA = computeTlsFingerprintSummary({ ...TLS_FINGERPRINT_PRESETS[1].config, ciphers: added });
    const sumB = computeTlsFingerprintSummary({ ...TLS_FINGERPRINT_PRESETS[1].config, ciphers: movedUp });
    assert.notEqual(sumA.ja3Hash, sumB.ja3Hash);
  });

  it('generates valid quick cipher selections from the OpenSSL/IANA catalog', () => {
    assert.ok(TLS_CIPHER_CATALOG.length >= 15);
    const tls13 = getQuickCipherSelection('tls13-only');
    assert.equal(tls13.minVersion, 'TLSv1.3');
    assert.equal(tls13.maxVersion, 'TLSv1.3');
    assert.equal(parseCipherList(tls13.ciphers).length, 3);

    const tls12 = getQuickCipherSelection('tls12-aead');
    assert.equal(tls12.minVersion, 'TLSv1.2');
    assert.equal(tls12.maxVersion, 'TLSv1.2');
    assert.ok(parseCipherList(tls12.ciphers).every((c) => !c.startsWith('TLS_')));
  });
});

describe('Certificate pinning validation, host matching, and evaluation', () => {
  const sampleHex = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const sampleB64 = '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; // SHA-256 of empty bytes
  const otherHex = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  const otherB64 = 'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0='; // SHA-256 of "abc"

  it('validates bare hostnames and leading wildcards while rejecting malformed inputs', () => {
    assert.deepEqual(validatePinHostPattern('API.Example.COM.'), { valid: true, normalized: 'api.example.com' });
    assert.deepEqual(validatePinHostPattern('*.example.com'), { valid: true, normalized: '*.example.com' });
    assert.deepEqual(validatePinHostPattern('localhost'), { valid: true, normalized: 'localhost' });
    assert.equal(validatePinHostPattern('https://example.com').valid, false);
    assert.equal(validatePinHostPattern('*.com').valid, false);
    assert.equal(validatePinHostPattern('api.*.example.com').valid, false);
    assert.equal(validatePinHostPattern('').valid, false);
  });

  it('normalizes SPKI base64 and leaf cert hex SHA-256 hashes bidirectionally and rejects invalid digests', () => {
    const spkiFromB64 = normalizePinHash(`sha256/${sampleB64}`, 'spki-sha256');
    assert.equal(spkiFromB64.valid, true);
    assert.equal(spkiFromB64.normalized, `sha256/${sampleB64}`);

    const spkiFromHex = normalizePinHash(sampleHex, 'spki-sha256');
    assert.equal(spkiFromHex.valid, true);
    assert.equal(spkiFromHex.normalized, `sha256/${sampleB64}`);

    const certFromHex = normalizePinHash(sampleHex, 'cert-sha256');
    assert.equal(certFromHex.valid, true);
    assert.ok(certFromHex.normalized.startsWith('E3:B0:C4:42:'));

    const certFromB64 = normalizePinHash(sampleB64, 'cert-sha256');
    assert.equal(certFromB64.valid, true);
    assert.equal(certFromB64.normalized, certFromHex.normalized);

    assert.equal(normalizePinHash('not-a-valid-hash', 'spki-sha256').valid, false);
    assert.equal(normalizePinHash('deadbeef', 'cert-sha256').valid, false);

    const multi = parseAndValidatePinHashes(`${sampleB64}\n${otherHex}`, 'spki-sha256');
    assert.equal(multi.valid, true);
    assert.deepEqual(multi.hashes, [`sha256/${sampleB64}`, `sha256/${otherB64}`]);
  });

  it('matches exact and wildcard hosts according to pinning semantics', () => {
    assert.equal(matchesPinHost('api.example.com', 'api.example.com'), true);
    assert.equal(matchesPinHost('sub.example.com', '*.example.com'), true);
    assert.equal(matchesPinHost('deep.sub.example.com', '*.example.com'), true);
    assert.equal(matchesPinHost('example.com', '*.example.com'), false);
    assert.equal(matchesPinHost('evil-example.com', '*.example.com'), false);
  });

  it('evaluates enforce vs report-only pin rules with backup pin support', () => {
    const enforceRule: CertificatePinRule = {
      id: 'pin-1',
      hostPattern: '*.example.com',
      pinType: 'spki-sha256',
      hashes: [`sha256/${sampleB64}`, `sha256/${otherB64}`],
      mode: 'enforce',
      enabled: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const peerMatch = { certSha256Hex: otherHex, spkiSha256Base64: `sha256/${otherB64}` };
    const matched = evaluateCertificatePins('api.example.com', peerMatch, [enforceRule]);
    assert.equal(matched.status, 'matched');
    assert.equal(matched.enforcedFailure, false);
    assert.equal(matched.matchedHash, `sha256/${otherB64}`);

    const wrongHex = '0000000000000000000000000000000000000000000000000000000000000000';
    const wrongB64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const blocked = evaluateCertificatePins(
      'api.example.com',
      { certSha256Hex: wrongHex, spkiSha256Base64: `sha256/${wrongB64}` },
      [enforceRule],
    );
    assert.equal(blocked.status, 'mismatch-enforced');
    assert.equal(blocked.enforcedFailure, true);

    const reportRule: CertificatePinRule = { ...enforceRule, id: 'pin-2', mode: 'report-only' };
    const reported = evaluateCertificatePins(
      'api.example.com',
      { certSha256Hex: wrongHex, spkiSha256Base64: `sha256/${wrongB64}` },
      [reportRule],
    );
    assert.equal(reported.status, 'mismatch-report-only');
    assert.equal(reported.enforcedFailure, false);

    const noPin = evaluateCertificatePins('other.org', peerMatch, [enforceRule]);
    assert.equal(noPin.status, 'no-pin');
    assert.equal(noPin.enforcedFailure, false);

    // Sanitizes away malformed pin entries cleanly
    const sanitized = sanitizeCertificatePins([
      enforceRule,
      { id: 'bad', hostPattern: 'https://bad', pinType: 'spki-sha256', hashes: ['invalid'], mode: 'enforce', enabled: true },
    ]);
    assert.equal(sanitized.length, 1);
  });
});

