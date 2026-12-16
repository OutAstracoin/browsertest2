import React, { useMemo } from 'react';
import { Check, Copy, GitCompare } from 'lucide-react';
import { networkEntryToCurlBash } from '../shared/curl';
import type { NetworkLogEntry } from '../shared/types';

interface NetworkDetailDrawerProps {
  entry: NetworkLogEntry;
  copiedId: string | null;
  onCompare: (entryId: string) => void;
  onCopyCurl: (curlCmd: string, copyKey: string) => void;
  onClose: () => void;
}

export const NetworkDetailDrawer: React.FC<NetworkDetailDrawerProps> = ({
  entry,
  copiedId,
  onCompare,
  onCopyCurl,
  onClose,
}) => {
  const curlPreview = useMemo(() => networkEntryToCurlBash(entry), [entry]);
  const copyKey = `detail-${entry.id}`;
  const isCopied = copiedId === copyKey;

  return (
    <div className="lg:col-span-5 max-h-72 overflow-auto p-3 space-y-3 bg-[var(--surface-deep)] text-xs">
      <div className="flex items-center justify-between gap-2">
        <div
          className="font-mono font-bold text-[var(--ink)] truncate"
          title={`${entry.method} ${entry.url}`}
        >
          {entry.method} {entry.url}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onCompare(entry.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] uppercase whitespace-nowrap"
          >
            <GitCompare className="w-3 h-3" aria-hidden="true" />
            <span>Compare</span>
          </button>
          <button
            type="button"
            onClick={() => onCopyCurl(curlPreview, copyKey)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 border font-mono text-[11px] uppercase whitespace-nowrap ${
              isCopied
                ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-500 font-bold'
                : 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]'
            }`}
          >
            {isCopied ? (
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
          <button
            type="button"
            onClick={onClose}
            className="font-mono text-[11px] text-[var(--ink-muted)] hover:text-[var(--accent)] shrink-0"
          >
            Close
          </button>
        </div>
      </div>

      <div className="text-[var(--ink-muted)] font-mono text-[11px]">
        Status: {entry.status} {entry.statusText} · Route: {entry.route}
      </div>

      <div>
        <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">cURL (bash)</div>
        <pre
          data-testid="network-curl-preview"
          className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink)] select-all whitespace-pre"
        >
          {curlPreview}
        </pre>
      </div>

      {entry.requestBody && (
        <div>
          <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Request Body</div>
          <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)] max-h-28">
            {entry.requestBody}
          </pre>
        </div>
      )}

      <div>
        <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Request Headers</div>
        <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)]">
          {JSON.stringify(entry.requestHeaders, null, 2)}
        </pre>
      </div>

      <div>
        <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Response Headers</div>
        <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)]">
          {JSON.stringify(entry.responseHeaders, null, 2)}
        </pre>
      </div>

      {entry.responseBodySnippet && (
        <div>
          <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Response Preview</div>
          <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)] max-h-36">
            {entry.responseBodySnippet}
          </pre>
        </div>
      )}
    </div>
  );
};
