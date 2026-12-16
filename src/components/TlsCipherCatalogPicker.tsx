import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Search,
  X,
} from 'lucide-react';
import {
  TLS_CIPHER_BY_NAME,
  TLS_CIPHER_CATALOG,
} from '../shared/tls';

type CipherCatalogFilter = 'all' | 'TLSv1.3' | 'TLSv1.2' | 'recommended' | 'legacy';

interface TlsCipherCatalogPickerProps {
  ciphers: string;
  maxVersion: 'TLSv1.2' | 'TLSv1.3';
  selectedCiphers: string[];
  onToggleCipher: (cipherName: string) => void;
  onMoveCipher: (cipherName: string, direction: 'up' | 'down') => void;
  onQuickPreset: (mode: 'tls13-only' | 'modern-aead' | 'tls12-aead') => void;
  onChangeRawCiphers: (value: string) => void;
}

function strengthBadgeClass(strength: 'recommended' | 'compatible' | 'legacy'): string {
  if (strength === 'recommended') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500';
  if (strength === 'compatible') return 'border-sky-500/40 bg-sky-500/10 text-sky-400';
  return 'border-amber-500/40 bg-amber-500/10 text-amber-500';
}

export const TlsCipherCatalogPicker: React.FC<TlsCipherCatalogPickerProps> = ({
  ciphers,
  maxVersion,
  selectedCiphers,
  onToggleCipher,
  onMoveCipher,
  onQuickPreset,
  onChangeRawCiphers,
}) => {
  const [cipherFilter, setCipherFilter] = useState<CipherCatalogFilter>('all');
  const [cipherSearch, setCipherSearch] = useState('');

  const selectedCipherSet = useMemo(() => new Set(selectedCiphers), [selectedCiphers]);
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

  return (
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
            onClick={() => onQuickPreset('tls13-only')}
            className="px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)]"
          >
            TLS 1.3 Only
          </button>
          <button
            type="button"
            data-testid="cipher-quick-modern"
            onClick={() => onQuickPreset('modern-aead')}
            className="px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)]"
          >
            Modern AEAD
          </button>
          <button
            type="button"
            data-testid="cipher-quick-tls12"
            onClick={() => onQuickPreset('tls12-aead')}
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

      {selectedCiphers.length > 0 && !hasTls13Selected && hasTls12Selected && maxVersion === 'TLSv1.3' && (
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
                        onClick={() => onMoveCipher(cipherName, 'up')}
                        className="p-1 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${cipherName} down`}
                        data-testid={`cipher-down-${cipherName}`}
                        disabled={idx === selectedCiphers.length - 1}
                        onClick={() => onMoveCipher(cipherName, 'down')}
                        className="p-1 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${cipherName}`}
                        data-testid={`cipher-remove-${cipherName}`}
                        onClick={() => onToggleCipher(cipherName)}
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
                      onChange={() => onToggleCipher(suite.name)}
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
          value={ciphers}
          onChange={(e) => onChangeRawCiphers(e.target.value)}
          className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
        />
      </div>
    </div>
  );
};
