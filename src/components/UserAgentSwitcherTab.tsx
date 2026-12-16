import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import { USER_AGENT_PRESETS, findMatchingUserAgentPreset } from '../shared/devices';

interface UserAgentSwitcherTabProps {
  uaInput: string;
  platformInput: string;
  uaError: string | null;
  saving: boolean;
  onChangeUa: (value: string) => void;
  onChangePlatform: (value: string) => void;
  onApplyUserAgent: (openProbeAfter?: boolean) => Promise<void>;
  hasNavigateCallback: boolean;
}

export const UserAgentSwitcherTab: React.FC<UserAgentSwitcherTabProps> = ({
  uaInput,
  platformInput,
  uaError,
  saving,
  onChangeUa,
  onChangePlatform,
  onApplyUserAgent,
  hasNavigateCallback,
}) => {
  const matchedUaPreset = useMemo(() => findMatchingUserAgentPreset(uaInput), [uaInput]);

  const groupedUaPresets = useMemo(
    () => ({
      desktop: USER_AGENT_PRESETS.filter((u) => u.category === 'desktop'),
      mobile: USER_AGENT_PRESETS.filter((u) => u.category === 'mobile'),
      tablet: USER_AGENT_PRESETS.filter((u) => u.category === 'tablet'),
      bot: USER_AGENT_PRESETS.filter((u) => u.category === 'bot'),
    }),
    [],
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-7">
          <label
            htmlFor="quick-ua-preset-select"
            className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
          >
            User-Agent Preset
          </label>
          <select
            id="quick-ua-preset-select"
            data-testid="quick-ua-preset-select"
            value={matchedUaPreset?.id || 'custom'}
            onChange={(e) => {
              const found = USER_AGENT_PRESETS.find((u) => u.id === e.target.value);
              if (found) {
                onChangeUa(found.userAgent);
                onChangePlatform(found.platform);
              }
            }}
            className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
          >
            <optgroup label="Desktop Browsers">
              {groupedUaPresets.desktop.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Mobile Browsers">
              {groupedUaPresets.mobile.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Tablet Browsers">
              {groupedUaPresets.tablet.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Crawlers & CLI">
              {groupedUaPresets.bot.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </optgroup>
            <option value="custom">Custom User-Agent String</option>
          </select>
        </div>

        <div className="md:col-span-5">
          <label
            htmlFor="quick-ua-platform"
            className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
          >
            Navigator Platform
          </label>
          <input
            id="quick-ua-platform"
            type="text"
            value={platformInput}
            onChange={(e) => onChangePlatform(e.target.value)}
            placeholder="e.g. MacIntel, Win32, iPhone, Linux armv8l"
            className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="quick-ua-custom-input"
          className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
        >
          Active / Custom User-Agent String (Applied to Chromium CDP &amp; Middleman Proxy)
        </label>
        <textarea
          id="quick-ua-custom-input"
          data-testid="quick-ua-custom-input"
          rows={2}
          value={uaInput}
          onChange={(e) => onChangeUa(e.target.value)}
          placeholder="Enter any custom User-Agent string..."
          className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
        />
        {uaError && (
          <div role="alert" className="mt-1 text-xs font-mono text-red-500">
            {uaError}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-[10px] text-[var(--ink-faint)]">
          Applies to both <code className="text-[var(--ink-muted)]">navigator.userAgent</code> and outbound HTTP{' '}
          <code className="text-[var(--ink-muted)]">User-Agent</code> headers.
        </div>
        <div className="flex items-center gap-2">
          {hasNavigateCallback && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onApplyUserAgent(true)}
              className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] uppercase"
            >
              Apply &amp; Open Probe
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            data-testid="quick-ua-apply-btn"
            onClick={() => void onApplyUserAgent(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Apply User-Agent</span>
          </button>
        </div>
      </div>
    </div>
  );
};
