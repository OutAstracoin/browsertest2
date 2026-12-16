import React, { useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  TLS_FINGERPRINT_PRESETS,
  computeTlsFingerprintSummary,
  getQuickCipherSelection,
  moveCipherInList,
  parseCipherList,
  toggleCipherInList,
} from '../shared/tls';
import type {
  TlsFingerprintConfig,
  TlsPresetId,
  TlsProbeResult,
} from '../shared/types';
import { CertificatePinningCard } from './CertificatePinningCard';
import { TlsCipherCatalogPicker } from './TlsCipherCatalogPicker';
import { TlsProbeResultCard } from './TlsProbeResultCard';

interface TlsCipherPinningSectionProps {
  tlsConfig: TlsFingerprintConfig;
  onUpdateTlsConfig: (patch: Partial<TlsFingerprintConfig>) => void;
  onProbeTls?: (config: TlsFingerprintConfig) => Promise<TlsProbeResult>;
}

export const TlsCipherPinningSection: React.FC<TlsCipherPinningSectionProps> = ({
  tlsConfig,
  onUpdateTlsConfig,
  onProbeTls,
}) => {
  // Live probe state
  const [tlsProbeResult, setTlsProbeResult] = useState<TlsProbeResult | null>(null);
  const [tlsProbeLoading, setTlsProbeLoading] = useState(false);

  const tlsSummary = useMemo(() => computeTlsFingerprintSummary(tlsConfig), [tlsConfig]);
  const selectedCiphers = useMemo(() => parseCipherList(tlsConfig.ciphers), [tlsConfig.ciphers]);
  const pins = useMemo(() => tlsConfig.certificatePins || [], [tlsConfig.certificatePins]);

  const handleToggleCipher = (cipherName: string) => {
    const nextCiphers = toggleCipherInList(tlsConfig.ciphers, cipherName);
    onUpdateTlsConfig({ preset: 'custom', enabled: true, ciphers: nextCiphers });
  };

  const handleMoveCipher = (cipherName: string, direction: 'up' | 'down') => {
    const nextCiphers = moveCipherInList(tlsConfig.ciphers, cipherName, direction);
    onUpdateTlsConfig({ preset: 'custom', enabled: true, ciphers: nextCiphers });
  };

  const handleQuickCipherPreset = (mode: 'tls13-only' | 'modern-aead' | 'tls12-aead') => {
    const quick = getQuickCipherSelection(mode);
    onUpdateTlsConfig({
      preset: 'custom',
      enabled: true,
      ciphers: quick.ciphers,
      minVersion: quick.minVersion,
      maxVersion: quick.maxVersion,
    });
  };

  const handleRunTlsProbe = async () => {
    if (!onProbeTls) return;
    setTlsProbeLoading(true);
    try {
      const res = await onProbeTls(tlsConfig);
      setTlsProbeResult(res);
    } catch (err) {
      setTlsProbeResult({
        ok: false,
        preset: tlsConfig.preset,
        enabled: tlsConfig.enabled,
        negotiatedProtocol: null,
        negotiatedCipher: null,
        standardCipherName: null,
        alpnProtocol: null,
        ephemeralKeyInfo: null,
        authorized: false,
        ja3String: tlsSummary.ja3String,
        ja3Hash: tlsSummary.ja3Hash,
        ja4String: tlsSummary.ja4String,
        testedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'TLS probe failed',
      });
    } finally {
      setTlsProbeLoading(false);
    }
  };

  return (
    <section
      data-testid="tls-cipher-pinning-section"
      className="lg:col-span-2 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1 min-w-[260px]">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            JA3 / JA4 TLS Cipher Suites &amp; Certificate Pinning
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Select and order individual TLS 1.3 / TLS 1.2 cipher suites, configure ClientHello parameters, and enforce per-host SPKI or leaf certificate SHA-256 pins on outbound HTTPS proxy traffic.
          </p>
        </div>
        {onProbeTls && (
          <button
            type="button"
            data-testid="run-tls-probe-btn"
            disabled={tlsProbeLoading}
            onClick={() => void handleRunTlsProbe()}
            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs uppercase text-[var(--ink)] disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>{tlsProbeLoading ? 'Running TLS Probe...' : 'Run Live TLS Probe'}</span>
          </button>
        )}
      </div>

      {/* Global ClientHello Toggle & CA Enforcement Invariant */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface-deep)] px-3.5 py-2.5">
        <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink)] cursor-pointer">
          <input
            type="checkbox"
            data-testid="tls-fingerprint-enabled"
            checked={tlsConfig.enabled}
            onChange={(e) => onUpdateTlsConfig({ enabled: e.target.checked })}
          />
          <span>Enable Custom TLS ClientHello Cipher &amp; Curve Parameters on Proxy HTTPS Connections</span>
        </label>
        <span className="font-mono text-[10px] uppercase text-[var(--ink-faint)]">
          CA &amp; Hostname Verification Strictly Enforced (rejectUnauthorized: true)
        </span>
      </div>

      {/* Preset & Protocol Version Bounds */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="tls-preset-select" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
            Browser TLS Preset
          </label>
          <select
            id="tls-preset-select"
            data-testid="tls-preset-select"
            value={tlsConfig.preset}
            onChange={(e) => {
              const nextId = e.target.value as TlsPresetId;
              const presetDef = TLS_FINGERPRINT_PRESETS.find((p) => p.id === nextId);
              if (presetDef) {
                onUpdateTlsConfig({
                  ...presetDef.config,
                  certificatePins: pins,
                });
              } else {
                onUpdateTlsConfig({ preset: 'custom', enabled: true });
              }
            }}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
          >
            {TLS_FINGERPRINT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="custom">Custom OpenSSL Cipher / Curve Spec</option>
          </select>
        </div>

        <div>
          <label htmlFor="tls-min-version" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
            Min TLS Version
          </label>
          <select
            id="tls-min-version"
            data-testid="tls-min-version"
            value={tlsConfig.minVersion}
            onChange={(e) => {
              const nextMin = e.target.value as 'TLSv1.2' | 'TLSv1.3';
              onUpdateTlsConfig({
                preset: 'custom',
                minVersion: nextMin,
                maxVersion: nextMin === 'TLSv1.3' ? 'TLSv1.3' : tlsConfig.maxVersion,
              });
            }}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
          >
            <option value="TLSv1.2">TLS 1.2</option>
            <option value="TLSv1.3">TLS 1.3</option>
          </select>
        </div>

        <div>
          <label htmlFor="tls-max-version" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
            Max TLS Version
          </label>
          <select
            id="tls-max-version"
            data-testid="tls-max-version"
            value={tlsConfig.maxVersion}
            onChange={(e) => {
              const nextMax = e.target.value as 'TLSv1.2' | 'TLSv1.3';
              onUpdateTlsConfig({
                preset: 'custom',
                maxVersion: nextMax,
                minVersion: nextMax === 'TLSv1.2' ? 'TLSv1.2' : tlsConfig.minVersion,
              });
            }}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
          >
            <option value="TLSv1.3">TLS 1.3</option>
            <option value="TLSv1.2">TLS 1.2</option>
          </select>
        </div>
      </div>

      {/* Granular Cipher Suite Selector */}
      <TlsCipherCatalogPicker
        ciphers={tlsConfig.ciphers}
        maxVersion={tlsConfig.maxVersion}
        selectedCiphers={selectedCiphers}
        onToggleCipher={handleToggleCipher}
        onMoveCipher={handleMoveCipher}
        onQuickPreset={handleQuickCipherPreset}
        onChangeRawCiphers={(value) => onUpdateTlsConfig({ preset: 'custom', ciphers: value })}
      />

      {/* Curves, Signature Algorithms & ALPN */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="tls-curves" className="block text-xs text-[var(--ink-muted)] mb-1">
            ECDH Curves
          </label>
          <input
            id="tls-curves"
            type="text"
            value={tlsConfig.ecdhCurve}
            onChange={(e) => onUpdateTlsConfig({ preset: 'custom', ecdhCurve: e.target.value })}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>

        <div>
          <label htmlFor="tls-sigalgs" className="block text-xs text-[var(--ink-muted)] mb-1">
            Signature Algorithms
          </label>
          <input
            id="tls-sigalgs"
            type="text"
            value={tlsConfig.sigalgs}
            onChange={(e) => onUpdateTlsConfig({ preset: 'custom', sigalgs: e.target.value })}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>

        <div>
          <label htmlFor="tls-alpn" className="block text-xs text-[var(--ink-muted)] mb-1">
            ALPN Protocols (comma-separated)
          </label>
          <input
            id="tls-alpn"
            type="text"
            value={(tlsConfig.alpnProtocols || []).join(', ')}
            onChange={(e) =>
              onUpdateTlsConfig({
                preset: 'custom',
                alpnProtocols: e.target.value
                  .split(',')
                  .map((p) => p.trim())
                  .filter(Boolean),
              })
            }
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
      </div>

      {/* JA3 / JA4 Readout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-xs">
        <div>
          <div className="text-[10px] uppercase text-[var(--ink-faint)]">Simulated JA3 MD5 Hash</div>
          <div data-testid="tls-ja3-hash" className="text-sm font-bold text-[var(--accent)] tabular-nums mt-0.5">
            {tlsSummary.ja3Hash}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-[var(--ink-faint)]">Simulated JA4 Signature</div>
          <div data-testid="tls-ja4-string" className="text-sm font-bold text-[var(--ink)] tabular-nums mt-0.5">
            {tlsSummary.ja4String}
          </div>
        </div>
        <div className="md:col-span-2">
          <div className="text-[10px] uppercase text-[var(--ink-faint)]">JA3 ClientHello Tuple</div>
          <div className="text-[11px] text-[var(--ink-muted)] break-all mt-0.5">{tlsSummary.ja3String}</div>
        </div>
      </div>

      {/* Certificate Pinning Configuration */}
      <CertificatePinningCard
        pins={pins}
        onUpdatePins={(nextPins) => onUpdateTlsConfig({ certificatePins: nextPins })}
      />

      {/* Live Loopback TLS Probe Result */}
      {tlsProbeResult && <TlsProbeResultCard result={tlsProbeResult} />}

      <p className="text-[11px] font-mono text-[var(--ink-faint)]">
        Scope note: Applies OpenSSL ClientHello cipher ordering and SPKI/leaf certificate pinning to Middleman Proxy HTTPS forwarding and live loopback probes (remember to click Apply Profile Settings to persist changes to the encrypted vault). Chromium&apos;s native BoringSSL stack still handles direct CONNECT tunnels.
      </p>
    </section>
  );
};
