import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Check, Activity, ShieldCheck } from 'lucide-react';
import { createDefaultTlsFingerprint, USER_AGENT_PRESETS } from '../shared/defaults';
import { TLS_FINGERPRINT_PRESETS, computeTlsFingerprintSummary } from '../shared/tls';
import type { BrowserProfile, CustomHeader, TlsFingerprintConfig, TlsPresetId, WebRTCMode } from '../shared/types';

export interface TlsProbeResult {
  ok: boolean;
  preset: TlsPresetId;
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

interface PrivacyPanelProps {
  profile: BrowserProfile;
  proxyPort: number;
  onSaveProfile: (updated: BrowserProfile) => Promise<void>;
  onTestUpstreamProxy: (config: BrowserProfile['upstreamProxy']) => Promise<{
    ok: boolean;
    latencyMs: number;
    message: string;
  }>;
  onProbeTls?: (config: TlsFingerprintConfig) => Promise<TlsProbeResult>;
}

export const PrivacyPanel: React.FC<PrivacyPanelProps> = ({
  profile,
  proxyPort,
  onSaveProfile,
  onTestUpstreamProxy,
  onProbeTls,
}) => {
  const [draft, setDraft] = useState<BrowserProfile>(profile);
  const [newHeaderName, setNewHeaderName] = useState('');
  const [newHeaderValue, setNewHeaderValue] = useState('');
  const [proxyTestMsg, setProxyTestMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [tlsProbeResult, setTlsProbeResult] = useState<TlsProbeResult | null>(null);
  const [tlsProbeLoading, setTlsProbeLoading] = useState(false);

  useEffect(() => {
    setDraft(profile);
  }, [profile]);

  const applyAndSave = async (next: BrowserProfile) => {
    setDraft(next);
    await onSaveProfile(next);
    setSavedMsg('Applied to active Chromium session and middleman proxy.');
    setTimeout(() => setSavedMsg(null), 2500);
  };

  const handleAddHeader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHeaderName.trim()) return;
    const hdr: CustomHeader = {
      id: `hdr-${Date.now()}`,
      name: newHeaderName.trim(),
      value: newHeaderValue,
      enabled: true,
    };
    setNewHeaderName('');
    setNewHeaderValue('');
    await applyAndSave({ ...draft, customHeaders: [...draft.customHeaders, hdr] });
  };

  const handleTestProxy = async () => {
    setProxyTestMsg('Testing upstream proxy connection...');
    const res = await onTestUpstreamProxy(draft.upstreamProxy);
    setProxyTestMsg(res.message);
  };

  const tlsConfig: TlsFingerprintConfig = draft.tlsFingerprint || createDefaultTlsFingerprint('chrome-134');
  const tlsSummary = useMemo(() => computeTlsFingerprintSummary(tlsConfig), [tlsConfig]);

