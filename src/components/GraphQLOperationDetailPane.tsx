import React from 'react';
import { Check, Copy } from 'lucide-react';
import type { ParsedGraphQLTrafficItem } from '../shared/graphql';
import { graphqlOpKindClass } from './GraphQLAdHocValidator';

interface GraphQLOperationDetailPaneProps {
  activeItem: ParsedGraphQLTrafficItem;
  compact: boolean;
  copiedId: string | null;
  onEditInValidator: (item: ParsedGraphQLTrafficItem) => void;
  onCopyCurl: (item: ParsedGraphQLTrafficItem) => Promise<void>;
}

export const GraphQLOperationDetailPane: React.FC<GraphQLOperationDetailPaneProps> = ({
  activeItem,
  compact,
  copiedId,
  onEditInValidator,
  onCopyCurl,
}) => {
  return (
    <div
      className={`${
        compact ? 'max-h-72' : 'max-h-[540px]'
      } lg:col-span-7 overflow-auto p-3.5 space-y-3 bg-[var(--surface-deep)] text-xs font-mono`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`px-2 py-0.5 border text-[10px] font-bold uppercase ${graphqlOpKindClass(activeItem.operationType)}`}>
            {activeItem.operationType}
          </span>
          <span className="font-bold text-[var(--ink)] truncate">
            {activeItem.operationName || '<anonymous operation>'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onEditInValidator(activeItem)}
            className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[11px] text-[var(--ink)] uppercase"
          >
            Edit in Validator
          </button>
          <button
            type="button"
            onClick={() => void onCopyCurl(activeItem)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 border text-[11px] uppercase ${
              copiedId === activeItem.id
                ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-500 font-bold'
                : 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]'
            }`}
          >
            {copiedId === activeItem.id ? (
              <>
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Copied cURL</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>Copy cURL (bash)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Validation Status Banner */}
      <div
        className={`p-2.5 border text-[11px] space-y-1 ${
          !activeItem.validation.valid || activeItem.responseErrors.length > 0
            ? 'border-red-500/40 bg-red-500/10 text-red-400'
            : activeItem.validation.warnings.length > 0
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
        }`}
      >
        <div className="font-bold">
          {activeItem.validation.valid && activeItem.responseErrors.length === 0
            ? 'Validation Passed — Document structure & variable bindings verified'
            : 'Validation / Execution Issues Detected'}
        </div>
        {activeItem.validation.errors.map((err, idx) => (
          <div key={`err-${idx}`}>• Syntax/Binding Error: {err}</div>
        ))}
        {activeItem.responseErrors.map((err, idx) => (
          <div key={`rerr-${idx}`}>• Server GraphQL Error: {err}</div>
        ))}
        {activeItem.validation.warnings.map((warn, idx) => (
          <div key={`warn-${idx}`}>! Warning: {warn}</div>
        ))}
      </div>

      {/* Metadata Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
        <div className="p-2 border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[10px] text-[var(--ink-faint)] uppercase">Root Fields</div>
          <div className="font-bold text-[var(--ink)] truncate">
            {activeItem.validation.rootFields.join(', ') || '—'}
          </div>
        </div>
        <div className="p-2 border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[10px] text-[var(--ink-faint)] uppercase">Selection Depth</div>
          <div className="font-bold text-[var(--ink)] tabular-nums">{activeItem.validation.maxDepth}</div>
        </div>
        <div className="p-2 border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[10px] text-[var(--ink-faint)] uppercase">Variables Declared</div>
          <div className="font-bold text-[var(--ink)] truncate">
            {activeItem.validation.definedVariables.map((v) => `$${v}`).join(', ') || 'None'}
          </div>
        </div>
        <div className="p-2 border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[10px] text-[var(--ink-faint)] uppercase">HTTP Status</div>
          <div className="font-bold text-[var(--ink)] tabular-nums">
            {activeItem.status} ({activeItem.durationMs}ms)
          </div>
        </div>
      </div>

      <div>
        <div className="text-[10px] uppercase text-[var(--ink-muted)] font-bold mb-1">
          Parsed Query / Mutation Document
        </div>
        <pre className="p-2.5 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink)] whitespace-pre-wrap">
          {activeItem.query}
        </pre>
      </div>

      <div>
        <div className="text-[10px] uppercase text-[var(--ink-muted)] font-bold mb-1">
          Parsed Variables JSON
        </div>
        <pre className="p-2.5 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)]">
          {activeItem.variables ? JSON.stringify(activeItem.variables, null, 2) : '{}'}
        </pre>
      </div>

      {activeItem.responseSnippet && (
        <div>
          <div className="text-[10px] uppercase text-[var(--ink-muted)] font-bold mb-1">
            Response Payload Preview
          </div>
          <pre className="p-2.5 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)] max-h-40">
            {activeItem.responseSnippet}
          </pre>
        </div>
      )}
    </div>
  );
};
