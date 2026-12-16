import React from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import type { DevicePreset } from '../shared/types';
import { DeviceThumbnailPreview } from './DeviceThumbnailPreview';

interface DevicePresetCardProps {
  preset: DevicePreset;
  selected: boolean;
  busy: boolean;
  onSelect: (preset: DevicePreset) => void;
  onEdit: (preset: DevicePreset) => void;
  onDelete: (preset: DevicePreset) => void;
}

export const DevicePresetCard: React.FC<DevicePresetCardProps> = ({
  preset,
  selected,
  busy,
  onSelect,
  onEdit,
  onDelete,
}) => {
  return (
    <div
      className={`flex items-center gap-2 p-2 border transition-colors ${
        selected
          ? 'border-[var(--accent)] bg-[var(--accent-dim)]'
          : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]'
      }`}
    >
      <button
        type="button"
        disabled={busy}
        data-testid={`device-menu-option-${preset.id}`}
        onClick={() => onSelect(preset)}
        className="flex items-center gap-2.5 flex-1 min-w-0 text-left focus-visible:outline-none"
      >
        <DeviceThumbnailPreview
          width={preset.width}
          height={preset.height}
          category={preset.category}
          foldVariant={preset.foldVariant}
          isCustom={preset.isCustom}
          active={selected}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-[var(--ink)] truncate">{preset.name}</span>
            {selected && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums truncate">
            {preset.width}×{preset.height} · @{preset.deviceScaleFactor}x ·{' '}
            {preset.hasTouch ? 'Touch' : 'Pointer'}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-faint)] truncate">
            {preset.isCustom ? `Custom ${preset.category} · ${preset.platform}` : `${preset.os} · ${preset.browser}`}
          </div>
        </div>
      </button>

      {preset.isCustom && (
        <div className="flex flex-col gap-1 shrink-0">
          <button
            type="button"
            disabled={busy}
            aria-label={`Edit custom preset ${preset.name}`}
            data-testid={`edit-custom-preset-${preset.id}`}
            onClick={() => onEdit(preset)}
            className="p-1 border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]"
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={busy}
            aria-label={`Delete custom preset ${preset.name}`}
            data-testid={`delete-custom-preset-${preset.id}`}
            onClick={() => onDelete(preset)}
            className="p-1 border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-red-500 hover:border-red-500/60"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};
