import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalCertificateAuthority, normalizeCertHostname } from './tlsCa';

describe('LocalCertificateAuthority dynamic leaf TLS certificates', () => {
  it('validates strict DNS hostnames and IP literals while rejecting injection attempts', () => {
    assert.equal(normalizeCertHostname('api.example.com'), 'api.example.com');
    assert.equal(normalizeCertHostname('127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeCertHostname('[::1]'), '::1');
    assert.equal(normalizeCertHostname('bad;rm -rf /'), null);
    assert.equal(normalizeCertHostname('../etc/passwd'), null);
    assert.equal(normalizeCertHostname(''), null);
  });

  it('generates a persistent Root CA and signs verifiable SAN leaf certificates dynamically', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-ca-test-'));
    try {
      const ca = new LocalCertificateAuthority(tmpDir);
      const meta = ca.getMetadata();
      assert.ok(meta.fingerprintSha256.length > 20);
      assert.ok(ca.getRootCaPem().includes('BEGIN CERTIFICATE'));

      const leaf = ca.getLeafCertificate('staging.prismqa.local');
      assert.equal(leaf.hostname, 'staging.prismqa.local');
      assert.ok(leaf.certPem.includes('BEGIN CERTIFICATE'));
      assert.ok(leaf.keyPem.includes('PRIVATE KEY'));

      const rootX509 = new crypto.X509Certificate(ca.getRootCaPem());
      const leafX509 = new crypto.X509Certificate(leaf.certPem);
      assert.equal(rootX509.ca, true);
      assert.equal(leafX509.ca, false);
      assert.equal(leafX509.verify(rootX509.publicKey), true);
      assert.ok(leafX509.subjectAltName?.includes('DNS:staging.prismqa.local'));

      // IP SAN certificate
      const ipLeaf = ca.getLeafCertificate('127.0.0.1');
      const ipX509 = new crypto.X509Certificate(ipLeaf.certPem);
      assert.equal(ipX509.verify(rootX509.publicKey), true);
      assert.ok(ipX509.subjectAltName?.includes('IP Address:127.0.0.1'));

      // Cached retrieval returns identical fingerprint
      const cached = ca.getLeafCertificate('staging.prismqa.local');
      assert.equal(cached.fingerprintSha256, leaf.fingerprintSha256);
      assert.ok(ca.getMetadata().cachedLeafHosts.includes('staging.prismqa.local'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
