import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Pencil,
  Plus,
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
  MAX_VIEWPORT_HEIGHT,
  MAX_VIEWPORT_WIDTH,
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
import { CustomViewportBar } from './CustomViewportBar';
import { DeviceThumbnailPreview } from './DeviceThumbnailPreview';
import { UserAgentSwitcherTab } from './UserAgentSwitcherTab';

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

            <CustomViewportBar
              customWidth={customWidth}
              customHeight={customHeight}
              customDpr={customDpr}
              customMobile={customMobile}
              customTouch={customTouch}
              saving={saving}
              onChangeWidth={setCustomWidth}
              onChangeHeight={setCustomHeight}
              onChangeDpr={setCustomDpr}
              onChangeMobile={setCustomMobile}
              onChangeTouch={setCustomTouch}
              onRotate={() => void handleRotate()}
              onApply={handleApplyCustomSize}
              onSaveAsPreset={() => {
                setEditingPreset(null);
                setPresetFormOpen(true);
              }}
            />
          </div>
        )
      ) : (
        <UserAgentSwitcherTab
          uaInput={uaInput}
          platformInput={platformInput}
          uaError={uaError}
          saving={saving}
          onChangeUa={(value) => {
            setUaInput(value);
            if (uaError) setUaError(null);
          }}
          onChangePlatform={setPlatformInput}
          onApplyUserAgent={handleApplyUserAgent}
          hasNavigateCallback={Boolean(onNavigate)}
        />
      )}
    </div>
  );
};
