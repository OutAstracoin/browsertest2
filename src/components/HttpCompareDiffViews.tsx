import React from 'react';
import type { AlignedKeyValueRow, HttpBodyComparison } from '../shared/httpCompare';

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

export const AlignedSectionTable: React.FC<{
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

export const SideBySideBodyView: React.FC<{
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
