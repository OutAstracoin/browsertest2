import React, { useMemo, useState } from 'react';
import { Check, RotateCcw, Save, Search, Trash2 } from 'lucide-react';
import {
  DEVICE_CATEGORIES,
  MAX_DEVICE_SCALE_FACTOR,
  MAX_VIEWPORT_HEIGHT,
  MAX_VIEWPORT_WIDTH,
  MIN_DEVICE_SCALE_FACTOR,
  MIN_VIEWPORT_HEIGHT,
  MIN_VIEWPORT_WIDTH,
  applyDevicePresetToProfile,
  clampDeviceScaleFactor,
  clampViewportDimension,
  filterDevicePresets,
  findMatchingDevicePreset,
  resolveProfileDeviceMetrics,
  rotateDeviceViewport,
  type CustomDevicePresetInput,
  type DeviceCategoryFilter,
} from '../shared/devices';
import type { BrowserProfile, DevicePreset } from '../shared/types';
import { CustomDevicePresetForm } from './CustomDevicePresetForm';
import { DeviceThumbnailPreview } from './DeviceThumbnailPreview';

interface DeviceEmulationSectionProps {
  draft: BrowserProfile;
  customDevicePresets: DevicePreset[];
  onChangeDraft: (change: React.SetStateAction<BrowserProfile>) => void;
  onApplyAndSave: (next: BrowserProfile) => Promise<void>;
  onSaveCustomDevicePreset?: (input: CustomDevicePresetInput) => Promise<DevicePreset>;
  onDeleteCustomDevicePreset?: (id: string) => Promise<void>;
}

