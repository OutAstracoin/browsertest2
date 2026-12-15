import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  Layers,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  isSensitiveHeaderName,
  maskHeaderValue,
  validateProxyHeaderRule,
} from '../shared/proxyHeaders';
import type { ProxyHeaderRule, ProxyHeaderScope } from '../shared/types';

interface ProxyHeadersPanelProps {
  rules: ProxyHeaderRule[];
  proxyPort: number;
  onSaveRule: (rule: Partial<ProxyHeaderRule>) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onBulkAction: (action: 'enable-all' | 'disable-all' | 'clear') => Promise<void>;
  onVerifyInBrowser?: () => void;
}

const QUICK_HEADER_PRESETS: Array<{ name: string; sampleValue: string }> = [
  { name: 'X-QA-Trace', sampleValue: 'prism-e2e-trace' },
  { name: 'X-Environment', sampleValue: 'staging' },
  { name: 'X-API-Key', sampleValue: 'qa-key-demo' },
  { name: 'Accept-Language', sampleValue: 'en-US,en;q=0.9' },
  { name: 'X-Forwarded-For', sampleValue: '203.0.113.42' },
];

export const ProxyHeadersPanel: React.FC<ProxyHeadersPanelProps> = ({
  rules,
  proxyPort,
  onSaveRule,
  onDeleteRule,
  onBulkAction,
  onVerifyInBrowser,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scope, setScope] = useState<ProxyHeaderScope>('all');
  const [domainPattern, setDomainPattern] = useState('');
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [overwrite, setOverwrite] = useState(true);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [scopeFilter, setScopeFilter] = useState<'all' | 'global' | 'domain'>('all');
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());

  const activeCount = useMemo(() => rules.filter((r) => r.enabled).length, [rules]);

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rules.filter((r) => {
      if (scopeFilter === 'global' && r.scope !== 'all') return false;
      if (scopeFilter === 'domain' && r.scope !== 'domain') return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.domainPattern.toLowerCase().includes(q) ||
        (r.note || '').toLowerCase().includes(q) ||
        (!isSensitiveHeaderName(r.name) && r.value.toLowerCase().includes(q))
      );
    });
  }, [rules, scopeFilter, search]);

  const resetForm = () => {
    setEditingId(null);
    setScope('all');
    setDomainPattern('');
    setName('');
    setValue('');
    setOverwrite(true);
    setNote('');
    setFormError(null);
  };

  const handleEdit = (rule: ProxyHeaderRule) => {
    setEditingId(rule.id);
    setScope(rule.scope);
    setDomainPattern(rule.domainPattern);
    setName(rule.name);
    setValue(rule.value);
    setOverwrite(rule.overwrite !== false);
    setNote(rule.note || '');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateProxyHeaderRule({ name, value, scope, domainPattern });
    if (!validation.valid) {
      setFormError(validation.error || 'Invalid header rule.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const existing = editingId ? rules.find((r) => r.id === editingId) : undefined;
      await onSaveRule({
        ...(editingId ? { id: editingId } : {}),
        name: name.trim(),
        value,
        scope,
        domainPattern: scope === 'domain' ? validation.normalizedDomainPattern : '',
        enabled: existing ? existing.enabled : true,
        overwrite,
        note: note.trim() || undefined,
      });
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save persistent header rule.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: ProxyHeaderRule) => {
    setFormError(null);
    try {
      await onSaveRule({
        ...rule,
        enabled: !rule.enabled,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to toggle header rule.');
    }
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="p-3 space-y-3" data-testid="proxy-headers-panel">
      {/* Header Banner + Live Verification Action */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[var(--border)]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-mono text-xs font-bold text-[var(--ink)]">
            <span>Persistent Outgoing Proxy Header Injection</span>
            <span className="px-1.5 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[10px] font-mono tabular-nums text-[var(--ink-muted)]">
              {activeCount} Active / {rules.length} Total · Proxy :{proxyPort}
            </span>
          </div>
          <p className="text-[11px] text-[var(--ink-muted)]">
            Inject custom HTTP headers persistently into all outgoing proxy requests or specific domains (supports wildcards like{' '}
            <code className="font-mono text-[var(--ink)]">*.example.com</code> and host:port). Domain rules override global defaults.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onVerifyInBrowser && (
            <button
              type="button"
              data-testid="verify-headers-probe-btn"
              onClick={onVerifyInBrowser}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[10px] uppercase font-bold text-[var(--ink)] whitespace-nowrap"
            >
              <Send className="w-3 h-3 text-[var(--accent)]" aria-hidden="true" />
              <span>Probe Echo Headers</span>
            </button>
          )}
          {rules.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void onBulkAction('enable-all')}
                className="px-2 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:text-[var(--ink)] font-mono text-[10px] uppercase text-[var(--ink-muted)] whitespace-nowrap"
              >
                Enable All
              </button>
              <button
                type="button"
                onClick={() => void onBulkAction('disable-all')}
                className="px-2 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:text-[var(--ink)] font-mono text-[10px] uppercase text-[var(--ink-muted)] whitespace-nowrap"
              >
                Pause All
              </button>
            </>
          )}
        </div>
      </div>

      {/* Add / Edit Persistent Header Form */}
      <form
        onSubmit={handleSubmit}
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
                onClick={() => {
                  setScope('all');
                  setFormError(null);
                }}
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
                onClick={() => {
                  setScope('domain');
                  setFormError(null);
                }}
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
                onClick={() => {
                  setName(preset.name);
                  if (!value) setValue(preset.sampleValue);
                  setFormError(null);
                }}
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
                onChange={(e) => setDomainPattern(e.target.value)}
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
              onChange={(e) => setName(e.target.value)}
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
              onChange={(e) => setValue(e.target.value)}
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
                onClick={resetForm}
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
                onChange={(e) => setOverwrite(e.target.checked)}
              />
              <span>Overwrite if request already has this header</span>
            </label>
          </div>
          <input
            type="text"
            aria-label="Optional rule note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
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

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex border border-[var(--border-strong)]" role="group" aria-label="Filter header rules by scope">
          {(
            [
              ['all', `All (${rules.length})`],
              ['global', `Global (${rules.filter((r) => r.scope === 'all').length})`],
              ['domain', `Domain (${rules.filter((r) => r.scope === 'domain').length})`],
            ] as Array<['all' | 'global' | 'domain', string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setScopeFilter(key)}
              className={`px-2.5 py-1 font-mono text-[10px] uppercase border-r last:border-r-0 border-[var(--border-strong)] transition-colors ${
                scopeFilter === key
                  ? 'bg-[var(--surface-elevated)] text-[var(--ink)] font-bold'
                  : 'bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Search persistent header rules"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search header or domain..."
            className="px-2.5 py-1 w-48 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
          />
          {rules.length > 0 && (
            <button
              type="button"
              onClick={() => void onBulkAction('clear')}
              className="inline-flex items-center gap-1 px-2 py-1 border border-[var(--border-strong)] text-red-500 hover:bg-red-500/10 font-mono text-[10px] uppercase"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Rules Table */}
      <div className="max-h-60 overflow-auto border border-[var(--border)]">
        {filteredRules.length === 0 ? (
          <div className="p-6 text-center font-mono text-xs text-[var(--ink-muted)]">
            {rules.length === 0
              ? 'No persistent proxy header rules configured yet. Add a global or domain-scoped header above to inject it automatically into outgoing requests.'
              : 'No persistent header rules match the current filter.'}
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-[11px] font-mono">
            <thead className="bg-[var(--sidebar-bg)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)] sticky top-0">
              <tr>
                <th className="py-2 px-3 font-bold">Status</th>
                <th className="py-2 px-3 font-bold">Target Scope</th>
                <th className="py-2 px-3 font-bold">Header Name</th>
                <th className="py-2 px-3 font-bold">Value</th>
                <th className="py-2 px-3 font-bold">Mode</th>
                <th className="py-2 px-3 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredRules.map((rule) => {
                const sensitive = isSensitiveHeaderName(rule.name);
                const revealed = revealedIds.has(rule.id);
                const displayVal = sensitive && !revealed ? maskHeaderValue(rule.value) : rule.value;
                return (
                  <tr
                    key={rule.id}
                    data-testid="proxy-header-row"
                    className={rule.enabled ? '' : 'opacity-60'}
                  >
                    <td className="py-2 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        data-testid={`toggle-proxy-header-${rule.name}`}
                        onClick={() => void handleToggleRule(rule)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 border text-[10px] font-bold uppercase ${
                          rule.enabled
                            ? 'border-emerald-600 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                            : 'border-[var(--border-strong)] text-[var(--ink-muted)]'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        <span>{rule.enabled ? 'Active' : 'Paused'}</span>
                      </button>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {rule.scope === 'all' ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[10px] text-[var(--ink)]">
                          <Layers className="w-3 h-3 text-[var(--accent)]" aria-hidden="true" />
                          ALL REQUESTS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-blue-500/40 bg-blue-500/10 text-[10px] text-blue-700 dark:text-blue-300">
                          <Globe className="w-3 h-3" aria-hidden="true" />
                          {rule.domainPattern}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-bold text-[var(--ink)]">
                      <div>{rule.name}</div>
                      {rule.note && (
                        <div className="font-sans font-normal text-[10px] text-[var(--ink-muted)] truncate max-w-[180px]">
                          {rule.note}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 max-w-[220px]">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[var(--ink-muted)]" title={sensitive && !revealed ? 'Hidden sensitive header' : rule.value}>
                          {displayVal || '(empty)'}
                        </span>
                        {sensitive && (
                          <button
                            type="button"
                            onClick={() => toggleReveal(rule.id)}
                            aria-label={revealed ? `Hide value for ${rule.name}` : `Reveal value for ${rule.name}`}
                            className="p-0.5 text-[var(--ink-faint)] hover:text-[var(--ink)] shrink-0"
                          >
                            {revealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-[10px] text-[var(--ink-muted)]">
                      {rule.overwrite !== false ? 'Overwrite' : 'If Absent'}
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleEdit(rule)}
                          aria-label={`Edit header rule ${rule.name}`}
                          className="p-1 border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteRule(rule.id)}
                          aria-label={`Delete header rule ${rule.name}`}
                          className="p-1 border border-[var(--border)] text-[var(--ink-muted)] hover:text-red-500"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