  const updateTlsConfig = (patch: Partial<TlsFingerprintConfig>) => {
    setDraft({
      ...draft,
      tlsFingerprint: {
        ...tlsConfig,
        ...patch,
      },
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink)]">
            Privacy, Proxy Routing, Headers & Challenge Gate
          </h1>
          <p className="text-sm text-[var(--ink-muted)]">
            Configure WebRTC leak protection, device fingerprinting spoofing, User-Agent, custom HTTP headers, and
            external proxy chaining for {draft.name}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void applyAndSave(draft)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
        >
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Apply Profile Settings</span>
        </button>
      </div>

      {savedMsg && (
        <div className="px-4 py-2.5 rounded-[2px] border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200">
          {savedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* WebRTC & Fingerprinting */}
        <section className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            WebRTC Leak Protection & Device Spoofing
          </h2>

          <div>
            <label htmlFor="webrtc-mode" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
              WebRTC IP Handling Policy
            </label>
            <select
              id="webrtc-mode"
              value={draft.webrtcMode}
              onChange={(e) => setDraft({ ...draft, webrtcMode: e.target.value as WebRTCMode })}
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
            >
              <option value="proxy-only-ice">Proxy-Only ICE Relay (Block host/srflx IP leaks)</option>
              <option value="strict-block">Strict Block (Disable RTCPeerConnection & enumerateDevices)</option>
              <option value="default">Native Browser Default</option>
            </select>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={draft.fingerprint.enabled}
              onChange={(e) =>
                setDraft({ ...draft, fingerprint: { ...draft.fingerprint, enabled: e.target.checked } })
              }
            />
            <span>Enable Device Fingerprint Spoofing (Canvas, WebGL, Audio, Hardware)</span>
          </label>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.fingerprint.canvasNoise}
                onChange={(e) =>
                  setDraft({ ...draft, fingerprint: { ...draft.fingerprint, canvasNoise: e.target.checked } })
                }
              />
              <span>Canvas 2D Noise</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.fingerprint.audioNoise}
                onChange={(e) =>
                  setDraft({ ...draft, fingerprint: { ...draft.fingerprint, audioNoise: e.target.checked } })
                }
              />
              <span>AudioContext Jitter</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.fingerprint.webglSpoof}
                onChange={(e) =>
                  setDraft({ ...draft, fingerprint: { ...draft.fingerprint, webglSpoof: e.target.checked } })
                }
              />
              <span>WebGL Vendor/Renderer</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fp-platform" className="block text-xs text-slate-500 mb-1">
                Navigator Platform
              </label>
              <input
                id="fp-platform"
                type="text"
                value={draft.fingerprint.platform}
                onChange={(e) =>
                  setDraft({ ...draft, fingerprint: { ...draft.fingerprint, platform: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="fp-tz" className="block text-xs text-slate-500 mb-1">
                Timezone Override
              </label>
              <input
                id="fp-tz"
                type="text"
                value={draft.fingerprint.timezone}
                onChange={(e) =>
                  setDraft({ ...draft, fingerprint: { ...draft.fingerprint, timezone: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="fp-cores" className="block text-xs text-slate-500 mb-1">
                CPU Cores
              </label>
              <input
                id="fp-cores"
                type="number"
                min={1}
                max={64}
                value={draft.fingerprint.hardwareConcurrency}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    fingerprint: { ...draft.fingerprint, hardwareConcurrency: Number(e.target.value) || 4 },
                  })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="fp-seed" className="block text-xs text-slate-500 mb-1">
                Noise Seed
              </label>
              <input
                id="fp-seed"
                type="number"
                value={draft.fingerprint.seed}
                onChange={(e) =>
                  setDraft({ ...draft, fingerprint: { ...draft.fingerprint, seed: Number(e.target.value) || 1337 } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fp-webgl-renderer" className="block text-xs text-slate-500 mb-1">
              WebGL Renderer String
            </label>
            <input
              id="fp-webgl-renderer"
              type="text"
              value={draft.fingerprint.webglRenderer}
              onChange={(e) =>
                setDraft({ ...draft, fingerprint: { ...draft.fingerprint, webglRenderer: e.target.value } })
              }
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
        </section>

        {/* User-Agent & Custom Headers */}
        <section className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            User-Agent Switcher & Custom HTTP Headers
          </h2>

          <div>
            <label htmlFor="ua-preset" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
              User-Agent Preset
            </label>
            <select
              id="ua-preset"
              value={USER_AGENT_PRESETS.find((p) => p.userAgent === draft.userAgent)?.id || 'custom'}
              onChange={(e) => {
                const preset = USER_AGENT_PRESETS.find((p) => p.id === e.target.value);
                if (preset) {
                  setDraft({
                    ...draft,
                    userAgent: preset.userAgent,
                    fingerprint: { ...draft.fingerprint, platform: preset.platform },
                  });
                }
              }}
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
            >
              {USER_AGENT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom User-Agent</option>
            </select>
          </div>

          <div>
            <label htmlFor="ua-string" className="block text-xs text-slate-500 mb-1">
              User-Agent String
            </label>
            <textarea
              id="ua-string"
              rows={2}
              value={draft.userAgent}
              onChange={(e) => setDraft({ ...draft, userAgent: e.target.value })}
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--ink-muted)]">
              Injected Request Headers (Middleman Proxy + Chromium)
            </div>
            {draft.customHeaders.map((hdr) => (
              <div key={hdr.id} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  aria-label={`Enable header ${hdr.name}`}
                  checked={hdr.enabled}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      customHeaders: draft.customHeaders.map((h) =>
                        h.id === hdr.id ? { ...h, enabled: e.target.checked } : h,
                      ),
                    })
                  }
                />
                <span className="font-mono font-semibold w-36 truncate">{hdr.name}</span>
                <span className="font-mono text-slate-500 flex-1 truncate">{hdr.value}</span>
                <button
                  type="button"
                  aria-label={`Delete header ${hdr.name}`}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      customHeaders: draft.customHeaders.filter((h) => h.id !== hdr.id),
                    })
                  }
                  className="text-red-500 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            <form onSubmit={handleAddHeader} className="flex items-center gap-2 pt-2">
              <input
                type="text"
                aria-label="New header name"
                value={newHeaderName}
                onChange={(e) => setNewHeaderName(e.target.value)}
                placeholder="Header-Name"
                className="w-40 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
              <input
                type="text"
                aria-label="New header value"
                value={newHeaderValue}
                onChange={(e) => setNewHeaderValue(e.target.value)}
                placeholder="Header value"
                className="flex-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            </form>
          </div>
        </section>

        {/* External Upstream Proxy Chaining */}
        <section className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              Middleman & External Proxy Routing
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">Local Relay 127.0.0.1:{proxyPort}</span>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={draft.upstreamProxy.enabled}
              onChange={(e) =>
                setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, enabled: e.target.checked } })
              }
            />
            <span>Route Middleman Proxy Traffic Through External Upstream Proxy</span>
          </label>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="up-host" className="block text-xs text-slate-500 mb-1">
                External Proxy Host
              </label>
              <input
                id="up-host"
                type="text"
                value={draft.upstreamProxy.host}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, host: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="up-port" className="block text-xs text-slate-500 mb-1">
                Port
              </label>
              <input
                id="up-port"
                type="number"
                value={draft.upstreamProxy.port}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, port: Number(e.target.value) || 8888 } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="up-user" className="block text-xs text-slate-500 mb-1">
                Username (Optional)
              </label>
              <input
                id="up-user"
                type="text"
                value={draft.upstreamProxy.username || ''}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, username: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="up-pass" className="block text-xs text-slate-500 mb-1">
                Password (Optional)
              </label>
              <input
                id="up-pass"
                type="password"
                value={draft.upstreamProxy.password || ''}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, password: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void handleTestProxy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Test Upstream Connection</span>
            </button>
            {proxyTestMsg && <span className="text-xs text-slate-600 dark:text-slate-300 font-mono">{proxyTestMsg}</span>}
          </div>
        </section>

        {/* Challenge Gate & Automated Session Saving */}
        <section className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            Challenge Handling & Automated Session Saving
          </h2>

          <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoSaveSession}
              onChange={(e) => setDraft({ ...draft, autoSaveSession: e.target.checked })}
            />
            <span>Auto-save cookies & web storage snapshot after page navigation</span>
          </label>

