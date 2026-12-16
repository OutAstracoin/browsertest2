import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Check } from 'lucide-react';
import { createDefaultTlsFingerprint, USER_AGENT_PRESETS } from '../shared/defaults';
import {
  sanitizeUserAgent,
  type CustomDevicePresetInput,
} from '../shared/devices';
import type {
  BrowserProfile,
  CustomHeader,
  DevicePreset,
  TlsFingerprintConfig,
  TlsProbeResult,
  WebRTCMode,
} from '../shared/types';
import { DeviceEmulationSection } from './DeviceEmulationSection';
import type { ProxyCheckerProps } from './ProxyChecker';
import { TlsCipherPinningSection } from './TlsCipherPinningSection';
import { UpstreamProxySection } from './UpstreamProxySection';

interface PrivacyPanelProps {
  profile: BrowserProfile;
  customDevicePresets?: DevicePreset[];
  proxyPort: number;
  onSaveProfile: (updated: BrowserProfile) => Promise<void>;
  onSaveCustomDevicePreset?: (input: CustomDevicePresetInput) => Promise<DevicePreset>;
  onDeleteCustomDevicePreset?: (id: string) => Promise<void>;
  onTestUpstreamProxy: ProxyCheckerProps['onTest'];
  onProbeTls?: (config: TlsFingerprintConfig) => Promise<TlsProbeResult>;
}

export const PrivacyPanel: React.FC<PrivacyPanelProps> = ({
  profile,
  customDevicePresets = [],
  proxyPort,
  onSaveProfile,
  onSaveCustomDevicePreset,
  onDeleteCustomDevicePreset,
  onTestUpstreamProxy,
  onProbeTls,
}) => {
  // Autosaves replace the profile object even when no settings changed.
  // Keep edits local until saved. The parent remounts this form on profile switch.
  const [edits, setEdits] = useState<BrowserProfile | null>(null);
  const draft = edits ?? profile;
  const setDraft = (change: React.SetStateAction<BrowserProfile>) => {
    setEdits((current) => typeof change === 'function' ? change(current ?? profile) : change);
  };
  const [newHeaderName, setNewHeaderName] = useState('');
  const [newHeaderValue, setNewHeaderValue] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const groupedUaPresets = useMemo(
    () => ({
      desktop: USER_AGENT_PRESETS.filter((u) => u.category === 'desktop'),
      mobile: USER_AGENT_PRESETS.filter((u) => u.category === 'mobile'),
      tablet: USER_AGENT_PRESETS.filter((u) => u.category === 'tablet'),
      bot: USER_AGENT_PRESETS.filter((u) => u.category === 'bot'),
    }),
    [],
  );

  const applyAndSave = async (next: BrowserProfile) => {
    const uaCheck = sanitizeUserAgent(next.userAgent);
    if (!uaCheck.valid) {
      setSaveError(uaCheck.error || 'Invalid User-Agent string.');
      return;
    }
    setSaveError(null);
    const cleaned = {
      ...next,
      userAgent: uaCheck.value,
      offlineMode: profile.offlineMode,
      throttling: profile.throttling,
    };
    setDraft(cleaned);
    try {
      await onSaveProfile(cleaned);
      setEdits((current) => current === cleaned ? null : current);
      setSavedMsg('Applied to active Chromium session and middleman proxy.');
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => setSavedMsg(null), 2500);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save profile settings.');
    }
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

      {saveError && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-[2px] border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200"
        >
          {saveError}
        </div>
      )}

      {/* Device Emulation & Presets Catalog */}
      <DeviceEmulationSection
        draft={draft}
        customDevicePresets={customDevicePresets}
        onChangeDraft={setDraft}
        onApplyAndSave={applyAndSave}
        onSaveCustomDevicePreset={onSaveCustomDevicePreset}
        onDeleteCustomDevicePreset={onDeleteCustomDevicePreset}
      />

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
              User-Agent Preset ({USER_AGENT_PRESETS.length} Built-in + Custom)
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
                    isMobile: preset.isMobile,
                    fingerprint: { ...draft.fingerprint, platform: preset.platform },
                  });
                }
              }}
              className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 text-xs"
            >
              <optgroup label="Desktop Browsers">
                {groupedUaPresets.desktop.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Mobile Browsers">
                {groupedUaPresets.mobile.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Tablet Browsers">
                {groupedUaPresets.tablet.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Crawlers & CLI">
                {groupedUaPresets.bot.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <option value="custom">Custom User-Agent</option>
            </select>
          </div>

          <div>
            <label htmlFor="ua-string" className="block text-xs text-slate-500 mb-1">
              User-Agent String (Editable — Applied to Chromium &amp; Proxy)
            </label>
            <textarea
              id="ua-string"
              rows={2}
              value={draft.userAgent}
              onChange={(e) => {
                setDraft({ ...draft, userAgent: e.target.value });
                if (saveError) setSaveError(null);
              }}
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
        <UpstreamProxySection
          upstreamProxy={draft.upstreamProxy}
          proxyPort={proxyPort}
          onChangeUpstreamProxy={(nextProxy) =>
            setDraft((prev) => ({ ...prev, upstreamProxy: nextProxy }))
          }
          onTestUpstreamProxy={onTestUpstreamProxy}
        />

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
