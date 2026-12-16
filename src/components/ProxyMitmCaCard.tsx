import React, { useState } from 'react';
import { Download, KeyRound, Network, ShieldCheck } from 'lucide-react';
import { workbenchApi } from '../services/workbenchApi';
import type { ProxyCaInfo, ProxyMitmConfig, WorkspaceSnapshot } from '../shared/types';

export interface ProxyMitmCaCardProps {
  proxyPort: number;
  mitmConfig: ProxyMitmConfig;
  caInfo: ProxyCaInfo | null;
  onUpdateMitmConfig: (cfg: ProxyMitmConfig) => Promise<{ workspace: WorkspaceSnapshot; caInfo: ProxyCaInfo }>;
  onCaInfoChange: (updater: (prev: ProxyCaInfo | null) => ProxyCaInfo | null) => void;
  onNotify: (msg: string) => void;
}

export const ProxyMitmCaCard: React.FC<ProxyMitmCaCardProps> = ({
  proxyPort,
  mitmConfig,
  caInfo,
  onUpdateMitmConfig,
  onCaInfoChange,
  onNotify,
}) => {
  const [probeHost, setProbeHost] = useState('api.example.test');
  const [probingLeaf, setProbingLeaf] = useState(false);
  const [lastLeaf, setLastLeaf] = useState<{
    hostname: string;
    fingerprintSha256: string;
    validTo: string;
  } | null>(null);
  const [updatingMitm, setUpdatingMitm] = useState(false);

  const handleToggleMitmField = async (patch: Partial<ProxyMitmConfig>) => {
    setUpdatingMitm(true);
    try {
      const nextCfg: ProxyMitmConfig = { ...mitmConfig, ...patch };
      const res = await onUpdateMitmConfig(nextCfg);
      onCaInfoChange(() => res.caInfo);
      onNotify(
        patch.mitmEnabled !== undefined
          ? `HTTPS MITM inspection ${patch.mitmEnabled ? 'enabled (dynamic local CA active)' : 'disabled (CONNECT tunnel passthrough)'}.`
          : 'Updated proxy data-plane protocol settings.',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update proxy MITM config.');
    } finally {
      setUpdatingMitm(false);
    }
  };

  const handleProbeLeaf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!probeHost.trim()) return;
    setProbingLeaf(true);
    try {
      const res = await workbenchApi.probeLeafCert(probeHost.trim());
      setLastLeaf({
        hostname: res.hostname,
        fingerprintSha256: res.fingerprintSha256,
        validTo: res.validTo,
      });
      onCaInfoChange((prev) => (prev ? { ...prev, cachedLeafHosts: res.cachedLeafHosts } : prev));
      onNotify(`Signed dynamic SAN leaf certificate for ${res.hostname}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to sign leaf certificate.');
    } finally {
      setProbingLeaf(false);
    }
  };

  return (
    <div className="bg-[var(--surface)] border-2 border-[var(--border-strong)] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Network className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            <h1 className="font-mono text-sm font-bold uppercase tracking-wider text-[var(--ink)]">
              Interception Proxy Data Plane &amp; Local TLS CA
            </h1>
            <span className="px-2 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
              127.0.0.1:{proxyPort || caInfo?.proxyPort || '—'} · HTTP/1.1 · HTTP/2 · WS/WSS
            </span>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            Streams captured requests asynchronously to the storage engine without blocking connections. Enable opt-in HTTPS MITM to sign dynamic per-host SAN leaf certificates with the local Root CA.
          </p>
        </div>

        <a
          href="/api/proxy/ca.pem"
          download="prismqa-root-ca.pem"
          data-testid="download-root-ca-btn"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase font-bold text-[var(--ink)] whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
          <span>Download Root CA (.pem)</span>
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Protocol & MITM Switches */}
        <div className="lg:col-span-5 border border-[var(--border)] bg-[var(--surface-deep)] p-3 space-y-2.5">
          <div className="font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
            Data-Plane Protocol Controls
          </div>
          <label className="flex items-center justify-between gap-3 py-1.5 border-b border-[var(--border)] cursor-pointer">
            <div>
              <div className="font-mono text-xs font-bold text-[var(--ink)]">
                Dynamic HTTPS MITM Inspection
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">
                Terminates CONNECT TLS using dynamic SAN leaf certs signed by the local Root CA.
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="toggle-mitm-enabled"
              disabled={updatingMitm}
              checked={mitmConfig.mitmEnabled}
              onChange={(e) => void handleToggleMitmField({ mitmEnabled: e.target.checked })}
            />
          </label>

          <label className="flex items-center justify-between gap-3 py-1.5 border-b border-[var(--border)] cursor-pointer">
            <div>
              <div className="font-mono text-xs font-bold text-[var(--ink)]">
                HTTP/2 ALPN Negotiation (h2)
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">
                Accepts binary HTTP/2 streams on decrypted TLS connections and forwards upstream.
              </div>
            </div>
            <input
              type="checkbox"
              disabled={updatingMitm}
              checked={mitmConfig.http2Enabled}
              onChange={(e) => void handleToggleMitmField({ http2Enabled: e.target.checked })}
            />
          </label>

          <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
            <div>
              <div className="font-mono text-xs font-bold text-[var(--ink)]">
                WebSocket Upgrade Proxying (ws / wss)
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">
                Bridges RFC 6455 HTTP Upgrade tunnels cleanly across the local proxy gateway.
              </div>
            </div>
            <input
              type="checkbox"
              disabled={updatingMitm}
              checked={mitmConfig.wsProxyEnabled}
              onChange={(e) => void handleToggleMitmField({ wsProxyEnabled: e.target.checked })}
            />
          </label>
        </div>

        {/* Local Root CA & Dynamic Leaf Certificate Signer */}
        <div className="lg:col-span-7 border border-[var(--border)] bg-[var(--surface-deep)] p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>{caInfo?.commonName || 'PrismQA Local Inspection Root CA'}</span>
            </div>
            <span className="font-mono text-[10px] text-[var(--ink-faint)] tabular-nums">
              {caInfo?.cachedLeafHosts.length || 0} Cached Leaf Cert(s)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[10px]">
            <div className="p-2 border border-[var(--border)] bg-[var(--surface)]">
              <div className="text-[var(--ink-faint)] uppercase">SHA-256 Fingerprint</div>
              <div data-testid="ca-fingerprint" className="text-[var(--ink)] break-all mt-0.5">
                {caInfo?.fingerprintSha256 || 'Loading...'}
              </div>
            </div>
            <div className="p-2 border border-[var(--border)] bg-[var(--surface)]">
              <div className="text-[var(--ink-faint)] uppercase">Validity Window</div>
              <div className="text-[var(--ink)] mt-0.5">
                {caInfo ? `${caInfo.validFrom} -> ${caInfo.validTo}` : 'Loading...'}
              </div>
            </div>
          </div>

          <form onSubmit={handleProbeLeaf} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Hostname to sign leaf certificate"
              data-testid="leaf-host-input"
              value={probeHost}
              onChange={(e) => setProbeHost(e.target.value)}
              placeholder="api.example.test"
              className="flex-1 min-w-[200px] border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={probingLeaf}
              data-testid="proxy-probe-leaf"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{probingLeaf ? 'Signing...' : 'Sign Leaf Cert'}</span>
            </button>
          </form>

          {lastLeaf && (
            <div
              data-testid="leaf-cert-result"
              className="p-2 border border-emerald-600/40 bg-emerald-600/10 font-mono text-[10px] text-emerald-700 dark:text-emerald-300 space-y-0.5"
            >
              <div className="font-bold">
                Issued X.509 v3 SAN Leaf for {lastLeaf.hostname} (expires {lastLeaf.validTo})
              </div>
              <div className="break-all">SHA-256: {lastLeaf.fingerprintSha256}</div>
            </div>
          )}

          {caInfo && caInfo.cachedLeafHosts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-[var(--ink-muted)]">
              <span className="text-[var(--ink-faint)]">Cached SAN Hosts:</span>
              {caInfo.cachedLeafHosts.slice(0, 8).map((host) => (
                <span key={host} className="px-1.5 py-0.5 border border-[var(--border)] bg-[var(--surface)]">
                  {host}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