export const DeviceEmulationSection: React.FC<DeviceEmulationSectionProps> = ({
  draft,
  customDevicePresets,
  onChangeDraft,
  onApplyAndSave,
  onSaveCustomDevicePreset,
  onDeleteCustomDevicePreset,
}) => {
  const [deviceCategory, setDeviceCategory] = useState<DeviceCategoryFilter>('all');
  const [deviceSearch, setDeviceSearch] = useState('');
  const [syncDeviceFingerprint, setSyncDeviceFingerprint] = useState(true);
  const [customFormOpen, setCustomFormOpen] = useState(false);

  const totalDevicesCount = useMemo(
    () => filterDevicePresets('', 'all', customDevicePresets).length,
    [customDevicePresets],
  );
  const filteredDevices = useMemo(
    () => filterDevicePresets(deviceSearch, deviceCategory, customDevicePresets),
    [deviceSearch, deviceCategory, customDevicePresets],
  );
  const matchedDevice = useMemo(
    () => findMatchingDevicePreset(draft, customDevicePresets),
    [draft, customDevicePresets],
  );
  const draftMetrics = useMemo(() => resolveProfileDeviceMetrics(draft), [draft]);

  return (
    <section
      data-testid="privacy-device-presets-section"
      className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--ink)]">
            Device Emulation &amp; Presets ({totalDevicesCount} Devices)
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Select a phone, tablet, foldable, desktop, crawler, or custom preset to configure Chromium viewport, DPR,
            touch emulation, User-Agent, and matching hardware fingerprint.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={syncDeviceFingerprint}
              onChange={(e) => setSyncDeviceFingerprint(e.target.checked)}
            />
            <span>Sync User-Agent &amp; hardware</span>
          </label>
          <button
            type="button"
            onClick={() => onChangeDraft((prev) => rotateDeviceViewport(prev))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] hover:border-[var(--accent)] text-xs font-mono"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Rotate ({draftMetrics.width}×{draftMetrics.height})
            </span>
          </button>
          {onSaveCustomDevicePreset && (
            <button
              type="button"
              onClick={() => setCustomFormOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-mono font-bold uppercase"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{customFormOpen ? 'Close Creator' : 'Save Custom Preset'}</span>
            </button>
          )}
        </div>
      </div>

      {customFormOpen && onSaveCustomDevicePreset && (
        <div className="p-3.5 border border-[var(--border-strong)] bg-[var(--surface-deep)]">
          <CustomDevicePresetForm
            profile={draft}
            onSave={async (input, applyImmediately) => {
              const saved = await onSaveCustomDevicePreset(input);
              if (applyImmediately) {
                const next = applyDevicePresetToProfile(draft, saved, {
                  syncUserAgent: true,
                  syncFingerprint: true,
                });
                await onApplyAndSave(next);
              }
              setCustomFormOpen(false);
            }}
            onCancel={() => setCustomFormOpen(false)}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {DEVICE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setDeviceCategory(cat.id)}
              className={`px-3 py-1.5 font-mono text-[11px] uppercase border transition-colors ${
                deviceCategory === cat.id
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                  : 'border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {cat.label}
              {cat.id === 'custom' ? ` (${customDevicePresets.length})` : ''}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[var(--ink-faint)] absolute left-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Filter device presets"
            value={deviceSearch}
            onChange={(e) => setDeviceSearch(e.target.value)}
            placeholder="Search iPhone, Fold, iPad, MacBook..."
            className="pl-8 pr-3 py-1.5 w-64 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] text-xs font-mono"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 max-h-[280px] overflow-y-auto pr-1">
        {filteredDevices.map((d) => {
          const isSelected = matchedDevice?.id === d.id;
          return (
            <div
              key={d.id}
              className={`flex items-center gap-2 p-2.5 border transition-colors ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)]'
                  : 'border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink)] hover:border-[var(--accent)]'
              }`}
            >
              <button
                type="button"
                data-testid={`privacy-device-preset-${d.id}`}
                onClick={() =>
                  onChangeDraft((prev) =>
                    applyDevicePresetToProfile(prev, d, {
                      syncUserAgent: syncDeviceFingerprint,
                      syncFingerprint: syncDeviceFingerprint,
                    }),
                  )
                }
                className="flex items-center gap-2.5 flex-1 min-w-0 text-left focus-visible:outline-none"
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
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-bold truncate">{d.name}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />}
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums truncate">
                    {d.width}×{d.height} · @{d.deviceScaleFactor}x
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-faint)] truncate">
                    {d.isCustom ? `Custom ${d.category}` : `${d.os} · ${d.hasTouch ? 'Touch' : 'Desktop'}`}
                  </div>
                </div>
              </button>
              {d.isCustom && onDeleteCustomDevicePreset && (
                <button
                  type="button"
                  aria-label={`Delete custom preset ${d.name}`}
                  onClick={() => void onDeleteCustomDevicePreset(d.id)}
                  className="p-1 text-[var(--ink-muted)] hover:text-red-500 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Fine-Grained Viewport / DPR / Touch Controls */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-[var(--border)]">
        <div>
          <label htmlFor="device-vp-w" className="block text-xs text-slate-500 mb-1">
            Viewport Width (px)
          </label>
          <input
            id="device-vp-w"
            type="number"
            min={MIN_VIEWPORT_WIDTH}
            max={MAX_VIEWPORT_WIDTH}
            value={draft.viewportWidth}
            onChange={(e) => {
              const w = clampViewportDimension(e.target.value, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH, draft.viewportWidth);
              onChangeDraft({
                ...draft,
                devicePresetId: undefined,
                viewportWidth: w,
                fingerprint: { ...draft.fingerprint, screenWidth: w },
              });
            }}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono tabular-nums"
          />
        </div>
        <div>
          <label htmlFor="device-vp-h" className="block text-xs text-slate-500 mb-1">
            Viewport Height (px)
          </label>
          <input
            id="device-vp-h"
            type="number"
            min={MIN_VIEWPORT_HEIGHT}
            max={MAX_VIEWPORT_HEIGHT}
            value={draft.viewportHeight}
            onChange={(e) => {
              const h = clampViewportDimension(
                e.target.value,
                MIN_VIEWPORT_HEIGHT,
                MAX_VIEWPORT_HEIGHT,
                draft.viewportHeight,
              );
              onChangeDraft({
                ...draft,
                devicePresetId: undefined,
                viewportHeight: h,
                fingerprint: { ...draft.fingerprint, screenHeight: h },
              });
            }}
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono tabular-nums"
          />
        </div>
        <div>
          <label htmlFor="device-dpr" className="block text-xs text-slate-500 mb-1">
            Pixel Ratio (DPR)
          </label>
          <input
            id="device-dpr"
            type="number"
            step="0.05"
            min={MIN_DEVICE_SCALE_FACTOR}
            max={MAX_DEVICE_SCALE_FACTOR}
            value={String(draftMetrics.deviceScaleFactor)}
            onChange={(e) =>
              onChangeDraft({ ...draft, deviceScaleFactor: clampDeviceScaleFactor(e.target.value, 1) })
            }
            className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-2.5 py-1.5 text-xs font-mono tabular-nums"
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer pt-5">
          <input
            type="checkbox"
            checked={draftMetrics.isMobile}
            onChange={(e) => onChangeDraft({ ...draft, isMobile: e.target.checked })}
          />
          <span>Mobile Viewport</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer pt-5">
          <input
            type="checkbox"
            checked={draftMetrics.hasTouch}
            onChange={(e) => onChangeDraft({ ...draft, hasTouch: e.target.checked })}
          />
          <span>Touch Emulation</span>
        </label>
      </div>
    </section>
  );
};
