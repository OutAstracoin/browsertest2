import React, { useMemo, useState } from 'react';
import { Plus, Replace, Send, ShieldAlert, X } from 'lucide-react';
import {
  MATCH_REPLACE_PRESETS,
  MATCH_REPLACE_TARGETS,
  validateMatchReplaceRule,
} from '../shared/matchReplace';
import type { MatchReplaceRule, MatchReplaceTarget } from '../shared/types';
import { MatchReplaceDryRunTester } from './MatchReplaceDryRunTester';
import { MatchReplaceRulesTable } from './MatchReplaceRulesTable';

interface MatchReplacePanelProps {
  rules: MatchReplaceRule[];
  proxyPort: number;
  onSaveRule: (rule: Partial<MatchReplaceRule>) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onBulkAction: (action: 'enable-all' | 'disable-all' | 'clear') => Promise<void>;
  onTestInBrowser?: (url: string) => void;
  onNotify: (msg: string) => void;
}

export const MatchReplacePanel: React.FC<MatchReplacePanelProps> = ({
  rules,
  proxyPort,
  onSaveRule,
  onDeleteRule,
  onBulkAction,
  onTestInBrowser,
  onNotify,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState<MatchReplaceTarget>('response-body');
  const [urlPattern, setUrlPattern] = useState('/sandbox/');
  const [match, setMatch] = useState('');
  const [replace, setReplace] = useState('');
  const [isRegex, setIsRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [groupFilter, setGroupFilter] = useState<'all' | 'request' | 'response'>('all');
  const [search, setSearch] = useState('');

  const activeCount = useMemo(() => rules.filter((r) => r.enabled).length, [rules]);

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rules.filter((r) => {
      if (groupFilter === 'request' && !r.target.startsWith('request-')) return false;
      if (groupFilter === 'response' && !r.target.startsWith('response-')) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.match.toLowerCase().includes(q) ||
        r.replace.toLowerCase().includes(q) ||
        r.urlPattern.toLowerCase().includes(q) ||
        (r.comment || '').toLowerCase().includes(q)
      );
    });
  }, [rules, groupFilter, search]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setTarget('response-body');
    setUrlPattern('/sandbox/');
    setMatch('');
    setReplace('');
    setIsRegex(false);
    setCaseSensitive(false);
    setComment('');
    setFormError(null);
  };

  const handleEdit = (rule: MatchReplaceRule) => {
    setEditingId(rule.id);
    setName(rule.name);
    setTarget(rule.target);
    setUrlPattern(rule.urlPattern);
    setMatch(rule.match);
    setReplace(rule.replace);
    setIsRegex(rule.isRegex);
    setCaseSensitive(rule.caseSensitive);
    setComment(rule.comment || '');
    setFormError(null);
  };

  const handleApplyPreset = (preset: (typeof MATCH_REPLACE_PRESETS)[number]) => {
    setEditingId(null);
    setName(preset.name);
    setTarget(preset.target);
    setUrlPattern(preset.urlPattern);
    setMatch(preset.match);
    setReplace(preset.replace);
    setIsRegex(preset.isRegex);
    setCaseSensitive(preset.caseSensitive);
    setComment(preset.comment || '');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const candidate: Partial<MatchReplaceRule> = {
      ...(editingId ? { id: editingId } : {}),
      name: name.trim(),
      target,
      urlPattern: urlPattern.trim(),
      match,
      replace,
      isRegex,
      caseSensitive,
      comment: comment.trim() || undefined,
      enabled: editingId ? rules.find((r) => r.id === editingId)?.enabled !== false : true,
    };
    const check = validateMatchReplaceRule(candidate);
    if (!check.valid) {
      setFormError(check.error || 'Invalid Match & Replace rule.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await onSaveRule(candidate);
      onNotify(editingId ? `Updated Match & Replace rule "${candidate.name}".` : `Added Match & Replace rule "${candidate.name}".`);
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save Match & Replace rule.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: MatchReplaceRule) => {
    try {
      await onSaveRule({ ...rule, enabled: !rule.enabled });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to toggle rule.');
    }
  };

  return (
    <div className="space-y-4" data-testid="match-replace-panel">
      {/* Header Strip */}
      <div className="bg-[var(--surface)] border-2 border-[var(--border-strong)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Replace className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            <h1 className="font-mono text-sm font-bold uppercase tracking-wider text-[var(--ink)]">
              Match &amp; Replace Rules
            </h1>
            <span className="px-2 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
              {activeCount} ACTIVE / {rules.length} TOTAL · PROXY :{proxyPort || '—'}
            </span>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            Rewrite HTTP/1.1 and HTTP/2 request/response headers, URLs, and text bodies on the fly inside the local interception proxy.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onTestInBrowser && (
            <button
              type="button"
              onClick={() => onTestInBrowser('/sandbox/shop')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase font-bold text-[var(--ink)] whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Verify in Browser</span>
            </button>
          )}
          {rules.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void onBulkAction('enable-all')}
                className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:text-[var(--ink)] font-mono text-[10px] uppercase text-[var(--ink-muted)] whitespace-nowrap"
              >
                Enable All
              </button>
              <button
                type="button"
                onClick={() => void onBulkAction('disable-all')}
                className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:text-[var(--ink)] font-mono text-[10px] uppercase text-[var(--ink-muted)] whitespace-nowrap"
              >
                Pause All
              </button>
            </>
          )}
        </div>
      </div>

      {/* Add / Edit Rule Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-[var(--surface)] border border-[var(--border-strong)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
          <span className="font-mono text-[11px] uppercase font-bold text-[var(--ink)]">
            {editingId ? 'Edit Rewrite Rule' : 'New Match & Replace Rule'}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] text-[var(--ink-faint)]">Quick Presets:</span>
            {MATCH_REPLACE_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className="px-2 py-0.5 border border-[var(--border)] bg-[var(--surface-deep)] hover:border-[var(--accent)] font-mono text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label htmlFor="mr-name" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Rule Name
            </label>
            <input
              id="mr-name"
              data-testid="mr-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rewrite Storefront Banner"
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="mr-target" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Target Location
            </label>
            <select
              id="mr-target"
              data-testid="mr-target-select"
              value={target}
              onChange={(e) => setTarget(e.target.value as MatchReplaceTarget)}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            >
              {MATCH_REPLACE_TARGETS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="mr-scope" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              URL Scope Filter (wildcard or substring)
            </label>
            <input
              id="mr-scope"
              data-testid="mr-scope-input"
              type="text"
              value={urlPattern}
              onChange={(e) => setUrlPattern(e.target.value)}
              placeholder="* or /sandbox/ or *.example.com"
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="md:col-span-6">
            <label htmlFor="mr-match" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Match Pattern {target.endsWith('-header') ? '(leave empty to append/set header)' : ''}
            </label>
            <input
              id="mr-match"
              data-testid="mr-match-input"
              type="text"
              value={match}
              onChange={(e) => setMatch(e.target.value)}
              placeholder={target.endsWith('-header') ? '^x-powered-by:.*$ or leave blank to add' : 'PrismQA Demo Storefront'}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="md:col-span-6">
            <label htmlFor="mr-replace" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Replacement Value
            </label>
            <input
              id="mr-replace"
              data-testid="mr-replace-input"
              type="text"
              value={replace}
              onChange={(e) => setReplace(e.target.value)}
              placeholder={target.endsWith('-header') ? 'X-QA-Rewrite: active' : 'PrismQA Demo Storefront [REWRITTEN]'}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-mono text-[11px] text-[var(--ink)]">
              <input
                type="checkbox"
                data-testid="mr-regex-checkbox"
                checked={isRegex}
                onChange={(e) => setIsRegex(e.target.checked)}
              />
              <span>Regex</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-mono text-[11px] text-[var(--ink)]">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
              />
              <span>Case Sensitive</span>
            </label>
            <input
              type="text"
              aria-label="Rule comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional comment..."
              className="w-56 border border-[var(--border)] bg-[var(--surface-deep)] px-2 py-1 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex items-center gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)] font-mono text-[11px] uppercase"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              data-testid="mr-save-btn"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : editingId ? 'Update Rule' : 'Add Rule'}</span>
            </button>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            data-testid="mr-form-error"
            className="flex items-center gap-2 px-3 py-2 border border-red-500/60 bg-red-500/10 text-red-600 dark:text-red-300 font-mono text-xs"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}
      </form>

      {/* Rules Table */}
      <MatchReplaceRulesTable
        rules={rules}
        filteredRules={filteredRules}
        groupFilter={groupFilter}
        search={search}
        onChangeGroupFilter={setGroupFilter}
        onChangeSearch={setSearch}
        onToggleRule={(rule) => void handleToggleRule(rule)}
        onEditRule={handleEdit}
        onDeleteRule={(id) => void onDeleteRule(id)}
        onClearAll={() => void onBulkAction('clear')}
      />

      {/* Live Dry-Run Preview Tester */}
      <MatchReplaceDryRunTester rules={rules} />
    </div>
  );
};
