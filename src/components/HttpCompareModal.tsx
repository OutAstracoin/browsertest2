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
} from '../shared/httpCompare';
import type { NetworkLogEntry } from '../shared/types';
import { copyTextToClipboard } from '../utils/clipboard';
import { AlignedSectionTable, SideBySideBodyView } from './HttpCompareDiffViews';

interface HttpCompareModalProps {
  open: boolean;
  entries: NetworkLogEntry[];
  initialIdA: string | null;
  initialIdB: string | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type CompareSubView = 'headers' | 'request-body' | 'response-body';

function formatEntryOptionLabel(entry: NetworkLogEntry, idx: number): string {
  const path = entry.path || entry.url;
  const trimmedPath = path.length > 52 ? `${path.slice(0, 49)}...` : path;
  return `#${idx + 1} ${entry.method} ${trimmedPath} · HTTP ${entry.status} (${entry.durationMs}ms)`;
}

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
    await copyTextToClipboard(md);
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
