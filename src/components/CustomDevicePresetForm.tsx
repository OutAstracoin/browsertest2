import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Save, SlidersHorizontal, X } from 'lucide-react';
import {
  MAX_DEVICE_SCALE_FACTOR,
  MAX_VIEWPORT_HEIGHT,
  MAX_VIEWPORT_WIDTH,
  MIN_DEVICE_SCALE_FACTOR,
  MIN_VIEWPORT_HEIGHT,
  MIN_VIEWPORT_WIDTH,
  USER_AGENT_PRESETS,
  resolveProfileDeviceMetrics,
  validateAndNormalizeCustomDevicePreset,
  type CustomDevicePresetInput,
} from '../shared/devices';
import type { BrowserProfile, DeviceCategory, DeviceFoldVariant, DevicePreset } from '../shared/types';
import { DeviceThumbnailPreview } from './DeviceThumbnailPreview';

interface CustomDevicePresetFormProps {
  profile: BrowserProfile;
  editingPreset?: DevicePreset | null;
  initialValues?: Partial<CustomDevicePresetInput>;
  onSave: (input: CustomDevicePresetInput, applyImmediately: boolean) => Promise<void>;
  onCancel: () => void;
}

const QUICK_DPR_VALUES = [1, 1.5, 2, 2.625, 3, 4];

const CATEGORY_OPTIONS: Array<{ value: DeviceCategory; label: string }> = [
  { value: 'mobile', label: 'Mobile' },
  { value: 'tablet', label: 'Tablet' },
  { value: 'foldable', label: 'Foldable' },
  { value: 'desktop', label: 'Desktop' },
  { value: 'bot', label: 'Bot / CLI' },
];

const FOLD_VARIANT_OPTIONS: Array<{ value: DeviceFoldVariant; label: string }> = [
  { value: 'book', label: 'Book (Unfolded)' },
  { value: 'cover', label: 'Cover Display' },
  { value: 'clamshell', label: 'Clamshell Flip' },
  { value: 'dual-screen', label: 'Dual-Screen Hinge' },
];

