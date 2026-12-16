import React from 'react';
import { CheckCircle2, Edit3, Trash2 } from 'lucide-react';
import { MATCH_REPLACE_TARGETS } from '../shared/matchReplace';
import type { MatchReplaceRule, MatchReplaceTarget } from '../shared/types';

interface MatchReplaceRulesTableProps {
  rules: MatchReplaceRule[];
  filteredRules: MatchReplaceRule[];
  groupFilter: 'all' | 'request' | 'response';
  search: string;
  onChangeGroupFilter: (group: 'all' | 'request' | 'response') => void;
  onChangeSearch: (query: string) => void;
  onToggleRule: (rule: MatchReplaceRule) => void;
  onEditRule: (rule: MatchReplaceRule) => void;
  onDeleteRule: (id: string) => void;
  onClearAll: () => void;
}

function targetLabel(t: MatchReplaceTarget): string {
  return MATCH_REPLACE_TARGETS.find((item) => item.value === t)?.label || t;
}

export const MatchReplaceRulesTable: React.FC<MatchReplaceRulesTableProps> = ({
  rules,
  filteredRules,
  groupFilter,
  search,
  onChangeGroupFilter,
  onChangeSearch,
  onToggleRule,
  onEditRule,
  onDeleteRule,
  onClearAll,
}) => (
  <div className="bg-[var(--surface)] border border-[var(--border-strong)] p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="inline-flex border border-[var(--border-strong)]" role="group" aria-label="Filter rules by phase">
        {(
          [
            ['all', `All (${rules.length})`],
            ['request', `Request (${rules.filter((r) => r.target.startsWith('request-')).length})`],
            ['response', `Response (${rules.filter((r) => r.target.startsWith('response-')).length})`],
          ] as Array<['all' | 'request' | 'response', string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onChangeGroupFilter(key)}
            className={`px-3 py-1 font-mono text-[10px] uppercase border-r last:border-r-0 border-[var(--border-strong)] ${
              groupFilter === key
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
          aria-label="Search Match & Replace rules"
          value={search}
          onChange={(e) => onChangeSearch(e.target.value)}
          placeholder="Filter rules..."
          className="px-2.5 py-1 w-48 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
        />
        {rules.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] text-red-500 hover:bg-red-500/10 font-mono text-[10px] uppercase"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>
    </div>

    <div className="max-h-72 overflow-auto border border-[var(--border)]">
      {filteredRules.length === 0 ? (
        <div className="p-6 text-center font-mono text-xs text-[var(--ink-muted)]">
          No Match &amp; Replace rules match the current filter. Add a rule or pick a preset above.
        </div>
      ) : (
        <table className="w-full text-left border-collapse font-mono text-[11px]">
          <thead className="bg-[var(--sidebar-bg)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)] sticky top-0">
            <tr>
              <th className="py-2 px-3">State</th>
              <th className="py-2 px-3">Rule</th>
              <th className="py-2 px-3">Target</th>
              <th className="py-2 px-3">URL Scope</th>
              <th className="py-2 px-3">Match -&gt; Replace</th>
              <th className="py-2 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {filteredRules.map((rule) => (
              <tr key={rule.id} data-testid="mr-rule-row" className={rule.enabled ? '' : 'opacity-55'}>
                <td className="py-2 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    data-testid={`mr-toggle-${rule.id}`}
                    onClick={() => onToggleRule(rule)}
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
                <td className="py-2 px-3 font-bold text-[var(--ink)]">
                  <div>{rule.name}</div>
                  {rule.comment && (
                    <div className="font-sans font-normal text-[10px] text-[var(--ink-muted)] truncate max-w-[200px]">
                      {rule.comment}
                    </div>
                  )}
                </td>
                <td className="py-2 px-3 whitespace-nowrap">
                  <span className="px-1.5 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[10px] text-[var(--ink)]">
                    {targetLabel(rule.target)}
                  </span>
                </td>
                <td className="py-2 px-3 text-[var(--ink-muted)] max-w-[140px] truncate">
                  {rule.urlPattern || '*'}
                </td>
                <td className="py-2 px-3 max-w-[300px]">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <code className="px-1 bg-[var(--surface-deep)] border border-[var(--border)] text-[10px] text-[var(--ink)]">
                      {rule.match ? (rule.isRegex ? `/${rule.match}/` : rule.match) : '(add header)'}
                    </code>
                    <span className="text-[var(--ink-faint)]">-&gt;</span>
                    <code className="px-1 bg-[var(--surface-deep)] border border-[var(--border)] text-[10px] text-emerald-600 dark:text-emerald-400">
                      {rule.replace || '(remove)'}
                    </code>
                    {rule.isRegex && (
                      <span className="text-[9px] uppercase text-[var(--accent)] font-bold">REGEX</span>
                    )}
                  </div>
                </td>
                <td className="py-2 px-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onEditRule(rule)}
                      aria-label={`Edit rule ${rule.name}`}
                      className="p-1 border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(rule.id)}
                      aria-label={`Delete rule ${rule.name}`}
                      className="p-1 border border-[var(--border)] text-[var(--ink-muted)] hover:text-red-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  </div>
);
