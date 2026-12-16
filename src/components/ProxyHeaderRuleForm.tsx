import React from 'react';
import { Globe, Layers, Plus, ShieldAlert, X } from 'lucide-react';
import type { ProxyHeaderScope } from '../shared/types';

const QUICK_HEADER_PRESETS: Array<{ name: string; sampleValue: string }> = [
  { name: 'X-QA-Trace', sampleValue: 'prism-e2e-trace' },
  { name: 'X-Environment', sampleValue: 'staging' },
  { name: 'X-API-Key', sampleValue: 'qa-key-demo' },
  { name: 'Accept-Language', sampleValue: 'en-US,en;q=0.9' },
  { name: 'X-Forwarded-For', sampleValue: '203.0.113.42' },
];

interface ProxyHeaderRuleFormProps {
  editingId: string | null;
  scope: ProxyHeaderScope;
  domainPattern: string;
  name: string;
  value: string;
  overwrite: boolean;
  note: string;
  saving: boolean;
  formError: string | null;
  onChangeScope: (scope: ProxyHeaderScope) => void;
  onChangeDomainPattern: (value: string) => void;
  onChangeName: (value: string) => void;
  onChangeValue: (value: string) => void;
  onChangeOverwrite: (value: boolean) => void;
  onChangeNote: (value: string) => void;
  onApplyPreset: (presetName: string, sampleValue: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancelEdit: () => void;
}

export const ProxyHeaderRuleForm: React.FC<ProxyHeaderRuleFormProps> = ({
  editingId,
  scope,
  domainPattern,
  name,
  value,
  overwrite,
  note,
  saving,
  formError,
  onChangeScope,
  onChangeDomainPattern,
  onChangeName,
  onChangeValue,
  onChangeOverwrite,
  onChangeNote,
  onApplyPreset,
  onSubmit,
  onCancelEdit,
}) => {
  return (
    <form
      onSubmit={onSubmit}
      className="p-3 border border-[var(--border-strong)] bg-[var(--surface-deep)]/60 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
            {editingId ? 'Edit Header Rule' : 'New Persistent Header Rule'}
          </span>
          <div className="inline-flex border border-[var(--border-strong)]" role="group" aria-label="Injection target scope">
            <button
              type="button"
              data-testid="header-scope-all"
              aria-pressed={scope === 'all'}
              onClick={() => onChangeScope('all')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 font-mono text-[10px] uppercase transition-colors ${
                scope === 'all'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                  : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Layers className="w-3 h-3" aria-hidden="true" />
              <span>All Requests (*)</span>
            </button>
            <button
              type="button"
              data-testid="header-scope-domain"
              aria-pressed={scope === 'domain'}
              onClick={() => onChangeScope('domain')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 font-mono text-[10px] uppercase border-l border-[var(--border-strong)] transition-colors ${
                scope === 'domain'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                  : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Globe className="w-3 h-3" aria-hidden="true" />
              <span>Specific Domain</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="font-mono text-[10px] text-[var(--ink-faint)] mr-1">Presets:</span>
          {QUICK_HEADER_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => onApplyPreset(preset.name, preset.sampleValue)}
              className="px-1.5 py-0.5 border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
        {scope === 'domain' && (
          <div className="sm:col-span-3">
            <label
              htmlFor="proxy-hdr-domain"
              className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
            >
              Domain Pattern(s)
            </label>
            <input
              id="proxy-hdr-domain"
              data-testid="proxy-header-domain-input"
              type="text"
              value={domainPattern}
              onChange={(e) => onChangeDomainPattern(e.target.value)}
              placeholder="127.0.0.1, *.example.com"
              className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        )}

        <div className={scope === 'domain' ? 'sm:col-span-3' : 'sm:col-span-4'}>
          <label
            htmlFor="proxy-hdr-name"
            className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
          >
            Header Name
          </label>
          <input
            id="proxy-hdr-name"
            data-testid="proxy-header-name-input"
            type="text"
            value={name}
            onChange={(e) => onChangeName(e.target.value)}
            placeholder="X-QA-Trace"
            className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className={scope === 'domain' ? 'sm:col-span-4' : 'sm:col-span-5'}>
          <label
            htmlFor="proxy-hdr-value"
            className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
          >
            Header Value
          </label>
          <input
            id="proxy-hdr-value"
            data-testid="proxy-header-value-input"
            type="text"
            value={value}
            onChange={(e) => onChangeValue(e.target.value)}
            placeholder="prism-session-42"
            className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className={scope === 'domain' ? 'sm:col-span-2 flex gap-1.5' : 'sm:col-span-3 flex gap-1.5'}>
          <button
            type="submit"
            disabled={saving}
            data-testid="save-proxy-header-btn"
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving...' : editingId ? 'Update' : 'Inject Header'}</span>
          </button>
          {editingId && (
            <button
              type="button"
              onClick={onCancelEdit}
              aria-label="Cancel edit"
              className="px-2 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-4 text-[11px]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink)]">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(e) => onChangeOverwrite(e.target.checked)}
            />
            <span>Overwrite if request already has this header</span>
          </label>
        </div>
        <input
          type="text"
          aria-label="Optional rule note"
          value={note}
          onChange={(e) => onChangeNote(e.target.value)}
          placeholder="Optional note (e.g. Staging auth bypass)"
          className="w-full sm:w-64 border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
        />
      </div>

      {formError && (
        <div
          role="alert"
          data-testid="proxy-header-error"
          className="flex items-center gap-2 px-2.5 py-1.5 border border-red-400 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-mono"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}
    </form>
  );
};
