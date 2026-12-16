import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  FlaskConical,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { networkEntryToCurlBash } from '../shared/curl';
import type { GraphQLOperationKind, ParsedGraphQLTrafficItem } from '../shared/graphql';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  DEFAULT_AD_HOC_QUERY,
  DEFAULT_AD_HOC_VARS,
  GraphQLAdHocValidator,
  graphqlOpKindClass,
} from './GraphQLAdHocValidator';
import { GraphQLOperationDetailPane } from './GraphQLOperationDetailPane';

interface GraphQLInspectorPanelProps {
  operations: ParsedGraphQLTrafficItem[];
  compact?: boolean;
  onNotify: (msg: string) => void;
  onOpenSandboxLab?: () => void;
  onClearNetwork?: () => void;
}

export const GraphQLInspectorPanel: React.FC<GraphQLInspectorPanelProps> = ({
  operations,
  compact = false,
  onNotify,
  onOpenSandboxLab,
  onClearNetwork,
}) => {
  const [typeFilter, setTypeFilter] = useState<'ALL' | GraphQLOperationKind | 'INVALID'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [validatorOpen, setValidatorOpen] = useState(false);
  const [adHocQuery, setAdHocQuery] = useState(DEFAULT_AD_HOC_QUERY);
  const [adHocVarsText, setAdHocVarsText] = useState(DEFAULT_AD_HOC_VARS);

  const filteredOperations = useMemo(() => {
    return operations.filter((item) => {
      if (typeFilter === 'INVALID') {
        if (item.validation.valid && item.responseErrors.length === 0) return false;
      } else if (typeFilter !== 'ALL' && item.operationType !== typeFilter) {
        return false;
      }
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        (item.operationName || '').toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.query.toLowerCase().includes(q) ||
        item.validation.rootFields.some((f) => f.toLowerCase().includes(q))
      );
    });
  }, [operations, typeFilter, search]);

  const activeItem = useMemo(() => {
    if (filteredOperations.length === 0) return null;
    if (selectedId) {
      const found = filteredOperations.find((item) => item.id === selectedId);
      if (found) return found;
    }
    return filteredOperations[0];
  }, [filteredOperations, selectedId]);

  const counts = useMemo(() => {
    let queries = 0;
    let mutations = 0;
    let subscriptions = 0;
    let invalid = 0;
    for (const op of operations) {
      if (op.operationType === 'query') queries++;
      else if (op.operationType === 'mutation') mutations++;
      else if (op.operationType === 'subscription') subscriptions++;
      if (!op.validation.valid || op.responseErrors.length > 0) invalid++;
    }
    return { total: operations.length, queries, mutations, subscriptions, invalid };
  }, [operations]);

  const handleCopyCurl = async (item: ParsedGraphQLTrafficItem) => {
    await copyTextToClipboard(networkEntryToCurlBash(item.sourceEntry));
    setCopiedId(item.id);
    onNotify('Copied GraphQL request as cURL (bash).');
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === item.id ? null : curr));
    }, 1800);
  };

  const loadIntoValidator = (item: ParsedGraphQLTrafficItem) => {
    setAdHocQuery(item.query);
    setAdHocVarsText(item.variables ? JSON.stringify(item.variables, null, 2) : '{}');
    setValidatorOpen(true);
  };

  return (
    <div className={compact ? '' : 'space-y-4'}>
      {!compact && (
        <div className="border-b-2 border-[var(--border-strong)] pb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-brand text-xl font-extrabold uppercase tracking-tight text-[var(--ink)]">
              GraphQL Query & Mutation Inspector
            </h1>
            <p className="text-xs font-mono text-[var(--ink-muted)] mt-1">
              Parses GraphQL POST JSON, batch payloads, application/graphql, and GET query traffic with structural
              syntax and variable validation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSandboxLab && (
              <button
                type="button"
                onClick={onOpenSandboxLab}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)] whitespace-nowrap"
              >
                <FlaskConical className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>Open Sandbox Lab Target</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={validatorOpen}
              onClick={() => setValidatorOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 border font-mono text-[11px] font-bold uppercase whitespace-nowrap transition-colors ${
                validatorOpen
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
              }`}
            >
              <Braces className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{validatorOpen ? 'Hide Query Validator' : 'Ad-Hoc Validator'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Summary & Filter Toolbar */}
      <div
        className={`${
          compact ? 'p-3 border-b border-[var(--border)]' : 'p-3 border-2 border-[var(--border-strong)]'
        } bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-2.5`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL' as const, label: `All (${counts.total})` },
            { id: 'query' as const, label: `Queries (${counts.queries})` },
            { id: 'mutation' as const, label: `Mutations (${counts.mutations})` },
            { id: 'subscription' as const, label: `Subscriptions (${counts.subscriptions})` },
            { id: 'INVALID' as const, label: `Invalid / Errors (${counts.invalid})` },
          ].map((btn) => {
            const active = typeFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setTypeFilter(btn.id)}
                className={`px-2.5 py-1 border font-mono text-[10px] uppercase whitespace-nowrap tabular-nums transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="w-3 h-3 text-[var(--ink-faint)] absolute left-2 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Filter GraphQL operations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search op, field, URL..."
              className="pl-6 pr-2 py-1 w-44 border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {compact && (
            <button
              type="button"
              aria-pressed={validatorOpen}
              onClick={() => setValidatorOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 border font-mono text-[11px] uppercase whitespace-nowrap ${
                validatorOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                  : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
              }`}
            >
              <Braces className="w-3 h-3" aria-hidden="true" />
              <span>Validator</span>
            </button>
          )}

          {onClearNetwork && !compact && (
            <button
              type="button"
              onClick={onClearNetwork}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)]"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Clear Traffic</span>
            </button>
          )}
        </div>
      </div>

      {validatorOpen && (
        <GraphQLAdHocValidator
          compact={compact}
          query={adHocQuery}
          varsText={adHocVarsText}
          onQueryChange={setAdHocQuery}
          onVarsTextChange={setAdHocVarsText}
        />
      )}

      {/* Captured GraphQL Traffic Split View */}
      <div
        className={`${
          compact ? '' : 'panel-chrome'
        } overflow-hidden bg-[var(--surface)]`}
      >
        {filteredOperations.length === 0 ? (
          <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)] space-y-3">
            <div className="font-bold text-[var(--ink)]">
              {operations.length === 0
                ? 'No GraphQL queries or mutations captured in proxy traffic yet.'
                : 'No captured GraphQL operations match the active filter.'}
            </div>
            <div>
              Navigate to <span className="text-[var(--ink)]">/sandbox/lab</span> inside Chromium and trigger a GraphQL
              query or mutation, or open the Ad-Hoc Validator above.
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onOpenSandboxLab && (
                <button
                  type="button"
                  onClick={onOpenSandboxLab}
                  className="px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-bold uppercase text-[11px]"
                >
                  Launch /sandbox/lab in Chromium
                </button>
              )}
              {!validatorOpen && (
                <button
                  type="button"
                  onClick={() => setValidatorOpen(true)}
                  className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] uppercase text-[11px]"
                >
                  Open Ad-Hoc Validator
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
            <div className={`${compact ? 'max-h-72' : 'max-h-[540px]'} lg:col-span-5 overflow-auto divide-y divide-[var(--border)]`}>
              {filteredOperations.map((item) => {
                const selected = activeItem?.id === item.id;
                const hasIssue = !item.validation.valid || item.responseErrors.length > 0;
                const hasWarn = item.validation.warnings.length > 0;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-3 font-mono text-[11px] transition-colors ${
                      selected ? 'bg-[var(--accent-dim)]' : 'hover:bg-[var(--surface-deep)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`px-1.5 py-0.5 border text-[10px] font-bold uppercase ${graphqlOpKindClass(item.operationType)}`}>
                          {item.operationType}
                        </span>
                        <span className="font-bold text-[var(--ink)] truncate">
                          {item.operationName || '<anonymous>'}
                        </span>
                        {item.batchSize > 1 && (
                          <span className="text-[10px] text-[var(--ink-faint)] tabular-nums">
                            [{item.batchIndex + 1}/{item.batchSize}]
                          </span>
                        )}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 shrink-0 text-[10px] font-bold tabular-nums ${
                          hasIssue ? 'text-red-500' : hasWarn ? 'text-amber-500' : 'text-emerald-500'
                        }`}
                      >
                        {hasIssue ? (
                          <>
                            <XCircle className="w-3 h-3" aria-hidden="true" />
                            <span>Invalid</span>
                          </>
                        ) : hasWarn ? (
                          <>
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                            <span>Valid (Warn)</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            <span>Valid</span>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--ink-muted)] tabular-nums">
                      <span className="truncate">
                        Fields: {item.validation.rootFields.join(', ') || '—'} · Depth {item.validation.maxDepth}
                      </span>
                      <span className="shrink-0">
                        HTTP {item.status} · {item.durationMs}ms
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeItem && (
              <GraphQLOperationDetailPane
                activeItem={activeItem}
                compact={compact}
                copiedId={copiedId}
                onEditInValidator={loadIntoValidator}
                onCopyCurl={handleCopyCurl}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
