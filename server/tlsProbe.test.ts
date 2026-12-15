import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import { TLS_FINGERPRINT_PRESETS } from '../src/shared/tls';
import type { CertificatePinRule, TlsFingerprintConfig } from '../src/shared/types';
import { computePeerCertFingerprints, createPinnedCheckServerIdentity } from './tlsPinning';
import { runLiveTlsFingerprintProbe } from './tlsProbe';

const execFileAsync = promisify(execFile);

describe('Live OpenSSL TLS Probe & Certificate Pinning Enforcement', () => {
  it('negotiates a selected TLS 1.2 ECDSA cipher suite and reports real SPKI & Cert SHA-256 digests', async () => {
    const config: TlsFingerprintConfig = {
      ...TLS_FINGERPRINT_PRESETS[1].config,
      enabled: true,
      preset: 'custom',
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.2',
      ciphers: 'ECDHE-ECDSA-AES128-GCM-SHA256',
      certificatePins: [],
    };
    const res = await runLiveTlsFingerprintProbe(config);
    assert.equal(res.ok, true, res.error);
    assert.equal(res.authorized, true);
    assert.equal(res.negotiatedProtocol, 'TLSv1.2');
    assert.equal(res.negotiatedCipher, 'ECDHE-ECDSA-AES128-GCM-SHA256');
    assert.ok(res.peerSpkiSha256?.startsWith('sha256/'));
    assert.ok(res.peerCertSha256 && res.peerCertSha256.includes(':'));
    assert.equal(res.pinEvaluation?.status, 'no-pin');
  });

  it('aborts the live TLS handshake when an enforced localhost pin mismatches and allows report-only mismatches', async () => {
    const mismatchedPin: CertificatePinRule = {
      id: 'pin-mismatch-test',
      hostPattern: 'localhost',
      pinType: 'spki-sha256',
      hashes: ['sha256/47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='],
      mode: 'enforce',
      enabled: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const enforcedRes = await runLiveTlsFingerprintProbe({
      ...TLS_FINGERPRINT_PRESETS[1].config,
      certificatePins: [mismatchedPin],
    });
    assert.equal(enforcedRes.ok, false);
    assert.equal(enforcedRes.authorized, false);
    assert.equal(enforcedRes.pinEvaluation?.status, 'mismatch-enforced');
    assert.ok(enforcedRes.error?.includes('Certificate pin mismatch'));
    assert.ok(enforcedRes.peerSpkiSha256?.startsWith('sha256/'));

    const reportOnlyRes = await runLiveTlsFingerprintProbe({
      ...TLS_FINGERPRINT_PRESETS[1].config,
      certificatePins: [{ ...mismatchedPin, mode: 'report-only' }],
    });
    assert.equal(reportOnlyRes.ok, true, reportOnlyRes.error);
    assert.equal(reportOnlyRes.authorized, true);
    assert.equal(reportOnlyRes.pinEvaluation?.status, 'mismatch-report-only');
  });

  it('passes real checkServerIdentity verification when peer SPKI SHA-256 matches configured pin', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-pin-match-'));
    let server: tls.Server | null = null;
    try {
      const keyPath = path.join(tmpDir, 'key.pem');
      const certPath = path.join(tmpDir, 'cert.pem');
      await execFileAsync('openssl', [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-nodes',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1',
      ]);
      const key = fs.readFileSync(keyPath, 'utf8');
      const certPem = fs.readFileSync(certPath, 'utf8');

      // Extract exact SPKI SHA-256 from generated cert via Node X509
      const certDer = Buffer.from(
        certPem.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/g, ''),
        'base64',
      );
      const fingerprints = computePeerCertFingerprints({ raw: certDer });
      assert.ok(fingerprints);

      const matchingPin: CertificatePinRule = {
        id: 'pin-exact-match',
        hostPattern: 'localhost',
        pinType: 'spki-sha256',
        hashes: [fingerprints.spkiSha256Base64],
        mode: 'enforce',
        enabled: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      };

      server = tls.createServer({ key, cert: certPem });
      await new Promise<void>((resolve, reject) => {
        server!.once('error', reject);
        server!.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');

      let evaluatedStatus: string | undefined;
      const authorized = await new Promise<boolean>((resolve, reject) => {
        const sock = tls.connect(
          {
            host: '127.0.0.1',
            port: addr.port,
            servername: 'localhost',
            ca: [certPem],
            rejectUnauthorized: true,
            checkServerIdentity: createPinnedCheckServerIdentity([matchingPin], (ev) => {
              evaluatedStatus = ev.status;
            }),
          },
          () => {
            const ok = sock.authorized;
            sock.end();
            resolve(ok);
          },
        );
        sock.once('error', reject);
      });

      assert.equal(authorized, true);
      assert.equal(evaluatedStatus, 'matched');
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve())).catch(() => undefined);
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
