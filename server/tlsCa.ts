import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';

export interface LeafCertificatePair {
  hostname: string;
  keyPem: string;
  certPem: string;
  fingerprintSha256: string;
  validTo: string;
  issuedAt: number;
}

export interface LocalCaMetadata {
  commonName: string;
  fingerprintSha256: string;
  validFrom: string;
  validTo: string;
  certPath: string;
  cachedLeafHosts: string[];
}

const MAX_LEAF_CACHE = 256;
const STRICT_HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i;

export function normalizeCertHostname(rawHost: string): string | null {
  let clean = (rawHost || '').trim().toLowerCase();
  if (!clean) return null;
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  if (net.isIP(clean) !== 0) {
    return clean;
  }
  if (STRICT_HOSTNAME_RE.test(clean)) {
    return clean;
  }
  return null;
}

function runOpenSsl(args: string[]): void {
  execFileSync('openssl', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15_000,
  });
}

/**
 * Local X.509 v3 Certificate Authority that generates a persistent local Root CA
 * and dynamically signs per-host SAN leaf TLS certificates on the fly for explicit HTTPS MITM inspection.
 */
export class LocalCertificateAuthority {
  private readonly certsDir: string;
  private readonly caKeyPath: string;
  private readonly caCertPath: string;
  private caCertPem = '';
  private caMeta: Omit<LocalCaMetadata, 'cachedLeafHosts'> = {
    commonName: 'PrismQA Local Inspection Root CA',
    fingerprintSha256: '',
    validFrom: '',
    validTo: '',
    certPath: '',
  };
  private readonly leafCache = new Map<string, LeafCertificatePair>();

  constructor(certsDir = path.resolve(process.cwd(), 'data', 'certs')) {
    this.certsDir = path.resolve(certsDir);
    fs.mkdirSync(this.certsDir, { recursive: true });
    this.caKeyPath = path.join(this.certsDir, 'root-ca.key');
    this.caCertPath = path.join(this.certsDir, 'root-ca.pem');
    this.ensureRootCa();
  }

  private ensureRootCa(): void {
    const exists = fs.existsSync(this.caKeyPath) && fs.existsSync(this.caCertPath);
    if (!exists) {
      const tmpExt = path.join(os.tmpdir(), `prismqa-ca-ext-${process.pid}-${Date.now()}.cnf`);
      try {
        fs.writeFileSync(
          tmpExt,
          [
            '[req]',
            'distinguished_name = req_distinguished_name',
            'x509_extensions = v3_ca',
            'prompt = no',
            '[req_distinguished_name]',
            'C = US',
            'O = PrismQA Workbench',
            'CN = PrismQA Local Inspection Root CA',
            '[v3_ca]',
            'subjectKeyIdentifier = hash',
            'authorityKeyIdentifier = keyid:always,issuer',
            'basicConstraints = critical, CA:true, pathlen:0',
            'keyUsage = critical, digitalSignature, cRLSign, keyCertSign',
          ].join('\n'),
          'utf8',
        );

        runOpenSsl(['genrsa', '-out', this.caKeyPath, '2048']);
        fs.chmodSync(this.caKeyPath, 0o600);
        runOpenSsl([
          'req',
          '-x509',
          '-new',
          '-nodes',
          '-key',
          this.caKeyPath,
          '-sha256',
          '-days',
          '3650',
          '-config',
          tmpExt,
          '-out',
          this.caCertPath,
        ]);
      } finally {
        try {
          if (fs.existsSync(tmpExt)) fs.unlinkSync(tmpExt);
        } catch {
          // Ignore temp cleanup error
        }
      }
    }

    this.caCertPem = fs.readFileSync(this.caCertPath, 'utf8');
    const x509 = new crypto.X509Certificate(this.caCertPem);
    this.caMeta = {
      commonName: 'PrismQA Local Inspection Root CA',
      fingerprintSha256: x509.fingerprint256,
      validFrom: x509.validFrom,
      validTo: x509.validTo,
      certPath: this.caCertPath,
    };
  }

  public getRootCaPem(): string {
    return this.caCertPem;
  }

  public getMetadata(): LocalCaMetadata {
    return {
      ...this.caMeta,
      cachedLeafHosts: Array.from(this.leafCache.keys()),
    };
  }

  /**
   * Generates or returns a cached leaf TLS key + X.509 v3 SAN certificate signed by the local Root CA.
   */
  public getLeafCertificate(rawHost: string): LeafCertificatePair {
    const host = normalizeCertHostname(rawHost);
    if (!host) {
      throw new Error(`Invalid certificate hostname: "${rawHost}"`);
    }

    const existing = this.leafCache.get(host);
    if (existing) {
      // Refresh LRU ordering
      this.leafCache.delete(host);
      this.leafCache.set(host, existing);
      return existing;
    }

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-leaf-'));
    const keyPath = path.join(workDir, 'leaf.key');
    const csrPath = path.join(workDir, 'leaf.csr');
    const certPath = path.join(workDir, 'leaf.pem');
    const extPath = path.join(workDir, 'leaf.ext');
    const serialPath = path.join(workDir, 'serial.srl');

    try {
      const ipVersion = net.isIP(host);
      const sanLine = ipVersion !== 0 ? `IP:${host}` : `DNS:${host}`;
      const cn = host.length > 64 ? host.slice(0, 64) : host;

      fs.writeFileSync(
        extPath,
        [
          'basicConstraints = critical, CA:FALSE',
          'keyUsage = critical, digitalSignature, keyEncipherment',
          'extendedKeyUsage = serverAuth, clientAuth',
          `subjectAltName = ${sanLine}`,
        ].join('\n'),
        'utf8',
      );

      runOpenSsl(['genrsa', '-out', keyPath, '2048']);
      runOpenSsl(['req', '-new', '-key', keyPath, '-subj', `/CN=${cn}/O=PrismQA Dynamic Leaf`, '-out', csrPath]);
      runOpenSsl([
        'x509',
        '-req',
        '-in',
        csrPath,
        '-CA',
        this.caCertPath,
        '-CAkey',
        this.caKeyPath,
        '-CAcreateserial',
        '-CAserial',
        serialPath,
        '-out',
        certPath,
        '-days',
        '365',
        '-sha256',
        '-extfile',
        extPath,
      ]);

      const keyPem = fs.readFileSync(keyPath, 'utf8');
      const certPem = fs.readFileSync(certPath, 'utf8');
      const x509 = new crypto.X509Certificate(certPem);

      const pair: LeafCertificatePair = {
        hostname: host,
        keyPem,
        certPem,
        fingerprintSha256: x509.fingerprint256,
        validTo: x509.validTo,
        issuedAt: Date.now(),
      };

      if (this.leafCache.size >= MAX_LEAF_CACHE) {
        const oldest = this.leafCache.keys().next().value;
        if (oldest) this.leafCache.delete(oldest);
      }
      this.leafCache.set(host, pair);
      return pair;
    } finally {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  public createSecureContextForHost(rawHost: string): tls.SecureContext {
    const leaf = this.getLeafCertificate(rawHost);
    return tls.createSecureContext({
      key: leaf.keyPem,
      cert: `${leaf.certPem}\n${this.caCertPem}`,
    });
  }
}
