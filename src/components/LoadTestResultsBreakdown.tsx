import React, { useMemo, useState } from 'react';
import type { LoadTestRunSummary } from '../shared/types';

interface LoadTestResultsBreakdownProps {
  displayRun: LoadTestRunSummary;
  history: LoadTestRunSummary[];
  onSelectHistoryRun: (id: string) => void;
  onClearHistory: () => Promise<void>;
}

export const LoadTestResultsBreakdown: React.FC<LoadTestResultsBreakdownProps> = ({
  displayRun,
  history,
  onSelectHistoryRun,
  onClearHistory,
}) => {
  const [sampleFilter, setSampleFilter] = useState<'all' | '2xx' | '429' | 'errors'>('all');

  const filteredSamples = useMemo(() => {
    const list = displayRun.recentSamples || [];
    if (sampleFilter === '2xx') return list.filter((s) => s.status >= 200 && s.status < 300);
    if (sampleFilter === '429') return list.filter((s) => s.status === 429 || s.rateLimited);
    if (sampleFilter === 'errors') {
      return list.filter((s) => s.status === 0 || (s.status >= 400 && s.status !== 429) || Boolean(s.error));
    }
    return list;
  }, [displayRun, sampleFilter]);

  const maxBucketCount = useMemo(
    () => Math.max(1, ...displayRun.latencyBuckets.map((b) => b.count)),
    [displayRun],
  );

  return (
    <div className="space-y-4">
      {/* Status Breakdown + Latency Histogram */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="panel-chrome p-5 space-y-3">
          <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
            HTTP Status Breakdown
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {Object.entries(displayRun.statusCounts)
              .sort((a, b) => b[1] - a[1])
              .map(([code, count]) => {
                const is429 = code === '429';
                const isErr = code === 'ERR' || code.startsWith('5');
                const is2xx = code.startsWith('2');
                return (
                  <div
                    key={code}
                    className="px-3 py-2.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] flex items-center justify-between gap-2"
                  >
                    <span
                      className={`text-xs font-mono font-bold ${
                        is429
                          ? 'text-amber-500'
                          : isErr
                            ? 'text-red-500'
                            : is2xx
                              ? 'text-emerald-500'
                              : 'text-[var(--ink)]'
                      }`}
                    >
                      {code === '429' ? '429 Limited' : code === '200' ? '200 OK' : code}
                    </span>
                    <span className="text-sm font-bold font-mono tabular-nums text-[var(--ink)]">
                      {count}
                    </span>
                  </div>
                );
              })}
          </div>
        </section>

        <section className="panel-chrome p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
              Response Latency Distribution
            </h3>
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">avg {displayRun.avgMs} ms</span>
          </div>
          <div className="space-y-2">
            {displayRun.latencyBuckets.map((bucket) => {
              const pct = Math.round((bucket.count / maxBucketCount) * 100);
              return (
                <div key={bucket.label} className="grid grid-cols-[72px_1fr_44px] items-center gap-3 text-xs">
                  <span className="font-mono text-[var(--ink-muted)] tabular-nums">{bucket.label}</span>
                  <div className="h-2.5 bg-[var(--surface-deep)] border border-[var(--border)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-150"
                      style={{ width: `${bucket.count > 0 ? Math.max(4, pct) : 0}%` }}
                    />
                  </div>
                  <span className="text-right font-mono tabular-nums text-[var(--ink)]">
                    {bucket.count}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Per-Endpoint Breakdown Table */}
      <section className="panel-chrome overflow-hidden">
        <div className="px-5 py-3 border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)]">
          <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
            Per-Endpoint Performance
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-[var(--sidebar-bg)] text-[10px] uppercase text-[var(--ink-muted)] border-b border-[var(--border-strong)]">
              <tr>
                <th className="py-2.5 px-4 font-bold">Method</th>
                <th className="py-2.5 px-4 font-bold">Endpoint URL</th>
                <th className="py-2.5 px-4 font-bold text-right">Requests</th>
                <th className="py-2.5 px-4 font-bold text-right">2xx OK</th>
                <th className="py-2.5 px-4 font-bold text-right">429 Limited</th>
                <th className="py-2.5 px-4 font-bold text-right">Errors</th>
                <th className="py-2.5 px-4 font-bold text-right">Avg ms</th>
                <th className="py-2.5 px-4 font-bold text-right">p95 ms</th>
                <th className="py-2.5 px-4 font-bold text-right">Max ms</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {displayRun.endpointStats.map((ep) => (
                <tr key={`${ep.method}-${ep.url}`} className="hover:bg-[var(--accent-dim)]/40">
                  <td className="py-2.5 px-4 font-bold text-[var(--ink)]">{ep.method}</td>
                  <td className="py-2.5 px-4 text-[var(--ink-muted)] max-w-xs truncate">
                    {ep.url}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{ep.count}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-emerald-500">
                    {ep.success2xx}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-amber-500">
                    {ep.rateLimited429}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-red-500">
                    {ep.errors}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{ep.avgMs}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums font-bold text-[var(--ink)]">{ep.p95Ms}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{ep.maxMs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Samples & Run History */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 panel-chrome overflow-hidden">
          <div className="px-5 py-3 border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
              Recent Request Samples
            </h3>
            <div className="flex items-center gap-1 bg-[var(--surface)] p-0.5 border border-[var(--border)]">
              {(
                [
                  ['all', 'All'],
                  ['2xx', '2xx OK'],
                  ['429', '429 Limited'],
                  ['errors', 'Errors'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSampleFilter(val)}
                  className={`px-2.5 py-1 font-mono text-[10px] uppercase whitespace-nowrap transition-colors ${
                    sampleFilter === val
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="sticky top-0 bg-[var(--sidebar-bg)] text-[10px] uppercase text-[var(--ink-muted)] border-b border-[var(--border-strong)]">
                <tr>
                  <th className="py-2 px-4 font-bold">#</th>
                  <th className="py-2 px-4 font-bold">Method</th>
                  <th className="py-2 px-4 font-bold">URL</th>
                  <th className="py-2 px-4 font-bold">Status</th>
                  <th className="py-2 px-4 font-bold text-right">Latency</th>
                  <th className="py-2 px-4 font-bold text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredSamples.map((s) => (
                  <tr key={s.seq} className="hover:bg-[var(--accent-dim)]/40">
                    <td className="py-2 px-4 tabular-nums text-[var(--ink-faint)]">{s.seq}</td>
                    <td className="py-2 px-4 font-bold text-[var(--ink)]">{s.method}</td>
                    <td className="py-2 px-4 text-[var(--ink-muted)] max-w-[240px] truncate">
                      {s.url}
                    </td>
                    <td className="py-2 px-4">
                      {s.status === 429 ? (
                        <span className="text-amber-500 font-bold">
                          429 Rate Limited{s.retryAfter ? ` (Retry ${s.retryAfter}s)` : ''}
                        </span>
                      ) : s.status === 0 || s.error ? (
                        <span className="text-red-500">{s.error || 'Network Error'}</span>
                      ) : (
                        <span
                          className={
                            s.status >= 200 && s.status < 300
                              ? 'text-emerald-500 font-bold'
                              : 'text-[var(--ink)]'
                          }
                        >
                          {s.status}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-4 text-right tabular-nums">{s.durationMs} ms</td>
                    <td className="py-2 px-4 text-right tabular-nums text-[var(--ink-muted)]">{s.sizeBytes} B</td>
                  </tr>
                ))}
                {filteredSamples.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-[var(--ink-muted)]">
                      No request samples match the selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Saved History */}
        <section className="panel-chrome overflow-hidden flex flex-col">
          <div className="px-5 py-3 border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex items-center justify-between gap-2">
            <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">Run History</h3>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => void onClearHistory()}
                className="font-mono text-[10px] uppercase text-[var(--ink-muted)] hover:text-red-500 whitespace-nowrap"
              >
                Clear History
              </button>
            )}
          </div>
          <div className="divide-y divide-[var(--border)] max-h-72 overflow-auto flex-1">
            {history.length === 0 ? (
              <p className="p-5 font-mono text-xs text-[var(--ink-muted)]">
                Completed load test runs are encrypted and stored in the local vault here.
              </p>
            ) : (
              history.map((run) => {
                const selected = displayRun.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => onSelectHistoryRun(run.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      selected
                        ? 'bg-[var(--accent-dim)]'
                        : 'hover:bg-[var(--surface-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--ink)] truncate">
                        {run.suiteName}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--ink-muted)] shrink-0">
                        {run.requestsPerSec.toFixed(1)} rps
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] font-mono tabular-nums text-[var(--ink-muted)]">
                      <span>p95 {run.p95Ms}ms</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-500">{run.success2xx} OK</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-500">{run.rateLimited429} 429</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
