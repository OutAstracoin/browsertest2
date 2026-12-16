import React, { useMemo } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { parseAndValidateGraphQL, type GraphQLOperationKind } from '../shared/graphql';

export const DEFAULT_AD_HOC_QUERY = `query InspectCatalog($category: String) {
  catalog(category: $category) {
    id
    name
    sku
    price
  }
}`;

export const DEFAULT_AD_HOC_VARS = `{
  "category": "Hardware"
}`;

export function graphqlOpKindClass(kind: GraphQLOperationKind): string {
  if (kind === 'mutation') return 'border-amber-500/50 bg-amber-500/10 text-amber-500';
  if (kind === 'subscription') return 'border-purple-500/50 bg-purple-500/10 text-purple-400';
  if (kind === 'query') return 'border-sky-500/50 bg-sky-500/10 text-sky-400';
  return 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)]';
}

interface GraphQLAdHocValidatorProps {
  compact: boolean;
  query: string;
  varsText: string;
  onQueryChange: (next: string) => void;
  onVarsTextChange: (next: string) => void;
}

export const GraphQLAdHocValidator: React.FC<GraphQLAdHocValidatorProps> = ({
  compact,
  query,
  varsText,
  onQueryChange,
  onVarsTextChange,
}) => {
  const adHocParsed = useMemo(() => {
    let varsObj: Record<string, unknown> | null = null;
    let varsError: string | null = null;
    const trimmedVars = varsText.trim();
    if (trimmedVars) {
      try {
        const parsed = JSON.parse(trimmedVars) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          varsError = 'Variables JSON must be an object.';
        } else {
          varsObj = parsed as Record<string, unknown>;
        }
      } catch (err) {
        varsError = err instanceof Error ? err.message : 'Invalid Variables JSON';
      }
    }
    const validation = parseAndValidateGraphQL(query, varsObj, null);
    if (varsError) {
      validation.valid = false;
      validation.errors = [`Variables JSON error: ${varsError}`, ...validation.errors];
    }
    return validation;
  }, [query, varsText]);

  return (
    <section
      aria-label="Ad-hoc GraphQL Parser and Validator"
      className={`${
        compact ? 'border-b border-[var(--border)]' : 'border-2 border-[var(--border-strong)]'
      } bg-[var(--surface)] p-4 space-y-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-xs font-bold uppercase text-[var(--ink)]">
          Live GraphQL Document Parser &amp; Validator
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className={`px-2 py-0.5 border uppercase font-bold ${graphqlOpKindClass(adHocParsed.operationType)}`}>
            {adHocParsed.operationType}
          </span>
          <span className="text-[var(--ink-muted)] tabular-nums">
            Depth {adHocParsed.maxDepth} · Fields: {adHocParsed.rootFields.join(', ') || 'none'}
          </span>
          {adHocParsed.valid ? (
            <span className="inline-flex items-center gap-1 text-emerald-500 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Syntax &amp; Variables Valid</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-red-500 font-bold">
              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{adHocParsed.errors.length} Validation Error(s)</span>
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-7">
          <label htmlFor="gql-adhoc-query" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
            GraphQL Operation Document
          </label>
          <textarea
            id="gql-adhoc-query"
            rows={6}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2.5 font-mono text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div className="lg:col-span-5 space-y-2">
          <div>
            <label htmlFor="gql-adhoc-vars" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Variables JSON
            </label>
            <textarea
              id="gql-adhoc-vars"
              rows={4}
              value={varsText}
              onChange={(e) => onVarsTextChange(e.target.value)}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2.5 font-mono text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {adHocParsed.errors.length > 0 && (
            <div
              data-testid="gql-adhoc-errors"
              className="p-2.5 border border-red-500/40 bg-red-500/10 font-mono text-[11px] text-red-400 space-y-1"
            >
              {adHocParsed.errors.map((err, idx) => (
                <div key={idx}>• {err}</div>
              ))}
            </div>
          )}

          {adHocParsed.warnings.length > 0 && (
            <div className="p-2.5 border border-amber-500/40 bg-amber-500/10 font-mono text-[11px] text-amber-400 space-y-1">
              {adHocParsed.warnings.map((warn, idx) => (
                <div key={idx}>! {warn}</div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
