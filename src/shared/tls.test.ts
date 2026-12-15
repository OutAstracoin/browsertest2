import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TLS_FINGERPRINT_PRESETS,
  buildNodeTlsOptions,
  computeTlsFingerprintSummary,
  md5Hex,
  sha256Hex,
} from './tls';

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
