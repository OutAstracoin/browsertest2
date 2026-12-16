import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, FlaskConical, Play, Search, Sliders, Trash2 } from 'lucide-react';
import { formatMockHeadersText, matchMockRule } from '../shared/mockRules';
import type { MockRule } from '../shared/types';
import {
  createInitialMockRuleDraft,
  MOCK_HTTP_METHODS,
  MockRuleForm,
  mockRuleToDraft,
  type MockRuleFormDraft,
} from './MockRuleForm';

interface MockRulesPanelProps {
  rules: MockRule[];
  onSaveRule: (rule: Partial<MockRule>) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onTestInBrowser: (url: string) => void;
  onNotify: (msg: string) => void;
}

export const MockRulesPanel: React.FC<MockRulesPanelProps> = ({
  rules,
  onSaveRule,
  onDeleteRule,
  onTestInBrowser,
  onNotify,
}) => {
  const [draft, setDraft] = useState<MockRuleFormDraft>(() => createInitialMockRuleDraft());
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(rules[0]?.id || null);
  const [probeMethod, setProbeMethod] = useState('GET');
  const [probeUrl, setProbeUrl] = useState('http://127.0.0.1:3000/api/sandbox/catalog');

  const filteredRules = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.urlPattern.toLowerCase().includes(q) ||
        String(r.statusCode).includes(q),
    );
  }, [rules, searchTerm]);

  const selectedRule = useMemo(
    () => rules.find((r) => r.id === selectedRuleId) || rules[0] || null,
    [rules, selectedRuleId],
  );

  const probeMatchedRule = useMemo(
    () => matchMockRule(probeUrl.trim(), probeMethod, rules),
    [probeUrl, probeMethod, rules],
  );

  const activeCount = useMemo(() => rules.filter((r) => r.enabled).length, [rules]);

  const resetForm = () => setDraft(createInitialMockRuleDraft());

  const loadForEdit = (rule: MockRule) => {
    setSelectedRuleId(rule.id);
    setDraft(mockRuleToDraft(rule));
  };

  const handleDuplicate = async (rule: MockRule) => {
    await onSaveRule({
      ...rule,
      id: `mock-${Date.now()}`,
      name: `${rule.name} (Copy)`,
      enabled: false,
    });
    onNotify(`Duplicated mock rule "${rule.name}".`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[var(--border-strong)] pb-4">
        <div>
          <h1 className="font-brand text-xl font-extrabold uppercase tracking-tight text-[var(--ink)]">
            HTTP Mock Rules Engine
          </h1>
          <p className="text-xs font-mono text-[var(--ink-muted)] mt-1">
            Override HTTP status codes, response headers, artificial latency, and JSON/text payloads on matching proxy and browser traffic.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onTestInBrowser('/sandbox/shop')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs text-[var(--ink)] uppercase whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>Open Storefront Target</span>
          </button>
        </div>
      </div>

      {/* Summary & Pattern Tester Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 border border-[var(--border-strong)] bg-[var(--surface)] p-3.5">
        <div className="lg:col-span-3 flex items-center gap-3 border-b lg:border-b-0 lg:border-r border-[var(--border)] pb-3 lg:pb-0 lg:pr-3">
          <Sliders className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
          <div>
            <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Mock Engine State</div>
            <div className="font-mono text-sm font-bold tabular-nums text-[var(--ink)]">
              {activeCount} / {rules.length} Active
            </div>
          </div>
        </div>
        <div className="lg:col-span-9 flex flex-wrap items-center gap-2">
          <label htmlFor="mock-probe-method" className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
            Dry-Run Match:
          </label>
          <select
            id="mock-probe-method"
            value={probeMethod}
            onChange={(e) => setProbeMethod(e.target.value)}
            className="border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2 py-1.5 font-mono text-xs text-[var(--ink)]"
          >
            {MOCK_HTTP_METHODS.filter((m) => m !== 'ALL').map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            aria-label="Dry-run test URL"
            value={probeUrl}
            onChange={(e) => setProbeUrl(e.target.value)}
            placeholder="http://127.0.0.1:3000/api/sandbox/catalog"
            className="flex-1 min-w-[200px] border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
          />
          <span
            className={`px-2.5 py-1.5 border font-mono text-[11px] font-bold whitespace-nowrap ${
              probeMatchedRule
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                : 'border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)]'
            }`}
          >
            {probeMatchedRule
              ? `MATCH: ${probeMatchedRule.name} (${probeMatchedRule.statusCode})`
              : 'NO ENABLED RULE MATCHED'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <MockRuleForm
          draft={draft}
          onChange={setDraft}
          onReset={resetForm}
          onSaveRule={onSaveRule}
          onNotify={onNotify}
        />

        {/* Saved Rules List & Preview */}
        <section className="lg:col-span-7 flex flex-col gap-4">
          <div className="border-2 border-[var(--border-strong)] bg-[var(--surface)]">
            <div className="p-3.5 border-b border-[var(--border-strong)] flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">
                Configured Mock Rules ({filteredRules.length})
              </h2>
              <div className="relative min-w-[200px]">
                <Search
                  className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  aria-label="Filter mock rules"
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter name, URL, or status..."
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] pl-8 pr-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
                />
              </div>
            </div>

            {filteredRules.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <FlaskConical className="w-7 h-7 text-[var(--ink-faint)] mx-auto" aria-hidden="true" />
                <p className="font-mono text-xs text-[var(--ink-muted)]">
                  No mock rules match your filter. Create a rule on the left to override response codes, headers, or JSON payloads.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {filteredRules.map((rule) => {
                  const isSelected = selectedRule?.id === rule.id;
                  const statusTone =
                    rule.statusCode >= 500
                      ? 'text-red-500 border-red-500/40 bg-red-500/10'
                      : rule.statusCode >= 400
                        ? 'text-amber-500 border-amber-500/40 bg-amber-500/10'
                        : 'text-emerald-500 border-emerald-500/40 bg-emerald-500/10';
                  return (
                    <div
                      key={rule.id}
                      className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        isSelected ? 'bg-[var(--surface-elevated)]' : 'hover:bg-[var(--surface-elevated)]/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedRuleId(rule.id)}
                        className="text-left min-w-0 flex-1 space-y-1"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-1.5 py-0.5 border font-mono text-[10px] font-bold tabular-nums ${statusTone}`}>
                            {rule.statusCode}
                          </span>
                          <span className="px-1.5 py-0.5 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                            {rule.method}
                          </span>
                          <span className="font-mono text-xs font-bold text-[var(--ink)] truncate">{rule.name}</span>
                          {rule.delayMs > 0 && (
                            <span className="font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
                              +{rule.delayMs}ms
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--ink-muted)] truncate">
                          <span className="uppercase text-[var(--ink-faint)] mr-1.5">[{rule.matchType}]</span>
                          {rule.urlPattern}
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onSaveRule({ ...rule, enabled: !rule.enabled }).then(() =>
                              onNotify(
                                !rule.enabled
                                  ? `Enabled mock rule "${rule.name}".`
                                  : `Disabled mock rule "${rule.name}".`,
                              ),
                            )
                          }
                          aria-pressed={rule.enabled}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 border font-mono text-[10px] font-bold uppercase ${
                            rule.enabled
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500'
                              : 'border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink-muted)]'
                          }`}
                        >
                          {rule.enabled && <Check className="w-3 h-3" aria-hidden="true" />}
                          <span>{rule.enabled ? 'Active' : 'Paused'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => loadForEdit(rule)}
                          className="px-2.5 py-1.5 border border-[var(--border)] bg-[var(--surface-deep)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(rule)}
                          aria-label={`Duplicate ${rule.name}`}
                          className="p-1.5 border border-[var(--border)] bg-[var(--surface-deep)] hover:border-[var(--accent)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onDeleteRule(rule.id).then(() => onNotify(`Deleted mock rule "${rule.name}".`))
                          }
                          aria-label={`Delete ${rule.name}`}
                          className="p-1.5 border border-[var(--border)] bg-[var(--surface-deep)] hover:border-red-500 text-[var(--ink-muted)] hover:text-red-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Rule Payload & Headers Preview */}
          {selectedRule && (
            <div className="border-2 border-[var(--border-strong)] bg-[var(--surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="min-w-0">
                  <div className="font-mono text-xs font-bold text-[var(--ink)] truncate">
                    Preview: {selectedRule.name}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--ink-muted)] truncate">
                    {selectedRule.method} · {selectedRule.matchType} &quot;{selectedRule.urlPattern}&quot; → HTTP{' '}
                    <span className="tabular-nums font-bold">{selectedRule.statusCode}</span>
                  </div>
                </div>
                {selectedRule.urlPattern.startsWith('/sandbox') || selectedRule.urlPattern.includes('/api/sandbox/catalog') ? (
                  <button
                    type="button"
                    onClick={() => onTestInBrowser('/sandbox/shop')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-ink)] font-mono text-[10px] font-bold uppercase whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    <span>Trigger in Browser</span>
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                    Override Response Headers
                  </div>
                  <pre className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)] overflow-x-auto max-h-40 whitespace-pre-wrap">
                    {formatMockHeadersText(selectedRule.responseHeaders) || '(Default Content-Type only)'}
                  </pre>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                    Override Response Body
                  </div>
                  <pre className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)] overflow-auto max-h-40 whitespace-pre-wrap">
                    {selectedRule.responseBody || '(Empty body)'}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
