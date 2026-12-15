import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { promisify } from 'node:util';
import { buildNodeTlsOptions, computeTlsFingerprintSummary } from '../src/shared/tls';
import type { TlsFingerprintConfig } from '../src/shared/types';

const execFileAsync = promisify(execFile);

export interface TlsProbeResult {
  ok: boolean;
  preset: TlsFingerprintConfig['preset'];
  enabled: boolean;
  negotiatedProtocol: string | null;
  negotiatedCipher: string | null;
  standardCipherName: string | null;
  alpnProtocol: string | false | null;
  ephemeralKeyInfo: string | null;
  authorized: boolean;
  ja3String: string;
  ja3Hash: string;
  ja4String: string;
  testedAt: string;
  error?: string;
}

export async function runLiveTlsFingerprintProbe(config: TlsFingerprintConfig): Promise<TlsProbeResult> {
  const summary = computeTlsFingerprintSummary(config);
  const clientOpts = buildNodeTlsOptions(config);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-tls-'));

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
    const cert = fs.readFileSync(certPath, 'utf8');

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
      testedAt: new Date().toISOString(),
    };
  } catch (err) {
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
      testedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'TLS probe failed',
    };
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve())).catch(() => undefined);
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
