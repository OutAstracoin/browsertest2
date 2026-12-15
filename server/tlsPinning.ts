import crypto from 'node:crypto';
import tls from 'node:tls';
import { evaluateCertificatePins, formatColonSha256Hex } from '../src/shared/tls';
import type { CertificatePinEvaluation, CertificatePinRule } from '../src/shared/types';

export interface PeerCertificateFingerprints {
  certSha256Hex: string;
  spkiSha256Base64: string;
  subject: string;
  issuer: string;
}

export function computePeerCertFingerprints(
  cert: tls.PeerCertificate | { raw?: Buffer },
): PeerCertificateFingerprints | null {
  if (!cert || !Buffer.isBuffer(cert.raw) || cert.raw.length === 0) {
    return null;
  }
  const certHex = crypto.createHash('sha256').update(cert.raw).digest('hex');
  const x509 = new crypto.X509Certificate(cert.raw);
  const spkiDer = x509.publicKey.export({ type: 'spki', format: 'der' });
  const spkiBase64 = crypto.createHash('sha256').update(spkiDer).digest('base64');

  return {
    certSha256Hex: formatColonSha256Hex(certHex),
    spkiSha256Base64: `sha256/${spkiBase64}`,
    subject: x509.subject.replace(/\n/g, ', '),
    issuer: x509.issuer.replace(/\n/g, ', '),
  };
}

export function createPinnedCheckServerIdentity(
  pins: CertificatePinRule[],
  onEvaluated?: (evaluation: CertificatePinEvaluation, peer: PeerCertificateFingerprints | null) => void,
): (hostname: string, cert: tls.PeerCertificate) => Error | undefined {
  return (hostname: string, cert: tls.PeerCertificate): Error | undefined => {
    // Always enforce standard RFC 6125 hostname identity verification first
    const standardError = tls.checkServerIdentity(hostname, cert);
    if (standardError) {
      return standardError;
    }

    const peer = computePeerCertFingerprints(cert);
    if (!peer) {
      if (pins.some((p) => p.enabled && p.mode === 'enforce')) {
        const err = new Error(`Certificate pinning failed for ${hostname}: peer DER certificate unavailable.`);
        (err as NodeJS.ErrnoException).code = 'ERR_CERT_PIN_UNAVAILABLE';
        return err;
      }
      return undefined;
    }

    const evaluation = evaluateCertificatePins(hostname, peer, pins);
    onEvaluated?.(evaluation, peer);

    if (evaluation.enforcedFailure) {
      const err = new Error(evaluation.reason);
      (err as NodeJS.ErrnoException).code = 'ERR_CERT_PIN_MISMATCH';
      return err;
    }

    return undefined;
  };
}
