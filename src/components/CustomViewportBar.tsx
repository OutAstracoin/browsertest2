import React from 'react';
import { Check, RotateCcw, Save } from 'lucide-react';
import {
  MAX_DEVICE_SCALE_FACTOR,
  MAX_VIEWPORT_HEIGHT,
  MAX_VIEWPORT_WIDTH,
  MIN_DEVICE_SCALE_FACTOR,
  MIN_VIEWPORT_HEIGHT,
  MIN_VIEWPORT_WIDTH,
} from '../shared/devices';

interface CustomViewportBarProps {
  customWidth: string;
  customHeight: string;
  customDpr: string;
  customMobile: boolean;
  customTouch: boolean;
  saving: boolean;
  onChangeWidth: (value: string) => void;
  onChangeHeight: (value: string) => void;
  onChangeDpr: (value: string) => void;
  onChangeMobile: (value: boolean) => void;
  onChangeTouch: (value: boolean) => void;
  onRotate: () => void;
  onApply: (e: React.FormEvent) => void;
  onSaveAsPreset: () => void;
}

export const CustomViewportBar: React.FC<CustomViewportBarProps> = ({
  customWidth,
  customHeight,
  customDpr,
  customMobile,
  customTouch,
  saving,
  onChangeWidth,
  onChangeHeight,
  onChangeDpr,
  onChangeMobile,
  onChangeTouch,
  onRotate,
  onApply,
  onSaveAsPreset,
}) => {
  return (
    <form
      onSubmit={onApply}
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
          onChange={(e) => onChangeWidth(e.target.value)}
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
          onChange={(e) => onChangeHeight(e.target.value)}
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
          onChange={(e) => onChangeDpr(e.target.value)}
          className="w-16 px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px] tabular-nums"
        />
      </label>
      <label className="inline-flex items-center gap-1 text-[var(--ink-muted)] cursor-pointer">
        <input type="checkbox" checked={customMobile} onChange={(e) => onChangeMobile(e.target.checked)} />
        <span>Mobile</span>
      </label>
      <label className="inline-flex items-center gap-1 text-[var(--ink-muted)] cursor-pointer">
        <input type="checkbox" checked={customTouch} onChange={(e) => onChangeTouch(e.target.checked)} />
        <span>Touch</span>
      </label>
      <button
        type="button"
        disabled={saving}
        onClick={onRotate}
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
        onClick={onSaveAsPreset}
        className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[10px] uppercase"
      >
        <Save className="w-3 h-3" aria-hidden="true" />
        <span>Save as Preset</span>
      </button>
    </form>
  );
};
