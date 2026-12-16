import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEVICE_CATEGORIES,
  applyDevicePresetToProfile,
  filterDevicePresets,
  findMatchingDevicePreset,
  resolveProfileDeviceMetrics,
  type CustomDevicePresetInput,
  type DeviceCategoryFilter,
} from '../shared/devices';
import type { BrowserProfile, DeviceCategory, DevicePreset } from '../shared/types';
import { CustomDevicePresetForm } from './CustomDevicePresetForm';
import { DeviceThumbnailPreview } from './DeviceThumbnailPreview';

interface DeviceEmulationMenuProps {
  profile: BrowserProfile;
  customDevicePresets: DevicePreset[];
  onApplyDeviceProfile: (updated: BrowserProfile, options?: { reload?: boolean; toast?: string }) => Promise<void>;
  onSaveCustomDevicePreset: (input: CustomDevicePresetInput) => Promise<DevicePreset>;
  onDeleteCustomDevicePreset: (id: string) => Promise<void>;
}

const COMPACT_TAB_LABELS: Record<DeviceCategoryFilter, string> = {
  all: 'All',
  custom: 'Custom',
  mobile: 'Mobile',
  tablet: 'Tablet',
  foldable: 'Foldable',
  desktop: 'Desktop',
  bot: 'Bots',
};

const SECTION_META: Array<{ id: 'custom' | DeviceCategory; title: string; subtitle: string }> = [
  { id: 'custom', title: 'Saved Custom Presets', subtitle: 'User-defined viewports, DPR & User-Agents' },
  { id: 'mobile', title: 'Mobile Phones', subtitle: 'iOS & Android handsets' },
  { id: 'tablet', title: 'Tablets', subtitle: 'iPadOS, Android & Windows slates' },
  { id: 'foldable', title: 'Foldable & Dual-Screen', subtitle: 'Unfolded, cover, clamshell & hinged viewports' },
  { id: 'desktop', title: 'Desktop & Laptops', subtitle: 'Standard, Retina & ultrawide displays' },
  { id: 'bot', title: 'Bots & Crawlers', subtitle: 'Search indexers & headless crawlers' },
];

