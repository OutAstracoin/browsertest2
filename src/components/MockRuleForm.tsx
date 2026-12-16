import React, { useMemo } from 'react';
import { Plus } from 'lucide-react';
import {
  formatMockHeadersText,
  parseMockHeadersText,
  validateMockRulePattern,
} from '../shared/mockRules';
import type { MockMatchType, MockRule } from '../shared/types';

export const MOCK_HTTP_METHODS: MockRule['method'][] = ['ALL', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

const STATUS_PRESETS = [200, 201, 400, 401, 404, 429, 500, 503];
const PATTERN_PRESETS = [
  { label: 'Catalog API', pattern: '/api/sandbox/catalog' },
  { label: 'Echo Headers', pattern: '/api/sandbox/echo-headers' },
  { label: 'OAuth WhoAmI', pattern: '/api/sandbox/oauth-whoami' },
  { label: 'GraphQL Endpoint', pattern: '/api/sandbox/graphql' },
];

export interface MockRuleFormDraft {
  editingId: string | null;
  name: string;
  enabled: boolean;
  method: MockRule['method'];
  matchType: MockMatchType;
  urlPattern: string;
  statusCode: string;
  delayMs: string;
  headersText: string;
  responseBody: string;
}

export function createInitialMockRuleDraft(): MockRuleFormDraft {
  return {
    editingId: null,
    name: '',
    enabled: true,
    method: 'GET',
    matchType: 'contains',
    urlPattern: '/api/sandbox/catalog',
    statusCode: '200',
    delayMs: '0',
    headersText: 'Content-Type: application/json\nX-Mock-Source: prismqa-mock-engine',
    responseBody: JSON.stringify({ mocked: true, source: 'prismqa', message: 'Override active' }, null, 2),
  };
}

export function mockRuleToDraft(rule: MockRule): MockRuleFormDraft {
  return {
    editingId: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    method: rule.method,
    matchType: rule.matchType,
    urlPattern: rule.urlPattern,
    statusCode: String(rule.statusCode),
    delayMs: String(rule.delayMs || 0),
    headersText: formatMockHeadersText(rule.responseHeaders),
    responseBody: rule.responseBody || '',
  };
}

interface MockRuleFormProps {
  draft: MockRuleFormDraft;
  onChange: (next: MockRuleFormDraft) => void;
  onReset: () => void;
  onSaveRule: (rule: Partial<MockRule>) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const MockRuleForm: React.FC<MockRuleFormProps> = ({
  draft,
  onChange,
  onReset,
  onSaveRule,
  onNotify,
}) => {
  const update = (patch: Partial<MockRuleFormDraft>) => onChange({ ...draft, ...patch });

  const patternValidation = useMemo(
    () => validateMockRulePattern(draft.matchType, draft.urlPattern),
    [draft.matchType, draft.urlPattern],
  );

  const jsonValidation = useMemo(() => {
    const trimmed = draft.responseBody.trim();
    if (!trimmed) return { isJson: false, error: null };
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return { isJson: false, error: null };
    try {
      JSON.parse(trimmed);
      return { isJson: true, error: null };
    } catch (err) {
      return { isJson: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  }, [draft.responseBody]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim() || !patternValidation.valid) return;
    const parsedHeaders = parseMockHeadersText(draft.headersText);
    const code = Number(draft.statusCode) || 200;
    const delay = Number(draft.delayMs) || 0;

    await onSaveRule({
      id: draft.editingId || undefined,
      name: draft.name.trim(),
      enabled: draft.enabled,
      method: draft.method,
      matchType: draft.matchType,
      urlPattern: draft.urlPattern.trim(),
      statusCode: code,
      responseHeaders: parsedHeaders,
      responseBody: draft.responseBody,
      delayMs: delay,
    });
    onNotify(draft.editingId ? `Updated mock rule "${draft.name.trim()}".` : `Created mock rule "${draft.name.trim()}".`);
    onReset();
  };

  const handleFormatJsonBody = () => {
    try {
      const formatted = JSON.stringify(JSON.parse(draft.responseBody), null, 2);
      update({ responseBody: formatted });
    } catch {
      onNotify('Body is not valid JSON — kept raw text.');
    }
  };

  return (
    <section className="lg:col-span-5 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">
          {draft.editingId ? 'Edit Mock Rule' : 'Create Mock Rule'}
        </h2>
        {draft.editingId && (
          <button
            type="button"
            onClick={onReset}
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
            value={draft.name}
            onChange={(e) => update({ name: e.target.value })}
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
              value={draft.method}
              onChange={(e) => update({ method: e.target.value as MockRule['method'] })}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
            >
              {MOCK_HTTP_METHODS.map((m) => (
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
              value={draft.matchType}
              onChange={(e) => update({ matchType: e.target.value as MockMatchType })}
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
            value={draft.urlPattern}
            onChange={(e) => update({ urlPattern: e.target.value })}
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
                onClick={() => update({ urlPattern: p.pattern })}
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
              value={draft.statusCode}
              onChange={(e) => update({ statusCode: e.target.value })}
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
              value={draft.delayMs}
              onChange={(e) => update({ delayMs: e.target.value })}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono tabular-nums text-[var(--ink)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_PRESETS.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => update({ statusCode: String(code) })}
              className={`px-2 py-0.5 border font-mono text-[10px] tabular-nums ${
                Number(draft.statusCode) === code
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
            value={draft.headersText}
            onChange={(e) => update({ headersText: e.target.value })}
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
            value={draft.responseBody}
            onChange={(e) => update({ responseBody: e.target.value })}
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
          />
        </div>

        <label className="flex items-center gap-2 font-mono text-xs text-[var(--ink)] cursor-pointer">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => update({ enabled: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span>Enable rule immediately across Proxy &amp; Chromium</span>
        </label>

        <button
          type="submit"
          disabled={!patternValidation.valid || !draft.name.trim()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] font-mono text-xs font-bold uppercase"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{draft.editingId ? 'Save Mock Rule Changes' : 'Save Mock Rule'}</span>
        </button>
      </form>
    </section>
  );
};
