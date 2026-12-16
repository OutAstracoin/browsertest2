import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Smartphone,
  Trash2,
  UserCog,
  X,
} from 'lucide-react';
import {
  DEVICE_CATEGORIES,
  USER_AGENT_PRESETS,
  applyDevicePresetToProfile,
  clampDeviceScaleFactor,
  clampViewportDimension,
  filterDevicePresets,
  findMatchingDevicePreset,
  findMatchingUserAgentPreset,
  MAX_DEVICE_SCALE_FACTOR,
  MAX_VIEWPORT_HEIGHT,
  MAX_VIEWPORT_WIDTH,
  MIN_DEVICE_SCALE_FACTOR,
  MIN_VIEWPORT_HEIGHT,
  MIN_VIEWPORT_WIDTH,
  resolveProfileDeviceMetrics,
  rotateDeviceViewport,
  sanitizeUserAgent,
  type CustomDevicePresetInput,
  type DeviceCategoryFilter,
} from '../shared/devices';
import type { BrowserProfile, DevicePreset } from '../shared/types';
import { CustomDevicePresetForm } from './CustomDevicePresetForm';
import { DeviceThumbnailPreview } from './DeviceThumbnailPreview';

interface DeviceUserAgentDrawerProps {
  profile: BrowserProfile;
  customDevicePresets: DevicePreset[];
  initialTab?: 'devices' | 'ua';
  onApplyProfile: (updated: BrowserProfile, options?: { reload?: boolean; toast?: string }) => Promise<void>;
  onSaveCustomDevicePreset: (input: CustomDevicePresetInput) => Promise<DevicePreset>;
  onDeleteCustomDevicePreset: (id: string) => Promise<void>;
  onNavigate?: (url: string) => void;
  onClose: () => void;
}

