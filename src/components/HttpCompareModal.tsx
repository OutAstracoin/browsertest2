import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  GitCompare,
  X,
} from 'lucide-react';
import {
  compareNetworkEntries,
  formatHttpComparisonMarkdown,
  type AlignedKeyValueRow,
  type HttpBodyComparison,
} from '../shared/httpCompare';
import type { NetworkLogEntry } from '../shared/types';

interface HttpCompareModalProps {
  open: boolean;
  entries: NetworkLogEntry[];
  initialIdA: string | null;
  initialIdB: string | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type CompareSubView = 'headers' | 'request-body' | 'response-body';

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function formatEntryOptionLabel(entry: NetworkLogEntry, idx: number): string {
  const path = entry.path || entry.url;
  const trimmedPath = path.length > 52 ? `${path.slice(0, 49)}...` : path;
  return `#${idx + 1} ${entry.method} ${trimmedPath} · HTTP ${entry.status} (${entry.durationMs}ms)`;
}

function rowHighlightClass(status: AlignedKeyValueRow['status']): string {
  if (status === 'changed') return 'bg-amber-500/10';
  if (status === 'added') return 'bg-emerald-500/10';
  if (status === 'removed') return 'bg-red-500/10';
  return '';
}

function rowStatusBadge(status: AlignedKeyValueRow['status']): React.ReactNode {
  if (status === 'same') {
    return <span className="text-[10px] text-[var(--ink-faint)] uppercase">Same</span>;
  }
  if (status === 'changed') {
    return <span className="text-[10px] font-bold text-amber-500 uppercase">Modified</span>;
  }
  if (status === 'added') {
    return <span className="text-[10px] font-bold text-emerald-500 uppercase">Only B</span>;
  }
  return <span className="text-[10px] font-bold text-red-500 uppercase">Only A</span>;
}

const AlignedSectionTable: React.FC<{
  title: string;
  rows: AlignedKeyValueRow[];
  diffOnly: boolean;
}> = ({ title, rows, diffOnly }) => {
  const visibleRows = diffOnly ? rows.filter((r) => r.status !== 'same') : rows;
  const diffCount = rows.filter((r) => r.status !== 'same').length;

  return (
    <div className="border border-[var(--border-strong)] bg-[var(--surface-deep)]">
      <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)] flex items-center justify-between">
        <span className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--ink)]">
          {title} ({visibleRows.length})
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
          {diffCount > 0 ? `${diffCount} difference${diffCount === 1 ? '' : 's'}` : 'Identical'}
        </span>
      </div>
      {visibleRows.length === 0 ? (
        <div className="p-4 text-center font-mono text-[11px] text-[var(--ink-muted)]">
          {rows.length === 0 ? 'None captured for either request.' : 'No differences detected under current filter.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-mono text-[11px]">
            <thead className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--ink-muted)] bg-[var(--surface)]">
              <tr>
                <th className="py-1.5 px-3 w-48">Header / Key</th>
                <th className="py-1.5 px-3 w-20">State</th>
                <th className="py-1.5 px-3">Capture A (Left)</th>
                <th className="py-1.5 px-3">Capture B (Right)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visibleRows.map((row) => (
                <tr key={row.key} className={rowHighlightClass(row.status)}>
                  <td className="py-1.5 px-3 font-bold text-[var(--ink)] align-top break-all">{row.key}</td>
                  <td className="py-1.5 px-3 align-top whitespace-nowrap">{rowStatusBadge(row.status)}</td>
                  <td className="py-1.5 px-3 align-top text-[var(--ink-muted)] break-all">
                    {row.valueA !== undefined ? row.valueA || '""' : <span className="text-[var(--ink-faint)]">—</span>}
                  </td>
                  <td className="py-1.5 px-3 align-top text-[var(--ink)] break-all">
                    {row.valueB !== undefined ? row.valueB || '""' : <span className="text-[var(--ink-faint)]">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const SideBySideBodyView: React.FC<{
  label: string;
  bodyDiff: HttpBodyComparison;
  diffOnly: boolean;
}> = ({ label, bodyDiff, diffOnly }) => {
  const visibleDiffLines = diffOnly ? bodyDiff.diffLines.filter((l) => l.type !== 'same') : bodyDiff.diffLines;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="border border-[var(--border-strong)] bg-[var(--surface-deep)] flex flex-col">
          <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)] flex items-center justify-between font-mono text-[11px]">
            <span className="font-bold text-[var(--ink)]">Capture A · {label}</span>
            <span className="text-[var(--ink-muted)] tabular-nums">{bodyDiff.bytesA}B</span>
          </div>
          <pre className="p-3 font-mono text-[11px] text-[var(--ink-muted)] overflow-auto max-h-64 whitespace-pre-wrap break-words">
            {bodyDiff.textA || '— Empty body —'}
          </pre>
        </div>

        <div className="border border-[var(--border-strong)] bg-[var(--surface-deep)] flex flex-col">
          <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)] flex items-center justify-between font-mono text-[11px]">
            <span className="font-bold text-[var(--ink)]">Capture B · {label}</span>
            <span className="text-[var(--ink-muted)] tabular-nums">{bodyDiff.bytesB}B</span>
          </div>
          <pre className="p-3 font-mono text-[11px] text-[var(--ink)] overflow-auto max-h-64 whitespace-pre-wrap break-words">
            {bodyDiff.textB || '— Empty body —'}
          </pre>
        </div>
      </div>

      <div className="border border-[var(--border-strong)] bg-[var(--surface-deep)]">
        <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)] flex items-center justify-between font-mono text-[11px]">
          <span className="font-bold uppercase text-[var(--ink)]">Line-by-Line Diff ({label})</span>
          <span className={`text-[10px] font-bold uppercase ${bodyDiff.changed ? 'text-amber-500' : 'text-emerald-500'}`}>
            {bodyDiff.changed ? 'Changed' : 'Exact Match'}
          </span>
        </div>
        {visibleDiffLines.length === 0 ? (
          <div className="p-4 text-center font-mono text-[11px] text-[var(--ink-muted)]">
            {bodyDiff.textA || bodyDiff.textB ? 'Bodies match identically.' : 'No body payload recorded for either capture.'}
          </div>
        ) : (
          <pre className="p-2 font-mono text-[11px] overflow-auto max-h-60 space-y-0.5">
            {visibleDiffLines.map((line, idx) => (
              <div
                key={`${idx}-${line.type}`}
                className={`px-2 py-0.5 whitespace-pre-wrap break-all ${
                  line.type === 'added'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : line.type === 'removed'
                      ? 'bg-red-500/15 text-red-400'
                      : 'text-[var(--ink-muted)]'
                }`}
              >
                <span className="inline-block w-4 select-none font-bold">
                  {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                </span>
                {line.text}
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
};

export const HttpCompareModal: React.FC<HttpCompareModalProps> = ({
  open,
  entries,
  initialIdA,
  initialIdB,
  onClose,
  onNotify,
}) => {
  const [idA, setIdA] = useState<string>('');
  const [idB, setIdB] = useState<string>('');
  const [diffOnly, setDiffOnly] = useState<boolean>(false);
  const [subView, setSubView] = useState<CompareSubView>('headers');
  const [copiedReport, setCopiedReport] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    const fallbackA = entries[0]?.id || '';
    const fallbackB = entries[1]?.id || entries[0]?.id || '';
    setIdA(initialIdA && entries.some((e) => e.id === initialIdA) ? initialIdA : fallbackA);
    setIdB(initialIdB && entries.some((e) => e.id === initialIdB) ? initialIdB : fallbackB);
  }, [open, initialIdA, initialIdB, entries]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const entryA = useMemo(() => entries.find((e) => e.id === idA) || entries[0] || null, [entries, idA]);
  const entryB = useMemo(() => entries.find((e) => e.id === idB) || entries[1] || entries[0] || null, [entries, idB]);

  const comparison = useMemo(() => {
    if (!entryA || !entryB) return null;
    return compareNetworkEntries(entryA, entryB, { redactSensitive: true });
  }, [entryA, entryB]);

  if (!open) return null;

  const handleSwap = () => {
    setIdA(idB);
    setIdB(idA);
  };

  const handleCopyReport = async () => {
    if (!comparison) return;
    const md = formatHttpComparisonMarkdown(comparison);
    await copyTextSafe(md);
    setCopiedReport(true);
    onNotify('Copied side-by-side HTTP comparison report (Markdown).');
    window.setTimeout(() => setCopiedReport(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-5"
      role="presentation"
      onClick={(evt) => {
        if (evt.target === evt.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Side-by-Side HTTP Request and Response Comparison"
        data-testid="http-compare-modal"
        className="w-full max-w-6xl max-h-[90vh] flex flex-col panel-chrome bg-[var(--surface)] border-2 border-[var(--border-strong)] overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <GitCompare className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-sm sm:text-base font-bold text-[var(--ink)]">
              Side-by-Side HTTP Request & Response Comparison
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[11px] text-[var(--ink)] cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="compare-diff-only"
                checked={diffOnly}
                onChange={(e) => setDiffOnly(e.target.checked)}
              />
              <span>Differences Only</span>
            </label>

            <button
              type="button"
              onClick={handleSwap}
              disabled={!comparison}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Swap A / B</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyReport()}
              disabled={!comparison}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap"
            >
              {copiedReport ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                  <span>Copied Report</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy Diff Report</span>
                </>
              )}
            </button>

            <button
              type="button"
              aria-label="Close comparison modal"
              data-testid="close-compare-modal"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Body Content */}
        {!comparison ? (
          <div className="p-10 text-center font-mono text-xs text-[var(--ink-muted)]">
            Capture at least one HTTP request in the Network Inspector to compare requests side by side.
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Capture Pickers & Summary Deltas */}
            <div className="p-3.5 border-b border-[var(--border)] bg-[var(--surface)] space-y-3">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="compare-select-a"
                    className="block font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--ink-muted)] mb-1"
                  >
                    Capture A (Left Baseline)
                  </label>
                  <select
                    id="compare-select-a"
                    value={entryA?.id || ''}
                    onChange={(e) => setIdA(e.target.value)}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] rounded-none"
                  >
                    {entries.map((entry, idx) => (
                      <option key={entry.id} value={entry.id}>
                        {formatEntryOptionLabel(entry, idx)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="compare-select-b"
                    className="block font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--ink-muted)] mb-1"
                  >
                    Capture B (Right Comparison)
                  </label>
                  <select
                    id="compare-select-b"
                    value={entryB?.id || ''}
                    onChange={(e) => setIdB(e.target.value)}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] rounded-none"
                  >
                    {entries.map((entry, idx) => (
                      <option key={entry.id} value={entry.id}>
                        {formatEntryOptionLabel(entry, idx)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono">
                <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)]">
                  <div className="text-[10px] uppercase text-[var(--ink-faint)]">Status Contrast</div>
                  <div className="text-xs font-bold mt-0.5 tabular-nums flex items-center gap-1.5">
                    <span>{comparison.entryA.status}</span>
                    <span className="text-[var(--ink-faint)]">-&gt;</span>
                    <span className={comparison.statusRegression ? 'text-red-500' : 'text-[var(--ink)]'}>
                      {comparison.entryB.status}
                    </span>
                    {comparison.statusChanged && (
                      <span className="text-[10px] px-1 border border-amber-500/50 text-amber-500">Changed</span>
                    )}
                  </div>
                </div>

                <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)]">
                  <div className="text-[10px] uppercase text-[var(--ink-faint)]">Latency Delta</div>
                  <div
                    className={`text-xs font-bold mt-0.5 tabular-nums ${
                      comparison.latencyDeltaMs > 40
                        ? 'text-amber-500'
                        : comparison.latencyDeltaMs < -40
                          ? 'text-emerald-500'
                          : 'text-[var(--ink)]'
                    }`}
                  >
                    {comparison.entryA.durationMs}ms -&gt; {comparison.entryB.durationMs}ms (
                    {comparison.latencyDeltaMs >= 0 ? '+' : ''}
                    {comparison.latencyDeltaMs}ms)
                  </div>
                </div>

                <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)]">
                  <div className="text-[10px] uppercase text-[var(--ink-faint)]">Payload Size Delta</div>
                  <div className="text-xs font-bold mt-0.5 tabular-nums text-[var(--ink)]">
                    {comparison.entryA.sizeBytes}B -&gt; {comparison.entryB.sizeBytes}B (
                    {comparison.sizeDeltaBytes >= 0 ? '+' : ''}
                    {comparison.sizeDeltaBytes}B)
                  </div>
                </div>

                <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)]">
                  <div className="text-[10px] uppercase text-[var(--ink-faint)]">Diff Counts</div>
                  <div className="text-xs font-bold mt-0.5 tabular-nums text-[var(--ink)]">
                    {comparison.counts.queryDiffs}Q · {comparison.counts.reqHeaderDiffs} ReqH ·{' '}
                    {comparison.counts.resHeaderDiffs} ResH
                  </div>
                </div>
              </div>

              {/* View Sub-Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSubView('headers')}
                  className={`px-3 py-1.5 border font-mono text-[11px] uppercase whitespace-nowrap ${
                    subView === 'headers'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-bold'
                      : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] border-[var(--border-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  Query & Headers
                </button>
                <button
                  type="button"
                  onClick={() => setSubView('request-body')}
                  className={`px-3 py-1.5 border font-mono text-[11px] uppercase whitespace-nowrap ${
                    subView === 'request-body'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-bold'
                      : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] border-[var(--border-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  Request Body {comparison.requestBody.changed ? '• Diff' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setSubView('response-body')}
                  className={`px-3 py-1.5 border font-mono text-[11px] uppercase whitespace-nowrap ${
                    subView === 'response-body'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-bold'
                      : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] border-[var(--border-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  Response Body {comparison.responseBody.changed ? '• Diff' : ''}
                </button>
                <span className="ml-auto font-mono text-[10px] text-[var(--ink-faint)]">
                  Sensitive cookies & auth headers automatically redacted
                </span>
              </div>
            </div>

            {/* Scrollable Comparison Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5 bg-[var(--bg-canvas)]">
              {subView === 'headers' && (
                <>
                  <AlignedSectionTable
                    title="Query Parameters"
                    rows={comparison.queryParams}
                    diffOnly={diffOnly}
                  />
                  <AlignedSectionTable
                    title="Request Headers"
                    rows={comparison.requestHeaders}
                    diffOnly={diffOnly}
                  />
                  <AlignedSectionTable
                    title="Response Headers"
                    rows={comparison.responseHeaders}
                    diffOnly={diffOnly}
                  />
                </>
              )}

              {subView === 'request-body' && (
                <SideBySideBodyView
                  label="Request Payload"
                  bodyDiff={comparison.requestBody}
                  diffOnly={diffOnly}
                />
              )}

              {subView === 'response-body' && (
                <SideBySideBodyView
                  label="Response Payload"
                  bodyDiff={comparison.responseBody}
                  diffOnly={diffOnly}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