export const CustomDevicePresetForm: React.FC<CustomDevicePresetFormProps> = ({
  profile,
  editingPreset = null,
  initialValues,
  onSave,
  onCancel,
}) => {
  const currentMetrics = useMemo(() => resolveProfileDeviceMetrics(profile), [profile]);

  const [name, setName] = useState(editingPreset?.name ?? initialValues?.name ?? '');
  const [category, setCategory] = useState<DeviceCategory>(
    editingPreset?.category ??
      initialValues?.category ??
      (currentMetrics.width <= 480 ? 'mobile' : currentMetrics.width <= 1024 ? 'tablet' : 'desktop'),
  );
  const [foldVariant, setFoldVariant] = useState<DeviceFoldVariant>(
    editingPreset?.foldVariant ?? initialValues?.foldVariant ?? 'book',
  );
  const [widthInput, setWidthInput] = useState(
    String(editingPreset?.width ?? initialValues?.width ?? currentMetrics.width),
  );
  const [heightInput, setHeightInput] = useState(
    String(editingPreset?.height ?? initialValues?.height ?? currentMetrics.height),
  );
  const [dprInput, setDprInput] = useState(
    String(editingPreset?.deviceScaleFactor ?? initialValues?.deviceScaleFactor ?? currentMetrics.deviceScaleFactor),
  );
  const [userAgent, setUserAgent] = useState(
    editingPreset?.userAgent ?? initialValues?.userAgent ?? profile.userAgent,
  );
  const [platform, setPlatform] = useState(
    editingPreset?.platform ?? initialValues?.platform ?? profile.fingerprint.platform,
  );
  const [isMobile, setIsMobile] = useState(
    editingPreset?.isMobile ?? initialValues?.isMobile ?? currentMetrics.isMobile,
  );
  const [hasTouch, setHasTouch] = useState(
    editingPreset?.hasTouch ?? initialValues?.hasTouch ?? currentMetrics.hasTouch,
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const previewWidth = Number(widthInput) || currentMetrics.width;
  const previewHeight = Number(heightInput) || currentMetrics.height;
  const previewDpr = Number(dprInput) || 1;

  const handleCategoryChange = (nextCategory: DeviceCategory) => {
    setCategory(nextCategory);
    if (!editingPreset) {
      const mobileLike = nextCategory === 'mobile' || nextCategory === 'tablet' || nextCategory === 'foldable';
      setIsMobile(mobileLike);
      setHasTouch(mobileLike);
    }
  };

  const handleSwapDimensions = () => {
    setWidthInput(heightInput);
    setHeightInput(widthInput);
  };

  const handleCopyCurrentViewport = () => {
    setWidthInput(String(currentMetrics.width));
    setHeightInput(String(currentMetrics.height));
    setDprInput(String(currentMetrics.deviceScaleFactor));
    setIsMobile(currentMetrics.isMobile);
    setHasTouch(currentMetrics.hasTouch);
    setUserAgent(profile.userAgent);
    setPlatform(profile.fingerprint.platform);
    setError(null);
  };

  const submitPreset = async (applyImmediately: boolean) => {
    const payload: CustomDevicePresetInput = {
      ...(editingPreset ? { id: editingPreset.id } : {}),
      name,
      category,
      width: Number(widthInput),
      height: Number(heightInput),
      deviceScaleFactor: Number(dprInput),
      userAgent,
      platform,
      isMobile,
      hasTouch,
      vendor: editingPreset?.vendor || 'Custom',
      os: editingPreset?.os || (isMobile ? 'Mobile OS' : 'Desktop OS'),
      browser: editingPreset?.browser || 'Custom UA',
      ...(category === 'foldable' ? { foldVariant } : {}),
    };

    const validated = validateAndNormalizeCustomDevicePreset(payload);
    if (!validated.valid) {
      setError(validated.error);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSave(payload, applyImmediately);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save custom device preset.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      data-testid="custom-device-preset-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submitPreset(true);
      }}
      className="space-y-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
          <h3 className="font-mono text-xs font-bold uppercase text-[var(--ink)] truncate">
            {editingPreset ? `Edit Custom Preset · ${editingPreset.name}` : 'Create Custom Device Preset'}
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyCurrentViewport}
            className="px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
          >
            Use Active Viewport
          </button>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel custom preset form"
            className="p-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="custom-preset-error"
          className="px-3 py-2 border border-red-500/50 bg-red-500/10 font-mono text-[11px] text-red-600 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        {/* Left: Form fields */}
        <div className="md:col-span-9 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-6">
              <label htmlFor="custom-preset-name" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Preset Name
              </label>
              <input
                id="custom-preset-name"
                data-testid="custom-preset-name"
                type="text"
                maxLength={64}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. QA Foldable Kiosk"
                className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="custom-preset-category" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Category
              </label>
              <select
                id="custom-preset-category"
                data-testid="custom-preset-category"
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as DeviceCategory)}
                className="w-full px-2 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {category === 'foldable' ? (
              <div className="sm:col-span-3">
                <label htmlFor="custom-preset-fold" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Hinge Layout
                </label>
                <select
                  id="custom-preset-fold"
                  data-testid="custom-preset-fold"
                  value={foldVariant}
                  onChange={(e) => setFoldVariant(e.target.value as DeviceFoldVariant)}
                  className="w-full px-2 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
                >
                  {FOLD_VARIANT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="sm:col-span-3">
                <label htmlFor="custom-preset-platform" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Platform
                </label>
                <input
                  id="custom-preset-platform"
                  type="text"
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  placeholder="Linux armv8l"
                  className="w-full px-2 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs"
                />
              </div>
            )}
          </div>

          {/* Viewport Dimensions & DPR */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
            <div className="sm:col-span-3">
              <label htmlFor="custom-preset-width" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1 whitespace-nowrap">
                Width (px)
              </label>
              <input
                id="custom-preset-width"
                data-testid="custom-preset-width"
                type="number"
                min={MIN_VIEWPORT_WIDTH}
                max={MAX_VIEWPORT_WIDTH}
                value={widthInput}
                onChange={(e) => setWidthInput(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs tabular-nums"
              />
            </div>

            <div className="sm:col-span-1 flex justify-center sm:pt-5">
              <button
                type="button"
                onClick={handleSwapDimensions}
                aria-label="Swap width and height"
                title="Swap width and height"
                className="p-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="custom-preset-height" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1 whitespace-nowrap">
                Height (px)
              </label>
              <input
                id="custom-preset-height"
                data-testid="custom-preset-height"
                type="number"
                min={MIN_VIEWPORT_HEIGHT}
                max={MAX_VIEWPORT_HEIGHT}
                value={heightInput}
                onChange={(e) => setHeightInput(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs tabular-nums"
              />
            </div>

            <div className="sm:col-span-5">
              <label htmlFor="custom-preset-dpr" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1 whitespace-nowrap">
                Pixel Ratio (DPR)
              </label>
              <input
                id="custom-preset-dpr"
                data-testid="custom-preset-dpr"
                type="number"
                step="0.05"
                min={MIN_DEVICE_SCALE_FACTOR}
                max={MAX_DEVICE_SCALE_FACTOR}
                value={dprInput}
                onChange={(e) => setDprInput(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs tabular-nums"
              />
              <div className="flex flex-wrap items-center gap-1 mt-1.5">
                {QUICK_DPR_VALUES.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDprInput(String(val))}
                    className={`px-1.5 py-0.5 font-mono text-[9px] border whitespace-nowrap transition-colors ${
                      Number(dprInput) === val
                        ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-faint)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {val}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* User-Agent String + Template Quick Fill */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="custom-preset-ua" className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                User-Agent String
              </label>
              <select
                aria-label="Fill User-Agent from template"
                defaultValue=""
                onChange={(e) => {
                  const found = USER_AGENT_PRESETS.find((u) => u.id === e.target.value);
                  if (found) {
                    setUserAgent(found.userAgent);
                    setPlatform(found.platform);
                    setError(null);
                  }
                }}
                className="px-2 py-0.5 border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] font-mono text-[10px] max-w-[220px]"
              >
                <option value="">Insert UA template…</option>
                {USER_AGENT_PRESETS.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.shortLabel}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              id="custom-preset-ua"
              data-testid="custom-preset-ua"
              rows={2}
              value={userAgent}
              onChange={(e) => {
                setUserAgent(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Mozilla/5.0 (...)"
              className="w-full px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <label className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] cursor-pointer select-none">
              <input type="checkbox" checked={isMobile} onChange={(e) => setIsMobile(e.target.checked)} />
              <span>Mobile viewport</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--ink-muted)] cursor-pointer select-none">
              <input type="checkbox" checked={hasTouch} onChange={(e) => setHasTouch(e.target.checked)} />
              <span>Touch emulation</span>
            </label>
          </div>
        </div>

        {/* Right: Live Proportional Hardware Thumbnail Preview */}
        <div className="md:col-span-3 border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col items-center justify-center gap-2 text-center">
          <DeviceThumbnailPreview
            width={previewWidth}
            height={previewHeight}
            category={category}
            foldVariant={category === 'foldable' ? foldVariant : undefined}
            isCustom
            active
            size="lg"
          />
          <div className="space-y-0.5 max-w-full">
            <div className="font-mono text-[11px] font-bold text-[var(--ink)] truncate max-w-[140px]">
              {name.trim() || 'Untitled Preset'}
            </div>
            <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
              {previewWidth}×{previewHeight} · @{previewDpr}x
            </div>
            <div className="font-mono text-[10px] text-[var(--ink-faint)]">
              {category.charAt(0).toUpperCase() + category.slice(1)} · {hasTouch ? 'Touch' : 'Pointer'}
            </div>
          </div>
        </div>
      </div>

      {/* Action Footer */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] font-mono text-[11px] uppercase whitespace-nowrap"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={submitting}
          data-testid="custom-preset-save-only-btn"
          onClick={() => void submitPreset(false)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] uppercase whitespace-nowrap"
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Save Only</span>
        </button>
        <button
          type="submit"
          disabled={submitting}
          data-testid="custom-preset-save-apply-btn"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap"
        >
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{editingPreset ? 'Update & Apply' : 'Save & Apply'}</span>
        </button>
      </div>
    </form>
  );
};
