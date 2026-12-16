import React from 'react';
import type { HarDiffEntryResult } from '../shared/harDiff';

interface HarDiffDetailPaneProps {
  selectedEntry: HarDiffEntryResult | null;
}

export const HarDiffDetailPane: React.FC<HarDiffDetailPaneProps> = ({ selectedEntry }) => {
  return (
    <div className="lg:col-span-6 border-2 border-[var(--border-strong)] bg-[var(--surface)] p-4 space-y-4">
      {selectedEntry ? (
        <>
          <div className="border-b border-[var(--border)] pb-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-xs font-bold text-[var(--ink)] break-all">
                {selectedEntry.method} {selectedEntry.displayPath}
              </h2>
              <span className="font-mono text-[10px] uppercase px-2 py-0.5 border border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] tabular-nums">
                Call #{selectedEntry.occurrence}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2 font-mono text-[11px] tabular-nums">
              <div className="p-2 border border-[var(--border)] bg-[var(--surface-deep)]">
                <div className="text-[10px] text-[var(--ink-muted)] uppercase">Status A → B</div>
                <div className={selectedEntry.statusRegression ? 'text-red-500 font-bold' : 'text-[var(--ink)]'}>
                  {selectedEntry.baselineStatus ?? '—'} → {selectedEntry.candidateStatus ?? '—'}
                </div>
              </div>
              <div className="p-2 border border-[var(--border)] bg-[var(--surface-deep)]">
                <div className="text-[10px] text-[var(--ink-muted)] uppercase">Timing A → B</div>
                <div className={selectedEntry.latencyRegression ? 'text-amber-500 font-bold' : 'text-[var(--ink)]'}>
                  {selectedEntry.baselineTimeMs ?? '—'}ms → {selectedEntry.candidateTimeMs ?? '—'}ms
                  {selectedEntry.latencyPctChange !== null
                    ? ` (${selectedEntry.latencyPctChange > 0 ? '+' : ''}${selectedEntry.latencyPctChange}%)`
                    : ''}
                </div>
              </div>
              <div className="p-2 border border-[var(--border)] bg-[var(--surface-deep)]">
                <div className="text-[10px] text-[var(--ink-muted)] uppercase">Payload Size</div>
                <div className="text-[var(--ink)]">
                  {selectedEntry.payloadDiff.baselineBytes}B → {selectedEntry.payloadDiff.candidateBytes}B
                </div>
              </div>
            </div>
          </div>

          {/* Response Headers Diff */}
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)] font-bold">
              Response Headers Diff ({selectedEntry.headerDiffs.length})
            </div>
            {selectedEntry.headerDiffs.length === 0 ? (
              <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink-muted)]">
                No response header differences detected.
              </div>
            ) : (
              <div className="border border-[var(--border)] bg-[var(--surface-deep)] divide-y divide-[var(--border)] max-h-44 overflow-auto font-mono text-[11px]">
                {selectedEntry.headerDiffs.map((h) => (
                  <div key={`${h.kind}-${h.name}`} className="p-2 space-y-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[var(--ink)]">{h.name}</span>
                      <span
                        className={`uppercase text-[10px] font-bold ${
                          h.kind === 'added'
                            ? 'text-emerald-500'
                            : h.kind === 'removed'
                              ? 'text-red-500'
                              : 'text-amber-500'
                        }`}
                      >
                        {h.kind}
                      </span>
                    </div>
                    {h.baselineValue !== undefined && (
                      <div className="text-red-400 break-all">- A: {h.baselineValue}</div>
                    )}
                    {h.candidateValue !== undefined && (
                      <div className="text-emerald-400 break-all">+ B: {h.candidateValue}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Payload Line Diff */}
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)] font-bold">
              Response Payload Diff
            </div>
            {selectedEntry.payloadDiff.diffLines.length === 0 ? (
              <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink-muted)]">
                {selectedEntry.payloadDiff.textChanged
                  ? 'Response byte length changed.'
                  : 'Response payloads match across Baseline and Candidate.'}
              </div>
            ) : (
              <pre className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[11px] overflow-auto max-h-64 leading-relaxed">
                {selectedEntry.payloadDiff.diffLines.map((line, idx) => (
                  <div
                    key={idx}
                    className={
                      line.type === 'added'
                        ? 'bg-emerald-500/15 text-emerald-400 px-1'
                        : line.type === 'removed'
                          ? 'bg-red-500/15 text-red-400 px-1'
                          : 'text-[var(--ink-muted)] px-1'
                    }
                  >
                    {line.type === 'added' ? '+ ' : line.type === 'removed' ? '- ' : '  '}
                    {line.text}
                  </div>
                ))}
              </pre>
            )}
          </div>
        </>
      ) : (
        <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)]">
          Select an endpoint row on the left to inspect header and payload differences.
        </div>
      )}
    </div>
  );
};
