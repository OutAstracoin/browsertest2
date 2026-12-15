import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, FlaskConical, Play, Plus, Search, Sliders, Trash2 } from 'lucide-react';
import {
  formatMockHeadersText,
  matchMockRule,
  parseMockHeadersText,
  validateMockRulePattern,
} from '../shared/mockRules';
import type { MockMatchType, MockRule } from '../shared/types';

interface MockRulesPanelProps {
  rules: MockRule[];
  onSaveRule: (rule: Partial<MockRule>) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onTestInBrowser: (url: string) => void;
  onNotify: (msg: string) => void;
}

const HTTP_METHODS: MockRule['method'][] = ['ALL', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const STATUS_PRESETS = [200, 201, 400, 401, 404, 429, 500, 503];
const PATTERN_PRESETS = [
  { label: 'Catalog API', pattern: '/api/sandbox/catalog' },
  { label: 'Echo Headers', pattern: '/api/sandbox/echo-headers' },
  { label: 'OAuth WhoAmI', pattern: '/api/sandbox/oauth-whoami' },
  { label: 'GraphQL Endpoint', pattern: '/api/sandbox/graphql' },
];

export const MockRulesPanel: React.FC<MockRulesPanelProps> = ({
  rules,
  onSaveRule,
  onDeleteRule,
  onTestInBrowser,
  onNotify,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [method, setMethod] = useState<MockRule['method']>('GET');
  const [matchType, setMatchType] = useState<MockMatchType>('contains');
  const [urlPattern, setUrlPattern] = useState('/api/sandbox/catalog');
  const [statusCode, setStatusCode] = useState('200');
  const [delayMs, setDelayMs] = useState('0');
  const [headersText, setHeadersText] = useState('Content-Type: application/json\nX-Mock-Source: prismqa-mock-engine');
  const [responseBody, setResponseBody] = useState(
    JSON.stringify({ mocked: true, source: 'prismqa', message: 'Override active' }, null, 2),
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(rules[0]?.id || null);
  const [probeMethod, setProbeMethod] = useState('GET');
  const [probeUrl, setProbeUrl] = useState('http://127.0.0.1:3000/api/sandbox/catalog');

  const patternValidation = useMemo(() => validateMockRulePattern(matchType, urlPattern), [matchType, urlPattern]);

  const jsonValidation = useMemo(() => {
    const trimmed = responseBody.trim();
    if (!trimmed) return { isJson: false, error: null };
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return { isJson: false, error: null };
    try {
      JSON.parse(trimmed);
      return { isJson: true, error: null };
    } catch (err) {
      return { isJson: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  }, [responseBody]);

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

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setEnabled(true);
    setMethod('GET');
    setMatchType('contains');
    setUrlPattern('/api/sandbox/catalog');
    setStatusCode('200');
    setDelayMs('0');
    setHeadersText('Content-Type: application/json\nX-Mock-Source: prismqa-mock-engine');
    setResponseBody(JSON.stringify({ mocked: true, source: 'prismqa', message: 'Override active' }, null, 2));
  };

  const loadForEdit = (rule: MockRule) => {
    setEditingId(rule.id);
    setSelectedRuleId(rule.id);
    setName(rule.name);
    setEnabled(rule.enabled);
    setMethod(rule.method);
    setMatchType(rule.matchType);
    setUrlPattern(rule.urlPattern);
    setStatusCode(String(rule.statusCode));
    setDelayMs(String(rule.delayMs || 0));
    setHeadersText(formatMockHeadersText(rule.responseHeaders));
    setResponseBody(rule.responseBody || '');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !patternValidation.valid) return;
    const parsedHeaders = parseMockHeadersText(headersText);
    const code = Number(statusCode) || 200;
    const delay = Number(delayMs) || 0;

    await onSaveRule({
      id: editingId || undefined,
      name: name.trim(),
      enabled,
      method,
      matchType,
      urlPattern: urlPattern.trim(),
      statusCode: code,
      responseHeaders: parsedHeaders,
      responseBody,
      delayMs: delay,
    });
    onNotify(editingId ? `Updated mock rule "${name.trim()}".` : `Created mock rule "${name.trim()}".`);
    resetForm();
  };

  const handleFormatJsonBody = () => {
    try {
      const formatted = JSON.stringify(JSON.parse(responseBody), null, 2);
      setResponseBody(formatted);
    } catch {
      onNotify('Body is not valid JSON — kept raw text.');
    }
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
            {HTTP_METHODS.filter((m) => m !== 'ALL').map((m) => (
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
        {/* Editor Form */}
        <section className="lg:col-span-5 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">
              {editingId ? 'Edit Mock Rule' : 'Create Mock Rule'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="font-mono text-[11px] uppercase text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label htmlFor="mock-rule-name" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Rule Name
              </label>
              <input
                id="mock-rule-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Force 503 on Checkout Catalog"
                required
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mock-rule-method" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  HTTP Method
                </label>
                <select
                  id="mock-rule-method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as MockRule['method'])}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
                >
                  {HTTP_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mock-rule-match-type" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Match Mode
                </label>
                <select
                  id="mock-rule-match-type"
                  value={matchType}
                  onChange={(e) => setMatchType(e.target.value as MockMatchType)}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
                >
                  <option value="contains">Substring Contains</option>
                  <option value="wildcard">Wildcard (*, ?)</option>
                  <option value="regex">Regular Expression</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="mock-rule-pattern" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                URL Match Pattern
              </label>
              <input
                id="mock-rule-pattern"
                type="text"
                value={urlPattern}
                onChange={(e) => setUrlPattern(e.target.value)}
                placeholder="/api/sandbox/catalog or */v1/users/*"
                required
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
              />
              {!patternValidation.valid && (
                <p className="mt-1 font-mono text-[11px] text-red-500">{patternValidation.error}</p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {PATTERN_PRESETS.map((p) => (
                  <button
                    key={p.pattern}
                    type="button"
                    onClick={() => setUrlPattern(p.pattern)}
                    className="px-2 py-0.5 border border-[var(--border)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mock-rule-status" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Override HTTP Status
                </label>
                <input
                  id="mock-rule-status"
                  type="number"
                  min={100}
                  max={599}
                  value={statusCode}
                  onChange={(e) => setStatusCode(e.target.value)}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono tabular-nums text-[var(--ink)]"
                />
              </div>
              <div>
                <label htmlFor="mock-rule-delay" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                  Response Delay (ms)
                </label>
                <input
                  id="mock-rule-delay"
                  type="number"
                  min={0}
                  max={10000}
                  step={50}
                  value={delayMs}
                  onChange={(e) => setDelayMs(e.target.value)}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono tabular-nums text-[var(--ink)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {STATUS_PRESETS.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setStatusCode(String(code))}
                  className={`px-2 py-0.5 border font-mono text-[10px] tabular-nums ${
                    Number(statusCode) === code
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                      : 'border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="mock-rule-headers" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Response Headers (Name: Value per line)
              </label>
              <textarea
                id="mock-rule-headers"
                rows={3}
                value={headersText}
                onChange={(e) => setHeadersText(e.target.value)}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="mock-rule-body" className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                  Response Body Override
                </label>
                <div className="flex items-center gap-2">
                  {jsonValidation.error && (
                    <span className="font-mono text-[10px] text-amber-500">Invalid JSON syntax</span>
                  )}
                  <button
                    type="button"
                    onClick={handleFormatJsonBody}
                    className="font-mono text-[10px] uppercase text-[var(--accent)] hover:underline"
                  >
                    Format JSON
                  </button>
                </div>
              </div>
              <textarea
                id="mock-rule-body"
                rows={6}
                value={responseBody}
                onChange={(e) => setResponseBody(e.target.value)}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
              />
            </div>

            <label className="flex items-center gap-2 font-mono text-xs text-[var(--ink)] cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Enable rule immediately across Proxy &amp; Chromium</span>
            </label>

            <button
              type="submit"
              disabled={!patternValidation.valid || !name.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] font-mono text-xs font-bold uppercase"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{editingId ? 'Save Mock Rule Changes' : 'Save Mock Rule'}</span>
            </button>
          </form>
        </section>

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
