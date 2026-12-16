import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Circle,
  RotateCcw,
  RotateCw,
  Save,
  Smartphone,
  Square,
} from 'lucide-react';
import { rotateDeviceViewport, type CustomDevicePresetInput } from '../shared/devices';
import {
  CPU_THROTTLE_OPTIONS,
  NETWORK_THROTTLE_PRESETS,
  clampCpuThrottleRate,
} from '../shared/throttling';
import type {
  BrowserProfile,
  DevicePreset,
  NetworkThrottlePreset,
  ThrottlingConfig,
} from '../shared/types';
import { DeviceEmulationMenu } from './DeviceEmulationMenu';

interface BrowserAddressToolbarProps {
  profile: BrowserProfile;
  customDevicePresets: DevicePreset[];
  urlInput: string;
  deviceMetrics: { width: number; height: number; deviceScaleFactor: number; hasTouch: boolean };
  uaSummary: string;
  deviceDrawerOpen: boolean;
  currentThrottling: ThrottlingConfig;
  currentNetBandwidthSummary: string;
  isMacroRecording: boolean;
  onChangeUrlInput: (value: string) => void;
  onSubmitUrl: (e: React.FormEvent) => void;
  onBrowserAction: (action: 'back' | 'forward' | 'reload') => void;
  onApplyDeviceProfile: (updated: BrowserProfile, options?: { reload?: boolean; toast?: string }) => Promise<void>;
  onSaveCustomDevicePreset: (input: CustomDevicePresetInput) => Promise<DevicePreset>;
  onDeleteCustomDevicePreset: (id: string) => Promise<void>;
  onToggleDeviceDrawer: () => void;
  onChangeThrottling: (throttling: ThrottlingConfig) => void;
  onToggleMacroRecord: () => void;
  onSaveSession: () => void;
}

export const BrowserAddressToolbar: React.FC<BrowserAddressToolbarProps> = ({
  profile,
  customDevicePresets,
  urlInput,
  deviceMetrics,
  uaSummary,
  deviceDrawerOpen,
  currentThrottling,
  currentNetBandwidthSummary,
  isMacroRecording,
  onChangeUrlInput,
  onSubmitUrl,
  onBrowserAction,
  onApplyDeviceProfile,
  onSaveCustomDevicePreset,
  onDeleteCustomDevicePreset,
  onToggleDeviceDrawer,
  onChangeThrottling,
  onToggleMacroRecord,
  onSaveSession,
}) => {
  return (
    <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center gap-2.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onBrowserAction('back')}
          aria-label="Browser Back"
          className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onBrowserAction('forward')}
          aria-label="Browser Forward"
          className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
        >
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onBrowserAction('reload')}
          aria-label="Reload Page"
          className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <form
        onSubmit={onSubmitUrl}
        className="flex-1 min-w-[200px] flex items-stretch border border-[var(--border-strong)] bg-[var(--surface-deep)]"
      >
        <label htmlFor="browser-address-bar" className="sr-only">
          Target URL
        </label>
        <input
          id="browser-address-bar"
          type="text"
          value={urlInput}
          onChange={(e) => onChangeUrlInput(e.target.value)}
          placeholder="Enter https://... or /sandbox/shop"
          className="flex-1 bg-transparent px-3 py-1.5 text-[11px] font-mono text-[var(--ink)] focus:outline-none"
        />
        <button
          type="submit"
          className="px-4 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono font-bold text-[11px] uppercase whitespace-nowrap shrink-0 transition-colors"
        >
          Go
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-stretch">
          <DeviceEmulationMenu
            profile={profile}
            customDevicePresets={customDevicePresets}
            onApplyDeviceProfile={onApplyDeviceProfile}
            onSaveCustomDevicePreset={onSaveCustomDevicePreset}
            onDeleteCustomDevicePreset={onDeleteCustomDevicePreset}
          />
          <button
            type="button"
            data-testid="rotate-viewport-btn"
            onClick={() => {
              const next = rotateDeviceViewport(profile);
              void onApplyDeviceProfile(next, {
                reload: false,
                toast: `Rotated viewport to ${next.viewportWidth}×${next.viewportHeight}`,
              });
            }}
            aria-label="Rotate viewport orientation"
            title={`Rotate orientation (${deviceMetrics.width}×${deviceMetrics.height} → ${deviceMetrics.height}×${deviceMetrics.width})`}
            className="px-2 py-1.5 border border-l-0 border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          data-testid="ua-device-drawer-toggle"
          aria-expanded={deviceDrawerOpen}
          onClick={onToggleDeviceDrawer}
          title={`Active User-Agent: ${profile.userAgent}`}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors max-w-[190px] ${
            deviceDrawerOpen
              ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
              : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="truncate">UA: {uaSummary}</span>
        </button>

        <label htmlFor="network-throttle-select" className="sr-only">
          Network throttling preset
        </label>
        <select
          id="network-throttle-select"
          data-testid="network-throttle-select"
          value={currentThrottling.networkPreset}
          onChange={(e) =>
            onChangeThrottling({
              ...currentThrottling,
              networkPreset: e.target.value as NetworkThrottlePreset,
            })
          }
          title={`Network condition: ${currentNetBandwidthSummary}`}
          className={`border px-2.5 py-1.5 font-mono text-[11px] rounded-none shrink-0 ${
            currentThrottling.networkPreset !== 'none'
              ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
              : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)]'
          }`}
        >
          {NETWORK_THROTTLE_PRESETS.map((n) => (
            <option key={n.id} value={n.id}>
              Net: {n.shortLabel}
            </option>
          ))}
        </select>

        <label htmlFor="cpu-throttle-select" className="sr-only">
          CPU slowdown multiplier
        </label>
        <select
          id="cpu-throttle-select"
          data-testid="cpu-throttle-select"
          value={String(currentThrottling.cpuRate)}
          onChange={(e) =>
            onChangeThrottling({
              ...currentThrottling,
              cpuRate: clampCpuThrottleRate(e.target.value),
            })
          }
          className={`border px-2.5 py-1.5 font-mono text-[11px] rounded-none shrink-0 ${
            currentThrottling.cpuRate > 1
              ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
              : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)]'
          }`}
        >
          {CPU_THROTTLE_OPTIONS.map((c) => (
            <option key={c.rate} value={String(c.rate)}>
              {c.shortLabel}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={onToggleMacroRecord}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 border font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors ${
            isMacroRecording
              ? 'border-red-500 bg-red-600 text-white font-bold'
              : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
          }`}
        >
          {isMacroRecording ? (
            <>
              <Square className="w-3 h-3 fill-current" aria-hidden="true" />
              <span>Stop Macro</span>
            </>
          ) : (
            <>
              <Circle className="w-2.5 h-2.5 text-[#ef4444] fill-[#ef4444]" aria-hidden="true" />
              <span>Record Macro</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onSaveSession}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors"
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Save Session</span>
        </button>
      </div>
    </div>
  );
};
