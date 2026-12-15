import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  KeyRound,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  TLS_CIPHER_BY_NAME,
  TLS_CIPHER_CATALOG,
  TLS_FINGERPRINT_PRESETS,
  computeTlsFingerprintSummary,
  getQuickCipherSelection,
  moveCipherInList,
  parseAndValidatePinHashes,
  parseCipherList,
  toggleCipherInList,
  validatePinHostPattern,
} from '../shared/tls';
import type {
  CertificatePinMode,
  CertificatePinRule,
  CertificatePinType,
  TlsFingerprintConfig,
  TlsPresetId,
  TlsProbeResult,
} from '../shared/types';

interface TlsCipherPinningSectionProps {
  tlsConfig: TlsFingerprintConfig;
  onUpdateTlsConfig: (patch: Partial<TlsFingerprintConfig>) => void;
  onProbeTls?: (config: TlsFingerprintConfig) => Promise<TlsProbeResult>;
}

type CipherCatalogFilter = 'all' | 'TLSv1.3' | 'TLSv1.2' | 'recommended' | 'legacy';

export const TlsCipherPinningSection: React.FC<TlsCipherPinningSectionProps> = ({
  tlsConfig,
  onUpdateTlsConfig,
  onProbeTls,
}) => {
  const [cipherFilter, setCipherFilter] = useState<CipherCatalogFilter>('all');
  const [cipherSearch, setCipherSearch] = useState('');

  // Certificate Pinning form state
  const [pinHost, setPinHost] = useState('');
  const [pinType, setPinType] = useState<CertificatePinType>('spki-sha256');
  const [pinMode, setPinMode] = useState<CertificatePinMode>('enforce');
  const [pinHashesInput, setPinHashesInput] = useState('');
  const [pinNote, setPinNote] = useState('');
  const [pinFormError, setPinFormError] = useState<string | null>(null);
  const [copiedDigest, setCopiedDigest] = useState<string | null>(null);

  // Live probe state
  const [tlsProbeResult, setTlsProbeResult] = useState<TlsProbeResult | null>(null);
  const [tlsProbeLoading, setTlsProbeLoading] = useState(false);

  const tlsSummary = useMemo(() => computeTlsFingerprintSummary(tlsConfig), [tlsConfig]);
  const selectedCiphers = useMemo(() => parseCipherList(tlsConfig.ciphers), [tlsConfig.ciphers]);
  const selectedCipherSet = useMemo(() => new Set(selectedCiphers), [selectedCiphers]);
  const pins = useMemo(() => tlsConfig.certificatePins || [], [tlsConfig.certificatePins]);
  const activePinCount = useMemo(() => pins.filter((p) => p.enabled).length, [pins]);

  const hasTls13Selected = useMemo(
    () => selectedCiphers.some((name) => TLS_CIPHER_BY_NAME[name]?.protocol === 'TLSv1.3'),
    [selectedCiphers],
  );
  const hasTls12Selected = useMemo(
    () => selectedCiphers.some((name) => TLS_CIPHER_BY_NAME[name]?.protocol === 'TLSv1.2'),
    [selectedCiphers],
  );

  const filteredCatalog = useMemo(() => {
    const q = cipherSearch.trim().toLowerCase();
    return TLS_CIPHER_CATALOG.filter((suite) => {
      if (cipherFilter === 'TLSv1.3' && suite.protocol !== 'TLSv1.3') return false;
      if (cipherFilter === 'TLSv1.2' && suite.protocol !== 'TLSv1.2') return false;
      if (cipherFilter === 'recommended' && suite.strength !== 'recommended') return false;
      if (cipherFilter === 'legacy' && suite.strength !== 'legacy') return false;
      if (!q) return true;
      return (
        suite.name.toLowerCase().includes(q) ||
        suite.ianaName.toLowerCase().includes(q) ||
        suite.hexCode.toLowerCase().includes(q) ||
        suite.encryption.toLowerCase().includes(q) ||
        suite.keyExchange.toLowerCase().includes(q)
      );
    });
  }, [cipherFilter, cipherSearch]);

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

  const handleAddPin = (e: React.FormEvent) => {
    e.preventDefault();
    const hostCheck = validatePinHostPattern(pinHost);
    if (!hostCheck.valid) {
      setPinFormError(hostCheck.error || 'Invalid host pattern.');
      return;
    }
    const hashCheck = parseAndValidatePinHashes(pinHashesInput, pinType);
    if (!hashCheck.valid) {
      setPinFormError(hashCheck.errors[0] || 'Invalid SHA-256 pin hash.');
      return;
    }

    const nextRule: CertificatePinRule = {
      id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      hostPattern: hostCheck.normalized,
      pinType,
      hashes: hashCheck.hashes,
      mode: pinMode,
      enabled: true,
      note: pinNote.trim() ? pinNote.trim().slice(0, 160) : undefined,
      createdAt: new Date().toISOString(),
    };

    onUpdateTlsConfig({
      certificatePins: [...pins, nextRule],
    });
    setPinHost('');
    setPinHashesInput('');
    setPinNote('');
    setPinFormError(null);
  };

  const handleTogglePinEnabled = (ruleId: string) => {
    onUpdateTlsConfig({
      certificatePins: pins.map((rule) => (rule.id === ruleId ? { ...rule, enabled: !rule.enabled } : rule)),
    });
  };

  const handleTogglePinMode = (ruleId: string) => {
    onUpdateTlsConfig({
      certificatePins: pins.map((rule) =>
        rule.id === ruleId
          ? { ...rule, mode: rule.mode === 'enforce' ? 'report-only' : 'enforce' }
          : rule,
      ),
    });
  };

  const handleDeletePin = (ruleId: string) => {
    onUpdateTlsConfig({
      certificatePins: pins.filter((rule) => rule.id !== ruleId),
    });
  };

  const handleCopyDigest = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedDigest(value);
      setTimeout(() => setCopiedDigest((curr) => (curr === value ? null : curr)), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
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

  const strengthBadgeClass = (strength: 'recommended' | 'compatible' | 'legacy') => {
    if (strength === 'recommended') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500';
    if (strength === 'compatible') return 'border-sky-500/40 bg-sky-500/10 text-sky-400';
    return 'border-amber-500/40 bg-amber-500/10 text-amber-500';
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
      <div className="border border-[var(--border)] bg-[var(--surface-deep)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)] font-mono">
              Granular Cipher Suite Selection &amp; Preference Order
            </h3>
            <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
              Toggle suites from the OpenSSL/IANA catalog and reorder priority to shape ClientHello negotiation and JA3/JA4 signatures.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="cipher-quick-tls13"
              onClick={() => handleQuickCipherPreset('tls13-only')}
              className="px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)]"
            >
              TLS 1.3 Only
            </button>
            <button
              type="button"
              data-testid="cipher-quick-modern"
              onClick={() => handleQuickCipherPreset('modern-aead')}
              className="px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)]"
            >
              Modern AEAD
            </button>
            <button
              type="button"
              data-testid="cipher-quick-tls12"
              onClick={() => handleQuickCipherPreset('tls12-aead')}
              className="px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)]"
            >
              TLS 1.2 AEAD
            </button>
          </div>
        </div>

        {selectedCiphers.length === 0 && (
          <div className="flex items-center gap-2 border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] font-mono text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>No cipher suites selected. OpenSSL will fall back to runtime defaults until at least one suite is enabled.</span>
          </div>
        )}

        {selectedCiphers.length > 0 && !hasTls13Selected && hasTls12Selected && tlsConfig.maxVersion === 'TLSv1.3' && (
          <div className="flex items-center gap-2 border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-[11px] font-mono text-sky-400">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Only TLS 1.2 suites are selected while Max TLS Version is TLS 1.3. Set Max TLS Version to TLS 1.2 to force TLS 1.2 cipher negotiation.</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Ordered Active Suites */}
          <div className="border border-[var(--border)] bg-[var(--surface)] flex flex-col">
            <div className="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold uppercase text-[var(--ink)]">
                Active ClientHello Order
              </span>
              <span data-testid="selected-cipher-count" className="font-mono text-[10px] text-[var(--accent)] tabular-nums">
                {selectedCiphers.length} SUITES
              </span>
            </div>
            <div
              data-testid="selected-cipher-list"
              className="divide-y divide-[var(--border)] max-h-[280px] overflow-y-auto"
            >
              {selectedCiphers.length === 0 ? (
                <div className="p-4 text-xs text-[var(--ink-faint)] font-mono">
                  Select suites from the catalog on the right to build an explicit preference list.
                </div>
              ) : (
                selectedCiphers.map((cipherName, idx) => {
                  const info = TLS_CIPHER_BY_NAME[cipherName];
                  return (
                    <div
                      key={cipherName}
                      data-testid={`selected-cipher-${cipherName}`}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-[var(--surface-elevated)]"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-mono text-[10px] text-[var(--ink-faint)] w-5 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-medium text-[var(--ink)] truncate">
                            {cipherName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 font-mono text-[10px] text-[var(--ink-faint)]">
                            {info ? (
                              <>
                                <span>{info.hexCode}</span>
                                <span>·</span>
                                <span>{info.protocol}</span>
                                <span>·</span>
                                <span>{info.encryption}</span>
                              </>
                            ) : (
                              <span>Custom OpenSSL token</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Move ${cipherName} up`}
                          data-testid={`cipher-up-${cipherName}`}
                          disabled={idx === 0}
                          onClick={() => handleMoveCipher(cipherName, 'up')}
                          className="p-1 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-30"
                        >
                          <ArrowUp className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${cipherName} down`}
                          data-testid={`cipher-down-${cipherName}`}
                          disabled={idx === selectedCiphers.length - 1}
                          onClick={() => handleMoveCipher(cipherName, 'down')}
                          className="p-1 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-30"
                        >
                          <ArrowDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${cipherName}`}
                          data-testid={`cipher-remove-${cipherName}`}
                          onClick={() => handleToggleCipher(cipherName)}
                          className="p-1 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-red-400 hover:border-red-500/40"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Catalog Browser */}
          <div className="border border-[var(--border)] bg-[var(--surface)] flex flex-col">
            <div className="px-3 py-2 border-b border-[var(--border)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono text-[11px] font-semibold uppercase text-[var(--ink)]">
                  OpenSSL / IANA Cipher Catalog
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {(['all', 'TLSv1.3', 'TLSv1.2', 'recommended', 'legacy'] as CipherCatalogFilter[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      data-testid={`cipher-filter-${tab}`}
                      onClick={() => setCipherFilter(tab)}
                      className={`px-1.5 py-0.5 font-mono text-[10px] uppercase border ${
                        cipherFilter === tab
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                          : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {tab === 'all' ? 'All' : tab === 'recommended' ? 'Modern' : tab === 'legacy' ? 'Legacy' : tab}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--ink-faint)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Filter cipher suites"
                  data-testid="cipher-catalog-search"
                  value={cipherSearch}
                  onChange={(e) => setCipherSearch(e.target.value)}
                  placeholder="Search cipher name, IANA code (0x1301), or ChaCha20..."
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] pl-8 pr-2.5 py-1 text-xs font-mono"
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--border)] max-h-[232px] overflow-y-auto">
              {filteredCatalog.length === 0 ? (
                <div className="p-4 text-xs font-mono text-[var(--ink-faint)]">
                  No cipher suites match the current filter.
                </div>
              ) : (
                filteredCatalog.map((suite) => {
                  const isSelected = selectedCipherSet.has(suite.name);
                  return (
                    <label
                      key={suite.name}
                      className={`px-3 py-2 flex items-start gap-2.5 cursor-pointer hover:bg-[var(--surface-elevated)] ${
                        isSelected ? 'bg-[var(--accent)]/5' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        data-testid={`cipher-toggle-${suite.name}`}
                        checked={isSelected}
                        onChange={() => handleToggleCipher(suite.name)}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-mono text-[11px] font-medium text-[var(--ink)] break-all">
                            {suite.name}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 border font-mono text-[9px] uppercase ${strengthBadgeClass(
                              suite.strength,
                            )}`}
                          >
                            {suite.strength}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-faint)] mt-0.5">
                          {suite.hexCode} · {suite.protocol} · {suite.keyExchange} · {suite.encryption}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Raw OpenSSL String Sync */}
        <div>
          <label htmlFor="tls-ciphers" className="block text-[11px] font-mono text-[var(--ink-muted)] mb-1">
            OpenSSL Cipher String (Synced Colon-Separated Specification)
          </label>
          <input
            id="tls-ciphers"
            data-testid="tls-ciphers-input"
            type="text"
            value={tlsConfig.ciphers}
            onChange={(e) => onUpdateTlsConfig({ preset: 'custom', ciphers: e.target.value })}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
          />
        </div>
      </div>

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
      <div className="border border-[var(--border-strong)] bg-[var(--surface-deep)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)] font-mono">
                Certificate Pinning Rules (SPKI &amp; Leaf SHA-256)
              </h3>
              <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                Enforced on top of standard CA &amp; hostname verification via Node <code className="font-mono">checkServerIdentity</code> for Middleman Proxy HTTPS requests and live loopback probes.
              </p>
            </div>
          </div>
          <span
            data-testid="active-pin-count"
            className="px-2 py-1 border border-[var(--border)] bg-[var(--surface)] font-mono text-[10px] uppercase text-[var(--ink-muted)] tabular-nums"
          >
            {activePinCount} Active · {pins.length} Configured
          </span>
        </div>

        {/* Add Certificate Pin Form */}
        <form data-testid="add-pin-form" onSubmit={handleAddPin} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="pin-host-input" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
                Host Pattern (Exact or Wildcard)
              </label>
              <input
                id="pin-host-input"
                data-testid="pin-host-input"
                type="text"
                value={pinHost}
                onChange={(e) => {
                  setPinHost(e.target.value);
                  if (pinFormError) setPinFormError(null);
                }}
                placeholder="localhost or *.api.example.com"
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="pin-type-select" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
                Pin Digest Type
              </label>
              <select
                id="pin-type-select"
                data-testid="pin-type-select"
                value={pinType}
                onChange={(e) => {
                  setPinType(e.target.value as CertificatePinType);
                  if (pinFormError) setPinFormError(null);
                }}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              >
                <option value="spki-sha256">SPKI SHA-256 (Public Key Pin)</option>
                <option value="cert-sha256">Leaf Cert SHA-256 (DER Fingerprint)</option>
              </select>
            </div>

            <div>
              <label htmlFor="pin-mode-select" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
                Mismatch Action
              </label>
              <select
                id="pin-mode-select"
                data-testid="pin-mode-select"
                value={pinMode}
                onChange={(e) => setPinMode(e.target.value as CertificatePinMode)}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              >
                <option value="enforce">Enforce (Abort TLS Handshake)</option>
                <option value="report-only">Report Only (Log Mismatch)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label htmlFor="pin-hashes-input" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
                SHA-256 Pin Hash(es) — Primary &amp; Optional Backup Pins (comma or newline separated)
              </label>
              <textarea
                id="pin-hashes-input"
                data-testid="pin-hashes-input"
                rows={2}
                value={pinHashesInput}
                onChange={(e) => {
                  setPinHashesInput(e.target.value);
                  if (pinFormError) setPinFormError(null);
                }}
                placeholder={
                  pinType === 'spki-sha256'
                    ? 'sha256/47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU= (or 64-char hex)'
                    : 'AA:BB:CC:... (64-char hex with or without colons)'
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>

            <div className="flex flex-col justify-between gap-2">
              <div>
                <label htmlFor="pin-note-input" className="block text-[11px] font-medium text-[var(--ink-muted)] mb-1">
                  Note (optional)
                </label>
                <input
                  id="pin-note-input"
                  data-testid="pin-note-input"
                  type="text"
                  value={pinNote}
                  onChange={(e) => setPinNote(e.target.value)}
                  placeholder="Primary + rotation backup"
                  className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                data-testid="add-pin-btn"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-[var(--accent)] bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 font-mono text-xs uppercase font-semibold text-[var(--accent)]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Certificate Pin</span>
              </button>
            </div>
          </div>

          {pinFormError && (
            <div
              role="alert"
              data-testid="pin-form-error"
              className="flex items-center gap-2 border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-mono text-red-400"
            >
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{pinFormError}</span>
            </div>
          )}
        </form>

        {/* Configured Pin Rules List */}
        <div data-testid="certificate-pin-list" className="border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          {pins.length === 0 ? (
            <div className="p-4 text-xs font-mono text-[var(--ink-faint)]">
              No certificate pins configured for this profile. Add a rule above (for example, host <code className="text-[var(--ink-muted)]">localhost</code>) and click <strong className="text-[var(--ink-muted)]">Run Live TLS Probe</strong> to verify enforcement.
            </div>
          ) : (
            pins.map((rule) => (
              <div
                key={rule.id}
                data-testid={`pin-rule-${rule.id}`}
                className={`p-3 flex flex-wrap items-start justify-between gap-3 ${
                  rule.enabled ? '' : 'opacity-60'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      aria-label={`Enable certificate pin for ${rule.hostPattern}`}
                      data-testid={`pin-toggle-${rule.id}`}
                      checked={rule.enabled}
                      onChange={() => handleTogglePinEnabled(rule.id)}
                    />
                    <span className="font-mono text-xs font-bold text-[var(--ink)]">{rule.hostPattern}</span>
                    <span className="px-1.5 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                      {rule.pinType === 'spki-sha256' ? 'SPKI SHA-256' : 'CERT SHA-256'}
                    </span>
                    <button
                      type="button"
                      data-testid={`pin-mode-toggle-${rule.id}`}
                      onClick={() => handleTogglePinMode(rule.id)}
                      title="Click to toggle between Enforce and Report-Only mode"
                      className={`px-1.5 py-0.5 border font-mono text-[10px] uppercase ${
                        rule.mode === 'enforce'
                          ? 'border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                      }`}
                    >
                      {rule.mode === 'enforce' ? 'Enforce' : 'Report Only'}
                    </button>
                    <span className="font-mono text-[10px] text-[var(--ink-faint)]">
                      {rule.hashes.length} {rule.hashes.length === 1 ? 'pin' : 'pins'}
                    </span>
                  </div>
                  <div className="pl-6 space-y-0.5">
                    {rule.hashes.map((hash) => (
                      <div key={hash} className="font-mono text-[11px] text-[var(--ink-muted)] break-all">
                        {hash}
                      </div>
                    ))}
                    {rule.note && (
                      <div className="text-[11px] text-[var(--ink-faint)]">Note: {rule.note}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete certificate pin for ${rule.hostPattern}`}
                  data-testid={`pin-delete-${rule.id}`}
                  onClick={() => handleDeletePin(rule.id)}
                  className="p-1.5 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-red-400 hover:border-red-500/40"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Live Loopback TLS Probe Result */}
      {tlsProbeResult && (
        <div
          data-testid="tls-probe-result"
          className={`p-3.5 border font-mono text-xs space-y-2 ${
            tlsProbeResult.ok
              ? tlsProbeResult.pinEvaluation?.status === 'mismatch-report-only'
                ? 'border-amber-500/40 bg-amber-500/10 text-[var(--ink)]'
                : 'border-emerald-500/40 bg-emerald-500/5 text-[var(--ink)]'
              : 'border-red-500/40 bg-red-500/10 text-red-400'
          }`}
        >
          {tlsProbeResult.ok ? (
            <>
              <div className="font-bold text-emerald-500">
                Loopback TLS Handshake Verified · {tlsProbeResult.negotiatedProtocol} · Authorized:{' '}
                {String(tlsProbeResult.authorized)}
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">
                Cipher: {tlsProbeResult.negotiatedCipher} ({tlsProbeResult.standardCipherName}) · ALPN:{' '}
                {tlsProbeResult.alpnProtocol || 'none'} · Key Exchange:{' '}
                {tlsProbeResult.ephemeralKeyInfo || 'TLS 1.3 default'}
              </div>
            </>
          ) : (
            <div className="font-bold">TLS Probe Blocked / Error: {tlsProbeResult.error}</div>
          )}

          {tlsProbeResult.pinEvaluation && (
            <div
              data-testid="tls-probe-pin-status"
              className={`px-2.5 py-1.5 border text-[11px] ${
                tlsProbeResult.pinEvaluation.status === 'matched'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : tlsProbeResult.pinEvaluation.status === 'mismatch-enforced'
                    ? 'border-red-500/40 bg-red-500/15 text-red-300'
                    : tlsProbeResult.pinEvaluation.status === 'mismatch-report-only'
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)]'
              }`}
            >
              Pin Check [{tlsProbeResult.pinEvaluation.status.toUpperCase()}]: {tlsProbeResult.pinEvaluation.reason}
            </div>
          )}

          {(tlsProbeResult.peerSpkiSha256 || tlsProbeResult.peerCertSha256) && (
            <div className="pt-1 border-t border-[var(--border)] space-y-1.5 text-[11px] text-[var(--ink-muted)]">
              {tlsProbeResult.peerSpkiSha256 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="break-all">
                    <strong className="text-[var(--ink)]">Peer SPKI SHA-256:</strong> {tlsProbeResult.peerSpkiSha256}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyDigest(tlsProbeResult.peerSpkiSha256!)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 border border-[var(--border)] bg-[var(--surface)] text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    {copiedDigest === tlsProbeResult.peerSpkiSha256 ? (
                      <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{copiedDigest === tlsProbeResult.peerSpkiSha256 ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
              {tlsProbeResult.peerCertSha256 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="break-all">
                    <strong className="text-[var(--ink)]">Peer Cert SHA-256:</strong> {tlsProbeResult.peerCertSha256}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyDigest(tlsProbeResult.peerCertSha256!)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 border border-[var(--border)] bg-[var(--surface)] text-[10px] text-[var(--ink)] hover:border-[var(--accent)]"
                  >
                    {copiedDigest === tlsProbeResult.peerCertSha256 ? (
                      <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{copiedDigest === tlsProbeResult.peerCertSha256 ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <p className="text-[11px] font-mono text-[var(--ink-faint)]">
        Scope note: Applies OpenSSL ClientHello cipher ordering and SPKI/leaf certificate pinning to Middleman Proxy HTTPS forwarding and live loopback probes (remember to click Apply Profile Settings to persist changes to the encrypted vault). Chromium&apos;s native BoringSSL stack still handles direct CONNECT tunnels.
      </p>
    </section>
  );
};
