import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { TlsProbeResult } from '../shared/types';
import { copyTextToClipboard } from '../utils/clipboard';

interface TlsProbeResultCardProps {
  result: TlsProbeResult;
}

export const TlsProbeResultCard: React.FC<TlsProbeResultCardProps> = ({ result }) => {
  const [copiedDigest, setCopiedDigest] = useState<string | null>(null);

  const handleCopyDigest = async (value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedDigest(value);
      setTimeout(() => setCopiedDigest((curr) => (curr === value ? null : curr)), 1800);
    }
  };

  return (
    <div
      data-testid="tls-probe-result"
      className={`p-3.5 border font-mono text-xs space-y-2 ${
        result.ok
          ? result.pinEvaluation?.status === 'mismatch-report-only'
            ? 'border-amber-500/40 bg-amber-500/10 text-[var(--ink)]'
            : 'border-emerald-500/40 bg-emerald-500/5 text-[var(--ink)]'
          : 'border-red-500/40 bg-red-500/10 text-red-400'
      }`}
    >
      {result.ok ? (
        <>
          <div className="font-bold text-emerald-500">
            Loopback TLS Handshake Verified · {result.negotiatedProtocol} · Authorized:{' '}
            {String(result.authorized)}
          </div>
          <div className="text-[11px] text-[var(--ink-muted)]">
            Cipher: {result.negotiatedCipher} ({result.standardCipherName}) · ALPN:{' '}
            {result.alpnProtocol || 'none'} · Key Exchange:{' '}
            {result.ephemeralKeyInfo || 'TLS 1.3 default'}
          </div>
        </>
      ) : (
        <div className="font-bold">TLS Probe Blocked / Error: {result.error}</div>
      )}

      {result.pinEvaluation && (
        <div
          data-testid="tls-probe-pin-status"
          className={`px-2.5 py-1.5 border text-[11px] ${
            result.pinEvaluation.status === 'matched'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : result.pinEvaluation.status === 'mismatch-enforced'
                ? 'border-red-500/40 bg-red-500/15 text-red-300'
                : result.pinEvaluation.status === 'mismatch-report-only'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)]'
          }`}
        >
          Pin Check [{result.pinEvaluation.status.toUpperCase()}]: {result.pinEvaluation.reason}
        </div>
      )}

      {(result.peerSpkiSha256 || result.peerCertSha256) && (
        <div className="pt-1 border-t border-[var(--border)] space-y-1.5 text-[11px] text-[var(--ink-muted)]">
          {result.peerSpkiSha256 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">
                <strong className="text-[var(--ink)]">Peer SPKI SHA-256:</strong> {result.peerSpkiSha256}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyDigest(result.peerSpkiSha256!)}
                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[var(--border)] bg-[var(--surface)] text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                {copiedDigest === result.peerSpkiSha256 ? (
                  <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                )}
                <span>{copiedDigest === result.peerSpkiSha256 ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
          {result.peerCertSha256 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">
                <strong className="text-[var(--ink)]">Peer Cert SHA-256:</strong> {result.peerCertSha256}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyDigest(result.peerCertSha256!)}
                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[var(--border)] bg-[var(--surface)] text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                {copiedDigest === result.peerCertSha256 ? (
                  <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                )}
                <span>{copiedDigest === result.peerCertSha256 ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