export const DeviceUserAgentDrawer: React.FC<DeviceUserAgentDrawerProps> = ({
  profile,
  customDevicePresets,
  initialTab = 'devices',
  onApplyProfile,
  onSaveCustomDevicePreset,
  onDeleteCustomDevicePreset,
  onNavigate,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'devices' | 'ua'>(initialTab);
  const [category, setCategory] = useState<DeviceCategoryFilter>('all');
  const [search, setSearch] = useState('');
  const [syncFingerprint, setSyncFingerprint] = useState(true);
  const [reloadOnApply, setReloadOnApply] = useState(true);
  const [presetFormOpen, setPresetFormOpen] = useState(false);
  const [editingPreset, setEditingPreset] = useState<DevicePreset | null>(null);

  const metrics = resolveProfileDeviceMetrics(profile);
  const [customWidth, setCustomWidth] = useState(String(metrics.width));
  const [customHeight, setCustomHeight] = useState(String(metrics.height));
  const [customDpr, setCustomDpr] = useState(String(metrics.deviceScaleFactor));
  const [customMobile, setCustomMobile] = useState(metrics.isMobile);
  const [customTouch, setCustomTouch] = useState(metrics.hasTouch);

  const [uaInput, setUaInput] = useState(profile.userAgent);
  const [platformInput, setPlatformInput] = useState(profile.fingerprint.platform);
  const [uaError, setUaError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next = resolveProfileDeviceMetrics(profile);
    setCustomWidth(String(next.width));
    setCustomHeight(String(next.height));
    setCustomDpr(String(next.deviceScaleFactor));
    setCustomMobile(next.isMobile);
    setCustomTouch(next.hasTouch);
    setUaInput(profile.userAgent);
    setPlatformInput(profile.fingerprint.platform);
    setUaError(null);
  }, [profile]);

  const activePreset = useMemo(
    () => findMatchingDevicePreset(profile, customDevicePresets),
    [profile, customDevicePresets],
  );
  const totalDeviceCount = useMemo(
    () => filterDevicePresets('', 'all', customDevicePresets).length,
    [customDevicePresets],
  );
  const filteredDevices = useMemo(
    () => filterDevicePresets(search, category, customDevicePresets),
    [search, category, customDevicePresets],
  );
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

  const handleSelectDevice = async (preset: DevicePreset) => {
    setSaving(true);
    try {
      const next = applyDevicePresetToProfile(profile, preset, {
        syncUserAgent: syncFingerprint,
        syncFingerprint,
      });
      await onApplyProfile(next, {
        reload: reloadOnApply,
        toast: `Emulating ${preset.name} (${preset.width}×${preset.height} @${preset.deviceScaleFactor}x)`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleApplyCustomSize = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const width = clampViewportDimension(customWidth, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH, metrics.width);
      const height = clampViewportDimension(customHeight, MIN_VIEWPORT_HEIGHT, MAX_VIEWPORT_HEIGHT, metrics.height);
      const dpr = clampDeviceScaleFactor(customDpr, 1);
      const next: BrowserProfile = {
        ...profile,
        devicePresetId: undefined,
        viewportWidth: width,
        viewportHeight: height,
        deviceScaleFactor: dpr,
        isMobile: customMobile,
        hasTouch: customTouch,
        fingerprint: {
          ...profile.fingerprint,
          screenWidth: width,
          screenHeight: height,
        },
      };
      await onApplyProfile(next, {
        reload: reloadOnApply,
        toast: `Applied custom viewport ${width}×${height} @${dpr}x`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRotate = async () => {
    setSaving(true);
    try {
      const next = rotateDeviceViewport(profile);
      await onApplyProfile(next, {
        reload: false,
        toast: `Rotated viewport to ${next.viewportWidth}×${next.viewportHeight}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleApplyUserAgent = async (openProbeAfter = false) => {
    const check = sanitizeUserAgent(uaInput);
    if (!check.valid) {
      setUaError(check.error || 'Invalid User-Agent string.');
      return;
    }
    setUaError(null);
    setSaving(true);
    try {
      const next: BrowserProfile = {
        ...profile,
        userAgent: check.value,
        fingerprint: {
          ...profile.fingerprint,
          platform: platformInput.trim() || profile.fingerprint.platform,
        },
      };
      await onApplyProfile(next, {
        reload: !openProbeAfter && reloadOnApply,
        toast: 'Updated active User-Agent in Chromium & middleman proxy.',
      });
      if (openProbeAfter && onNavigate) {
        onNavigate('/sandbox/privacy-probe');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="device-ua-drawer"
      className="border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] px-3.5 py-3 space-y-3"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Device and User-Agent Switcher">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'devices'}
            data-testid="device-drawer-tab-devices"
            onClick={() => setActiveTab('devices')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 font-mono text-[11px] uppercase border transition-colors ${
              activeTab === 'devices'
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Device Presets ({totalDeviceCount})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ua'}
            data-testid="device-drawer-tab-ua"
            onClick={() => setActiveTab('ua')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 font-mono text-[11px] uppercase border transition-colors ${
              activeTab === 'ua'
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <UserCog className="w-3.5 h-3.5" aria-hidden="true" />
            <span>User-Agent ({USER_AGENT_PRESETS.length} + Custom)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <label className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={reloadOnApply}
              onChange={(e) => setReloadOnApply(e.target.checked)}
            />
            <span>Reload page on apply</span>
          </label>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Device and User-Agent panel"
            className="p-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {activeTab === 'devices' ? (
        presetFormOpen ? (
          <CustomDevicePresetForm
            profile={profile}
            editingPreset={editingPreset}
            initialValues={
              editingPreset
                ? undefined
                : {
                    width: Number(customWidth) || metrics.width,
                    height: Number(customHeight) || metrics.height,
                    deviceScaleFactor: Number(customDpr) || metrics.deviceScaleFactor,
                    isMobile: customMobile,
                    hasTouch: customTouch,
                    userAgent: uaInput,
                    platform: platformInput,
                  }
            }
            onSave={async (input, applyImmediately) => {
              const saved = await onSaveCustomDevicePreset(input);
              if (applyImmediately) {
                const next = applyDevicePresetToProfile(profile, saved, {
                  syncUserAgent: true,
                  syncFingerprint: true,
                });
                await onApplyProfile(next, {
                  reload: reloadOnApply,
                  toast: `Saved & emulating "${saved.name}" (${saved.width}×${saved.height} @${saved.deviceScaleFactor}x)`,
                });
              }
              setPresetFormOpen(false);
              setEditingPreset(null);
            }}
            onCancel={() => {
              setPresetFormOpen(false);
              setEditingPreset(null);
            }}
          />
        ) : (
        <div className="space-y-3">
          {/* Category Filter & Search */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {DEVICE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`px-2.5 py-1 font-mono text-[10px] uppercase border transition-colors ${
                    category === cat.id
                      ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {cat.label}
                  {cat.id === 'custom' ? ` (${customDevicePresets.length})` : ''}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncFingerprint}
                  onChange={(e) => setSyncFingerprint(e.target.checked)}
                />
                <span>Sync UA &amp; hardware</span>
              </label>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--ink-faint)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Search device presets"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter iPhone, Fold, iPad..."
                  className="pl-8 pr-2.5 py-1 w-48 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px]"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingPreset(null);
                  setPresetFormOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[10px] font-bold uppercase whitespace-nowrap"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                <span>New Custom Preset</span>
              </button>
            </div>
          </div>

          {/* Device Cards Grid with Proportional Thumbnail Previews */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-[220px] overflow-y-auto pr-1">
            {filteredDevices.map((d) => {
              const isSelected = activePreset?.id === d.id;
              return (
                <div
                  key={d.id}
                  className={`flex items-center gap-2 p-2 border transition-colors ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)]'
                  }`}
                >
                  <button
                    type="button"
                    disabled={saving}
                    data-testid={`device-card-${d.id}`}
                    onClick={() => void handleSelectDevice(d)}
                    className="flex items-center gap-2 flex-1 min-w-0 text-left focus-visible:outline-none"
                  >
                    <DeviceThumbnailPreview
                      width={d.width}
                      height={d.height}
                      category={d.category}
                      foldVariant={d.foldVariant}
                      isCustom={d.isCustom}
                      active={isSelected}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold truncate">{d.name}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums truncate">
                        {d.width}×{d.height} · @{d.deviceScaleFactor}x
                      </div>
                      <div className="font-mono text-[10px] text-[var(--ink-faint)] truncate">
                        {d.isCustom ? `Custom ${d.category}` : `${d.os} · ${d.hasTouch ? 'Touch' : 'Pointer'}`}
                      </div>
                    </div>
                  </button>
                  {d.isCustom && (
                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Edit preset ${d.name}`}
                        onClick={() => {
                          setEditingPreset(d);
                          setPresetFormOpen(true);
                        }}
                        className="p-1 border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete preset ${d.name}`}
                        onClick={() => void onDeleteCustomDevicePreset(d.id)}
                        className="p-1 border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-red-500"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {filteredDevices.length === 0 && (
              <div className="col-span-full py-4 text-center font-mono text-xs text-[var(--ink-muted)]">
                {category === 'custom' && !search
                  ? 'No custom device presets saved yet. Click "New Custom Preset" to define one.'
                  : `No device presets match "${search}".`}
              </div>
            )}
          </div>

          {/* Custom Viewport Bar */}
          <form
            onSubmit={handleApplyCustomSize}
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)] text-[11px]"
          >
            <span className="font-mono text-[10px] uppercase font-bold text-[var(--ink-faint)]">
              Custom Viewport:
            </span>
            <label className="inline-flex items-center gap-1 font-mono text-[11px]">
              <span className="text-[var(--ink-muted)]">W</span>
              <input
                type="number"
                aria-label="Custom viewport width"
                min={MIN_VIEWPORT_WIDTH}
                max={MAX_VIEWPORT_WIDTH}
                value={customWidth}
                onChange={(e) => setCustomWidth(e.target.value)}
                className="w-16 px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px] tabular-nums"
              />
            </label>
            <span className="text-[var(--ink-faint)]">×</span>
            <label className="inline-flex items-center gap-1 font-mono text-[11px]">
              <span className="text-[var(--ink-muted)]">H</span>
              <input
                type="number"
                aria-label="Custom viewport height"
                min={MIN_VIEWPORT_HEIGHT}
                max={MAX_VIEWPORT_HEIGHT}
                value={customHeight}
                onChange={(e) => setCustomHeight(e.target.value)}
                className="w-16 px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px] tabular-nums"
              />
            </label>
            <label className="inline-flex items-center gap-1 font-mono text-[11px]">
              <span className="text-[var(--ink-muted)]">DPR</span>
              <input
                type="number"
                aria-label="Device pixel ratio"
                step="0.05"
                min={MIN_DEVICE_SCALE_FACTOR}
                max={MAX_DEVICE_SCALE_FACTOR}
                value={customDpr}
                onChange={(e) => setCustomDpr(e.target.value)}
                className="w-16 px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px] tabular-nums"
              />
            </label>
            <label className="inline-flex items-center gap-1 text-[var(--ink-muted)] cursor-pointer">
              <input type="checkbox" checked={customMobile} onChange={(e) => setCustomMobile(e.target.checked)} />
              <span>Mobile</span>
            </label>
            <label className="inline-flex items-center gap-1 text-[var(--ink-muted)] cursor-pointer">
              <input type="checkbox" checked={customTouch} onChange={(e) => setCustomTouch(e.target.checked)} />
              <span>Touch</span>
            </label>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleRotate()}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[10px] uppercase"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Rotate</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1 px-3 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[10px] font-bold uppercase"
            >
              <Check className="w-3 h-3" aria-hidden="true" />
              <span>Apply Size</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setEditingPreset(null);
                setPresetFormOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[10px] uppercase"
            >
              <Save className="w-3 h-3" aria-hidden="true" />
              <span>Save as Preset</span>
            </button>
          </form>
        </div>
        )
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7">
              <label htmlFor="quick-ua-preset-select" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                User-Agent Preset
              </label>
              <select
                id="quick-ua-preset-select"
                data-testid="quick-ua-preset-select"
                value={matchedUaPreset?.id || 'custom'}
                onChange={(e) => {
                  const found = USER_AGENT_PRESETS.find((u) => u.id === e.target.value);
                  if (found) {
                    setUaInput(found.userAgent);
                    setPlatformInput(found.platform);
                    setUaError(null);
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
              <label htmlFor="quick-ua-platform" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Navigator Platform
              </label>
              <input
                id="quick-ua-platform"
                type="text"
                value={platformInput}
                onChange={(e) => setPlatformInput(e.target.value)}
                placeholder="e.g. MacIntel, Win32, iPhone, Linux armv8l"
                className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="quick-ua-custom-input" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Active / Custom User-Agent String (Applied to Chromium CDP &amp; Middleman Proxy)
            </label>
            <textarea
              id="quick-ua-custom-input"
              data-testid="quick-ua-custom-input"
              rows={2}
              value={uaInput}
              onChange={(e) => {
                setUaInput(e.target.value);
                if (uaError) setUaError(null);
              }}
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
              {onNavigate && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleApplyUserAgent(true)}
                  className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] uppercase"
                >
                  Apply &amp; Open Probe
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                data-testid="quick-ua-apply-btn"
                onClick={() => void handleApplyUserAgent(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Apply User-Agent</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