          <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={draft.challengeConfig.autoPauseOnDetection}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  challengeConfig: { ...draft.challengeConfig, autoPauseOnDetection: e.target.checked },
                })
              }
            />
            <span>Auto-pause automation when CAPTCHA/challenge widget is detected for manual verification</span>
          </label>

          <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={draft.challengeConfig.stagingBypassEnabled}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  challengeConfig: { ...draft.challengeConfig, stagingBypassEnabled: e.target.checked },
                })
              }
            />
            <span>Inject QA Staging Challenge Bypass Header on test environments</span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ch-hdr" className="block text-xs text-slate-500 mb-1">
                Staging Header Name
              </label>
              <input
                id="ch-hdr"
                type="text"
                value={draft.challengeConfig.stagingBypassHeader}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    challengeConfig: { ...draft.challengeConfig, stagingBypassHeader: e.target.value },
                  })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="ch-tok" className="block text-xs text-slate-500 mb-1">
                Staging Bypass Token
              </label>
              <input
                id="ch-tok"
                type="text"
                value={draft.challengeConfig.stagingBypassToken}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    challengeConfig: { ...draft.challengeConfig, stagingBypassToken: e.target.value },
                  })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
          </div>
        </section>

        {/* JA3 / JA4 TLS ClientHello Simulation */}
        <section className="lg:col-span-2 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">
                JA3 / JA4 TLS ClientHello Fingerprint Simulation
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Configure TLS cipher suite ordering, ECDH curves, signature algorithms, and ALPN extensions applied to outbound HTTPS proxy requests and compatibility probes.
              </p>
            </div>
            {onProbeTls && (
              <button
                type="button"
                data-testid="run-tls-probe-btn"
                disabled={tlsProbeLoading}
                onClick={() => void handleRunTlsProbe()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs uppercase text-[var(--ink)] disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>{tlsProbeLoading ? 'Running TLS Probe...' : 'Run Live TLS Probe'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border border-[var(--border)] bg-[var(--surface-deep)] px-3.5 py-2.5">
            <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="tls-fingerprint-enabled"
                checked={tlsConfig.enabled}
                onChange={(e) => updateTlsConfig({ enabled: e.target.checked })}
              />
              <span>Enable Custom TLS ClientHello Parameters on Middleman Proxy HTTPS Connections</span>
            </label>
            <span className="font-mono text-[10px] uppercase text-[var(--ink-faint)]">
              Certificate verification strictly enforced (rejectUnauthorized: true)
            </span>
          </div>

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
                    updateTlsConfig({ ...presetDef.config });
                  } else {
                    updateTlsConfig({ preset: 'custom', enabled: true });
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
                value={tlsConfig.minVersion}
                onChange={(e) =>
                  updateTlsConfig({
                    preset: 'custom',
                    minVersion: e.target.value as 'TLSv1.2' | 'TLSv1.3',
                  })
                }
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
                value={tlsConfig.maxVersion}
                onChange={(e) =>
                  updateTlsConfig({
                    preset: 'custom',
                    maxVersion: e.target.value as 'TLSv1.2' | 'TLSv1.3',
                  })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs font-mono"
              >
                <option value="TLSv1.3">TLS 1.3</option>
                <option value="TLSv1.2">TLS 1.2</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-3">
              <label htmlFor="tls-ciphers" className="block text-xs text-[var(--ink-muted)] mb-1">
                Cipher Suites (Colon-separated OpenSSL order)
              </label>
              <input
                id="tls-ciphers"
                type="text"
                value={tlsConfig.ciphers}
                onChange={(e) => updateTlsConfig({ preset: 'custom', ciphers: e.target.value })}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="tls-curves" className="block text-xs text-[var(--ink-muted)] mb-1">
                ECDH Curves
              </label>
              <input
                id="tls-curves"
                type="text"
                value={tlsConfig.ecdhCurve}
                onChange={(e) => updateTlsConfig({ preset: 'custom', ecdhCurve: e.target.value })}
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
                onChange={(e) => updateTlsConfig({ preset: 'custom', sigalgs: e.target.value })}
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
                  updateTlsConfig({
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

          {tlsProbeResult && (
            <div
              data-testid="tls-probe-result"
              className={`p-3.5 border font-mono text-xs space-y-1.5 ${
                tlsProbeResult.ok
                  ? 'border-emerald-500/40 bg-emerald-500/5 text-[var(--ink)]'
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
                <div>TLS Probe Error: {tlsProbeResult.error}</div>
              )}
            </div>
          )}

          <p className="text-[11px] font-mono text-[var(--ink-faint)]">
            Scope note: Applies OpenSSL ClientHello ordering to Middleman Proxy HTTPS forwarding and loopback probes for reproducible TLS compatibility testing; Chromium&apos;s native BoringSSL stack still handles direct CONNECT tunnels and this feature does not guarantee bypassing third-party bot-detection systems.
          </p>
        </section>
      </div>
    </div>
  );
};
