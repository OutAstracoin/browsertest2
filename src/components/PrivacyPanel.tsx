import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Check, Activity } from 'lucide-react';
import { createDefaultTlsFingerprint, USER_AGENT_PRESETS } from '../shared/defaults';
import { parseUpstreamProxyUrl } from '../shared/rules';
import type {
  BrowserProfile,
  CustomHeader,
  TlsFingerprintConfig,
  TlsProbeResult,
  UpstreamProxyProtocol,
  WebRTCMode,
} from '../shared/types';
import { TlsCipherPinningSection } from './TlsCipherPinningSection';

export type { TlsProbeResult };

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
  const [proxyTestOk, setProxyTestOk] = useState<boolean | null>(null);
  const [proxyUrlInput, setProxyUrlInput] = useState('');
  const [proxyUrlError, setProxyUrlError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDraft(profile);
  }, [profile]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const applyAndSave = async (next: BrowserProfile) => {
    setDraft(next);
    await onSaveProfile(next);
    setSavedMsg('Applied to active Chromium session and middleman proxy.');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => setSavedMsg(null), 2500);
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

  const handleProtocolChange = (nextProtocol: UpstreamProxyProtocol) => {
    const standardPorts = new Set([8080, 8888, 8443, 1080, 3128]);
    const suggestedPort =
      nextProtocol === 'https' ? 8443 : nextProtocol === 'http' ? 8080 : 1080;
    const nextPort = standardPorts.has(draft.upstreamProxy.port)
      ? suggestedPort
      : draft.upstreamProxy.port;
    setDraft({
      ...draft,
      upstreamProxy: {
        ...draft.upstreamProxy,
        protocol: nextProtocol,
        port: nextPort,
      },
    });
  };

  const handleParseProxyUrl = () => {
    const parsed = parseUpstreamProxyUrl(proxyUrlInput);
    if (!parsed.valid || !parsed.config) {
      setProxyUrlError(parsed.error || 'Invalid proxy URL.');
      return;
    }
    setProxyUrlError(null);
    setDraft({
      ...draft,
      upstreamProxy: {
        enabled: true,
        protocol: parsed.config.protocol,
        host: parsed.config.host,
        port: parsed.config.port,
        username: parsed.config.username || '',
        password: parsed.config.password || '',
      },
    });
    setProxyUrlInput('');
  };

  const handleTestProxy = async () => {
    setProxyTestOk(null);
    setProxyTestMsg('Testing upstream proxy connection...');
    const res = await onTestUpstreamProxy(draft.upstreamProxy);
    setProxyTestOk(res.ok);
    setProxyTestMsg(res.message);
  };

  const tlsConfig: TlsFingerprintConfig = draft.tlsFingerprint || createDefaultTlsFingerprint('chrome-134');

  const updateTlsConfig = (patch: Partial<TlsFingerprintConfig>) => {
    setDraft((prev) => {
      const currentTls = prev.tlsFingerprint || createDefaultTlsFingerprint('chrome-134');
      return {
        ...prev,
        tlsFingerprint: {
          ...currentTls,
          ...patch,
        },
      };
    });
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
        <section
          data-testid="upstream-proxy-section"
          className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              Middleman & External Proxy Routing
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              Local Relay 127.0.0.1:{proxyPort}
            </span>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              data-testid="upstream-proxy-enabled"
              checked={draft.upstreamProxy.enabled}
              onChange={(e) =>
                setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, enabled: e.target.checked } })
              }
            />
            <span>Route Middleman Proxy Traffic Through External Upstream Proxy (HTTP / HTTPS / SOCKS4 / SOCKS5)</span>
          </label>

          {/* Quick Paste Proxy URL */}
          <div className="space-y-1">
            <label htmlFor="up-url-quick" className="block text-xs text-slate-500">
              Quick Parse Proxy URL (optional)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="up-url-quick"
                data-testid="upstream-proxy-url-input"
                type="text"
                placeholder="e.g. socks5://user:pass@127.0.0.1:1080 or https://proxy.local:8443"
                value={proxyUrlInput}
                onChange={(e) => {
                  setProxyUrlInput(e.target.value);
                  if (proxyUrlError) setProxyUrlError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleParseProxyUrl();
                  }
                }}
                className="flex-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                data-testid="parse-upstream-proxy-btn"
                onClick={handleParseProxyUrl}
                className="px-3 py-1.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--ink)] whitespace-nowrap"
              >
                Parse URL
              </button>
            </div>
            {proxyUrlError && (
              <p data-testid="upstream-proxy-url-error" className="text-[11px] font-mono text-red-500">
                {proxyUrlError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="up-proto" className="block text-xs text-slate-500 mb-1">
                Proxy Protocol
              </label>
              <select
                id="up-proto"
                data-testid="upstream-proxy-protocol"
                value={draft.upstreamProxy.protocol || 'http'}
                onChange={(e) => handleProtocolChange(e.target.value as UpstreamProxyProtocol)}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              >
                <option value="http">HTTP</option>
                <option value="https">HTTPS (TLS)</option>
                <option value="socks4">SOCKS4 / 4a</option>
                <option value="socks5">SOCKS5</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="up-host" className="block text-xs text-slate-500 mb-1">
                External Proxy Host
              </label>
              <input
                id="up-host"
                data-testid="upstream-proxy-host"
                type="text"
                value={draft.upstreamProxy.host}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, host: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-1">
              <label htmlFor="up-port" className="block text-xs text-slate-500 mb-1">
                Port
              </label>
              <input
                id="up-port"
                data-testid="upstream-proxy-port"
                type="number"
                min={1}
                max={65535}
                value={draft.upstreamProxy.port}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, port: Number(e.target.value) || 8080 } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="up-user" className="block text-xs text-slate-500 mb-1">
                {draft.upstreamProxy.protocol === 'socks4' ? 'User ID (Optional)' : 'Username (Optional)'}
              </label>
              <input
                id="up-user"
                data-testid="upstream-proxy-username"
                type="text"
                value={draft.upstreamProxy.username || ''}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, username: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="up-pass" className="block text-xs text-slate-500 mb-1">
                Password {draft.upstreamProxy.protocol === 'socks4' ? '(Unused by SOCKS4)' : '(Optional)'}
              </label>
              <input
                id="up-pass"
                data-testid="upstream-proxy-password"
                type="password"
                disabled={draft.upstreamProxy.protocol === 'socks4'}
                value={draft.upstreamProxy.password || ''}
                onChange={(e) =>
                  setDraft({ ...draft, upstreamProxy: { ...draft.upstreamProxy, password: e.target.value } })
                }
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono disabled:opacity-50"
              />
            </div>
          </div>

          <p className="text-[11px] text-[var(--ink-muted)]">
            {draft.upstreamProxy.protocol === 'socks5'
              ? 'SOCKS5 tunnels HTTP and HTTPS traffic with remote DNS resolution and RFC 1929 username/password authentication.'
              : draft.upstreamProxy.protocol === 'socks4'
                ? 'SOCKS4/4a tunnels IPv4 and domain requests (with optional User ID). Use SOCKS5 for password authentication or IPv6.'
                : draft.upstreamProxy.protocol === 'https'
                  ? 'HTTPS proxy establishes an encrypted TLS connection to the upstream proxy server with strict certificate verification.'
                  : 'HTTP proxy forwards requests and HTTPS CONNECT tunnels with optional Basic Proxy-Authorization.'}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              data-testid="test-upstream-proxy-btn"
              onClick={() => void handleTestProxy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Test Upstream Connection</span>
            </button>
            {proxyTestMsg && (
              <span
                data-testid="upstream-proxy-test-msg"
                className={`text-xs font-mono ${
                  proxyTestOk === true
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : proxyTestOk === false
                      ? 'text-red-500'
                      : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {proxyTestMsg}
              </span>
            )}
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

        {/* Granular TLS Cipher Suite Selection & Certificate Pinning */}
        <TlsCipherPinningSection
          tlsConfig={tlsConfig}
          onUpdateTlsConfig={updateTlsConfig}
          onProbeTls={onProbeTls}
        />
      </div>
    </div>
  );
};
