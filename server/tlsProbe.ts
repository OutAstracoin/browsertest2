import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { promisify } from 'node:util';
import {
  buildNodeTlsOptions,
  computeTlsFingerprintSummary,
  getActiveCertificatePins,
} from '../src/shared/tls';
import type {
  CertificatePinEvaluation,
  TlsFingerprintConfig,
  TlsProbeResult,
} from '../src/shared/types';
import {
  createPinnedCheckServerIdentity,
  type PeerCertificateFingerprints,
} from './tlsPinning';

export type { TlsProbeResult };

const execFileAsync = promisify(execFile);

/** An ephemeral localhost leaf certificate, trusted only by the loopback probe. */
export async function createProbeCertificate(): Promise<{ key: string; cert: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-tls-'));
  try {
    const configPath = path.join(tmpDir, 'request.cnf');
    const keyPath = path.join(tmpDir, 'key.pem');
    const certPath = path.join(tmpDir, 'cert.pem');
    // Avoid inheriting machine-specific CA extensions from openssl.cnf.
    fs.writeFileSync(configPath, `[req]
prompt = no
distinguished_name = subject
x509_extensions = server
[subject]
CN = localhost
[server]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = DNS:localhost,IP:127.0.0.1
`);
    await execFileAsync('openssl', [
      'req', '-config', configPath, '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
      '-keyout', keyPath, '-out', certPath, '-days', '1', '-nodes',
    ], { timeout: 10000, windowsHide: true });
    return { key: fs.readFileSync(keyPath, 'utf8'), cert: fs.readFileSync(certPath, 'utf8') };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function runLiveTlsFingerprintProbe(config: TlsFingerprintConfig): Promise<TlsProbeResult> {
  const summary = computeTlsFingerprintSummary(config);
  const clientOpts = buildNodeTlsOptions(config);
  const activePins = getActiveCertificatePins(config);

  let server: tls.Server | null = null;
  let lastPinEvaluation: CertificatePinEvaluation | null = null;
  let lastPeerInfo: PeerCertificateFingerprints | null = null;

  try {
    const { key, cert } = await createProbeCertificate();

    server = tls.createServer({
      key,
      cert,
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      ALPNProtocols: ['h2', 'http/1.1'],
      // Ensure server supports modern ECDSA + RSA ciphers for verification
      ciphers: 'TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:HIGH:!aNULL:!MD5',
    });

    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject);
      server!.listen(0, '127.0.0.1', () => resolve());
    });

    const address = server.address();
    if (!address || typeof address !== 'object') {
      throw new Error('Failed to bind local TLS probe server');
    }

    const checkServerIdentity = createPinnedCheckServerIdentity(activePins, (evaluation, peer) => {
      lastPinEvaluation = evaluation;
      lastPeerInfo = peer;
    });

    const handshake = await new Promise<{
      protocol: string | null;
      cipherName: string | null;
      standardName: string | null;
      alpnProtocol: string | false | null;
      ephemeralKeyInfo: string | null;
      authorized: boolean;
    }>((resolve, reject) => {
      const socket = tls.connect(
        {
          host: '127.0.0.1',
          port: address.port,
          servername: 'localhost',
          ca: [cert],
          rejectUnauthorized: true,
          checkServerIdentity,
          minVersion: clientOpts.minVersion,
          maxVersion: clientOpts.maxVersion,
          ciphers: clientOpts.ciphers,
          ecdhCurve: clientOpts.ecdhCurve,
          sigalgs: clientOpts.sigalgs,
          ALPNProtocols: clientOpts.ALPNProtocols,
        },
        () => {
          const cipher = socket.getCipher();
          const eph = socket.getEphemeralKeyInfo() as { type?: string; name?: string; size?: number } | null;
          const result = {
            protocol: socket.getProtocol(),
            cipherName: cipher?.name || null,
            standardName: cipher?.standardName || null,
            alpnProtocol: socket.alpnProtocol || null,
            ephemeralKeyInfo: eph?.type ? `${eph.type}${eph.name ? ` (${eph.name})` : eph.size ? ` (${eph.size}-bit)` : ''}` : null,
            authorized: socket.authorized,
          };
          socket.end();
          resolve(result);
        },
      );
      socket.setTimeout(3500, () => {
        socket.destroy();
        reject(new Error('TLS handshake probe timed out'));
      });
      socket.on('error', (err) => {
        reject(err);
      });
    });

    const peerSnapshot = lastPeerInfo as PeerCertificateFingerprints | null;
    return {
      ok: true,
      preset: config.preset,
      enabled: config.enabled,
      negotiatedProtocol: handshake.protocol,
      negotiatedCipher: handshake.cipherName,
      standardCipherName: handshake.standardName,
      alpnProtocol: handshake.alpnProtocol,
      ephemeralKeyInfo: handshake.ephemeralKeyInfo,
      authorized: handshake.authorized,
      ja3String: summary.ja3String,
      ja3Hash: summary.ja3Hash,
      ja4String: summary.ja4String,
      peerCertSha256: peerSnapshot?.certSha256Hex || null,
      peerSpkiSha256: peerSnapshot?.spkiSha256Base64 || null,
      peerSubject: peerSnapshot?.subject || null,
      pinEvaluation: lastPinEvaluation,
      testedAt: new Date().toISOString(),
    };
  } catch (err) {
    const peerSnapshot = lastPeerInfo as PeerCertificateFingerprints | null;
    return {
      ok: false,
      preset: config.preset,
      enabled: config.enabled,
      negotiatedProtocol: null,
      negotiatedCipher: null,
      standardCipherName: null,
      alpnProtocol: null,
      ephemeralKeyInfo: null,
      authorized: false,
      ja3String: summary.ja3String,
      ja3Hash: summary.ja3Hash,
      ja4String: summary.ja4String,
      peerCertSha256: peerSnapshot?.certSha256Hex || null,
      peerSpkiSha256: peerSnapshot?.spkiSha256Base64 || null,
      peerSubject: peerSnapshot?.subject || null,
      pinEvaluation: lastPinEvaluation,
      testedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'TLS probe failed',
    };
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve())).catch(() => undefined);
    }
  }
}