export const DeviceEmulationMenu: React.FC<DeviceEmulationMenuProps> = ({
  profile,
  customDevicePresets,
  onApplyDeviceProfile,
  onSaveCustomDevicePreset,
  onDeleteCustomDevicePreset,
}) => {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<DeviceCategoryFilter>('all');
  const [search, setSearch] = useState('');
  const [syncFingerprint, setSyncFingerprint] = useState(true);
  const [formMode, setFormMode] = useState<'none' | 'create' | 'edit'>('none');
  const [editingPreset, setEditingPreset] = useState<DevicePreset | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const matchedDevice = useMemo(
    () => findMatchingDevicePreset(profile, customDevicePresets),
    [profile, customDevicePresets],
  );
  const metrics = useMemo(() => resolveProfileDeviceMetrics(profile), [profile]);

  const activeTriggerCategory: DeviceCategory =
    matchedDevice?.category ??
    (metrics.width <= 480 ? 'mobile' : metrics.width <= 1024 ? 'tablet' : 'desktop');

  const categoryCounts = useMemo(() => {
    const all = filterDevicePresets('', 'all', customDevicePresets);
    return {
      all: all.length,
      custom: customDevicePresets.length,
      mobile: all.filter((d) => !d.isCustom && d.category === 'mobile').length,
      tablet: all.filter((d) => !d.isCustom && d.category === 'tablet').length,
      foldable: all.filter((d) => !d.isCustom && d.category === 'foldable').length,
      desktop: all.filter((d) => !d.isCustom && d.category === 'desktop').length,
      bot: all.filter((d) => !d.isCustom && d.category === 'bot').length,
    };
  }, [customDevicePresets]);

  const filteredPresets = useMemo(
    () => filterDevicePresets(search, category, customDevicePresets),
    [search, category, customDevicePresets],
  );

  const groupedSections = useMemo(() => {
    if (category !== 'all') {
      const meta = SECTION_META.find((s) => s.id === category);
      return [
        {
          id: category,
          title: meta?.title || 'Devices',
          subtitle: meta?.subtitle || '',
          items: filteredPresets,
        },
      ];
    }

    const customItems = filteredPresets.filter((d) => d.isCustom);
    const builtInItems = filteredPresets.filter((d) => !d.isCustom);

    const sections: Array<{ id: string; title: string; subtitle: string; items: DevicePreset[] }> = [];
    if (customItems.length > 0) {
      sections.push({
        id: 'custom',
        title: SECTION_META[0].title,
        subtitle: SECTION_META[0].subtitle,
        items: customItems,
      });
    }
    for (const meta of SECTION_META.slice(1)) {
      const items = builtInItems.filter((d) => d.category === meta.id);
      if (items.length > 0) {
        sections.push({
          id: meta.id,
          title: meta.title,
          subtitle: meta.subtitle,
          items,
        });
      }
    }
    return sections;
  }, [category, filteredPresets]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setFormMode('none');
        setEditingPreset(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (formMode !== 'none') {
          setFormMode('none');
          setEditingPreset(null);
        } else {
          setOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, formMode]);

  const handleSelectPreset = async (preset: DevicePreset) => {
    setBusyId(preset.id);
    try {
      const next = applyDevicePresetToProfile(profile, preset, {
        syncUserAgent: syncFingerprint,
        syncFingerprint,
      });
      await onApplyDeviceProfile(next, {
        reload: true,
        toast: `Emulating ${preset.name} (${preset.width}×${preset.height} @${preset.deviceScaleFactor}x)`,
      });
      setOpen(false);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCustom = async (input: CustomDevicePresetInput, applyImmediately: boolean) => {
    const saved = await onSaveCustomDevicePreset(input);
    if (applyImmediately) {
      const next = applyDevicePresetToProfile(profile, saved, {
        syncUserAgent: true,
        syncFingerprint: true,
      });
      await onApplyDeviceProfile(next, {
        reload: true,
        toast: `Saved & emulating "${saved.name}" (${saved.width}×${saved.height} @${saved.deviceScaleFactor}x)`,
      });
      setOpen(false);
    }
    setFormMode('none');
    setEditingPreset(null);
    setCategory('custom');
  };

  const handleDeleteCustom = async (preset: DevicePreset) => {
    setBusyId(preset.id);
    try {
      await onDeleteCustomDevicePreset(preset.id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id="viewport-preset-select"
        data-testid="viewport-preset-select"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Device emulation preset selector"
        onClick={() => {
          setOpen((prev) => !prev);
          if (open) {
            setFormMode('none');
            setEditingPreset(null);
          }
        }}
        className={`inline-flex items-center gap-2 px-2.5 py-1 border font-mono text-[11px] text-[var(--ink)] transition-colors max-w-[250px] whitespace-nowrap ${
          open
            ? 'border-[var(--accent)] bg-[var(--accent-dim)]'
            : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)]'
        }`}
      >
        <DeviceThumbnailPreview
          width={metrics.width}
          height={metrics.height}
          category={activeTriggerCategory}
          foldVariant={matchedDevice?.foldVariant}
          isCustom={matchedDevice?.isCustom}
          active
          size="xs"
        />
        <span className="truncate font-medium">
          {matchedDevice ? matchedDevice.name : `Custom (${metrics.width}×${metrics.height})`}
        </span>
        <span className="text-[10px] text-[var(--ink-muted)] tabular-nums shrink-0">
          @{metrics.deviceScaleFactor}x
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Device Emulation Presets"
          data-testid="device-emulation-popover"
          className="absolute right-0 lg:left-0 lg:right-auto top-full mt-1.5 z-50 w-[min(94vw,720px)] border-2 border-[var(--border-strong)] bg-[var(--surface-deep)] shadow-[0_18px_48px_rgba(0,0,0,0.45)] p-3.5 space-y-3"
        >
          {formMode !== 'none' ? (
            <CustomDevicePresetForm
              profile={profile}
              editingPreset={formMode === 'edit' ? editingPreset : null}
              onSave={handleSaveCustom}
              onCancel={() => {
                setFormMode('none');
                setEditingPreset(null);
              }}
            />
          ) : (
            <>
              {/* Top Search & Create Custom Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className="w-3.5 h-3.5 text-[var(--ink-faint)] absolute left-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    aria-label="Search device emulation presets"
                    data-testid="device-menu-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search iPhone, iPad, Fold, 390x844, @3x..."
                    className="w-full pl-8 pr-7 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px]"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Clear device search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--ink-faint)] hover:text-[var(--ink)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)] cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={syncFingerprint}
                    onChange={(e) => setSyncFingerprint(e.target.checked)}
                  />
                  <span>Sync UA &amp; HW</span>
                </label>

                <button
                  type="button"
                  data-testid="open-custom-preset-creator"
                  onClick={() => {
                    setEditingPreset(null);
                    setFormMode('create');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap shrink-0 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>New Custom Preset</span>
                </button>
              </div>

              {/* Categorized Filter Tabs */}
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="tablist"
                aria-label="Device emulation categories"
              >
                {DEVICE_CATEGORIES.map((cat) => {
                  const count = categoryCounts[cat.id];
                  const isActive = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`device-menu-tab-${cat.id}`}
                      onClick={() => setCategory(cat.id)}
                      className={`px-2.5 py-1 font-mono text-[10px] uppercase border whitespace-nowrap transition-colors ${
                        isActive
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {COMPACT_TAB_LABELS[cat.id]} ({count})
                    </button>
                  );
                })}
              </div>

              {/* Categorized Preset Cards with Proportional Thumbnail Previews */}
              <div className="max-h-[380px] overflow-y-auto pr-1 space-y-4">
                {groupedSections.map((section) => (
                  <div key={section.id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-1">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wide text-[var(--ink)]">
                        {section.title}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ink-faint)]">
                        {section.subtitle}
                      </span>
                    </div>

                    {section.items.length === 0 ? (
                      <div className="py-5 px-4 border border-dashed border-[var(--border-strong)] bg-[var(--surface)] text-center space-y-2">
                        <p className="font-mono text-xs text-[var(--ink-muted)]">
                          {category === 'custom' && !search
                            ? 'No custom device presets saved yet.'
                            : `No device presets match "${search}".`}
                        </p>
                        {category === 'custom' && !search && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPreset(null);
                              setFormMode('create');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[10px] font-bold uppercase"
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                            <span>Define Custom Device Preset</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {section.items.map((preset) => {
                          const isSelected = matchedDevice?.id === preset.id;
                          return (
                            <div
                              key={preset.id}
                              className={`flex items-center gap-2 p-2 border transition-colors ${
                                isSelected
                                  ? 'border-[var(--accent)] bg-[var(--accent-dim)]'
                                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]'
                              }`}
                            >
                              <button
                                type="button"
                                disabled={busyId !== null}
                                data-testid={`device-menu-option-${preset.id}`}
                                onClick={() => void handleSelectPreset(preset)}
                                className="flex items-center gap-2.5 flex-1 min-w-0 text-left focus-visible:outline-none"
                              >
                                <DeviceThumbnailPreview
                                  width={preset.width}
                                  height={preset.height}
                                  category={preset.category}
                                  foldVariant={preset.foldVariant}
                                  isCustom={preset.isCustom}
                                  active={isSelected}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-bold text-[var(--ink)] truncate">
                                      {preset.name}
                                    </span>
                                    {isSelected && (
                                      <Check
                                        className="w-3.5 h-3.5 text-[var(--accent)] shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </div>
                                  <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums truncate">
                                    {preset.width}×{preset.height} · @{preset.deviceScaleFactor}x ·{' '}
                                    {preset.hasTouch ? 'Touch' : 'Pointer'}
                                  </div>
                                  <div className="font-mono text-[10px] text-[var(--ink-faint)] truncate">
                                    {preset.isCustom
                                      ? `Custom ${preset.category} · ${preset.platform}`
                                      : `${preset.os} · ${preset.browser}`}
                                  </div>
                                </div>
                              </button>

                              {preset.isCustom && (
                                <div className="flex flex-col gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={busyId !== null}
                                    aria-label={`Edit custom preset ${preset.name}`}
                                    data-testid={`edit-custom-preset-${preset.id}`}
                                    onClick={() => {
                                      setEditingPreset(preset);
                                      setFormMode('edit');
                                    }}
                                    className="p-1 border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId !== null}
                                    aria-label={`Delete custom preset ${preset.name}`}
                                    data-testid={`delete-custom-preset-${preset.id}`}
                                    onClick={() => void handleDeleteCustom(preset)}
                                    className="p-1 border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-red-500 hover:border-red-500/60"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
