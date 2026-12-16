import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import type {
  FuzzCaseResult,
  FuzzFindingSeverity,
  FuzzRunSummary,
} from '../shared/types';

export interface ApiFuzzerResultsSectionProps {
  activeRun: FuzzRunSummary | null;
}

const SEVERITY_STYLES: Record<FuzzFindingSeverity, string> = {
  anomaly: 'border-red-500/70 bg-red-500/15 text-red-500 font-bold',
  error: 'border-red-500/50 bg-red-500/10 text-red-400 font-bold',
  warning: 'border-amber-500/60 bg-amber-500/10 text-amber-500 font-bold',
  handled: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-500',
};

export const ApiFuzzerResultsSection: React.FC<ApiFuzzerResultsSectionProps> = ({ activeRun }) => {
  const [severityFilter, setSeverityFilter] = useState<'all' | FuzzFindingSeverity>('all');
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);

  const filteredResults = useMemo(() => {
    if (!activeRun) return [];
    if (severityFilter === 'all') return activeRun.results;
    return activeRun.results.filter((r) => r.severity === severityFilter);
  }, [activeRun, severityFilter]);

  const selectedResult: FuzzCaseResult | null = useMemo(() => {
    if (filteredResults.length === 0) return null;
    return filteredResults.find((r) => r.id === selectedResultId) || filteredResults[0];
  }, [filteredResults, selectedResultId]);

  return (
    <section className="panel-chrome overflow-hidden">
      <div className="px-4 py-2.5 border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          {(
            [
              { id: 'all', label: `All (${activeRun?.results.length || 0})` },
              { id: 'anomaly', label: `Anomalies (${activeRun?.anomalies || 0})` },
              { id: 'warning', label: `Warnings (${activeRun?.warnings || 0})` },
              { id: 'handled', label: `Handled (${activeRun?.handled || 0})` },
              { id: 'error', label: `Errors (${activeRun?.errors || 0})` },
            ] as Array<{ id: 'all' | FuzzFindingSeverity; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSeverityFilter(f.id)}
              className={`px-2.5 py-1 border uppercase whitespace-nowrap ${
                severityFilter === f.id
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-bold'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border-strong)] hover:text-[var(--ink)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {activeRun && (
          <span className="font-mono text-[11px] text-[var(--ink-muted)] truncate max-w-md">
            {activeRun.method} {activeRun.targetUrl}
          </span>
        )}
      </div>

      {!activeRun || activeRun.results.length === 0 ? (
        <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)]">
          Configure a target endpoint above and click <strong>Start Fuzz Run</strong> to test malformed JSON, SQL
          parameterization, and boundary limits.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
          <div className="lg:col-span-7 max-h-[380px] overflow-auto">
            <table className="w-full text-left border-collapse font-mono text-[11px]" data-testid="fuzz-results-table">
              <thead className="sticky top-0 bg-[var(--sidebar-bg)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)]">
                <tr>
                  <th className="py-2 px-3">Severity</th>
                  <th className="py-2 px-3">Category / Surface</th>
                  <th className="py-2 px-3">Payload Probe</th>
                  <th className="py-2 px-3 text-right">Status</th>
                  <th className="py-2 px-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredResults.map((row) => {
                  const isSelected = selectedResult?.id === row.id;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedResultId(row.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[var(--accent-dim)]' : 'hover:bg-[var(--accent-dim)]/40'
                      }`}
                    >
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className={`px-1.5 py-0.5 border text-[10px] uppercase ${SEVERITY_STYLES[row.severity]}`}>
                          {row.severity}
                        </span>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap text-[var(--ink-muted)]">
                        <span className="font-bold text-[var(--ink)]">{row.category}</span> · {row.surface}
                      </td>
                      <td className="py-2 px-3 max-w-[220px] truncate text-[var(--ink)]" title={row.payloadPreview}>
                        {row.label}
                      </td>
                      <td
                        className={`py-2 px-3 text-right tabular-nums whitespace-nowrap font-bold ${
                          row.status >= 500 || row.status === 0
                            ? 'text-red-500'
                            : row.status >= 400
                              ? 'text-amber-500'
                              : 'text-emerald-500'
                        }`}
                      >
                        {row.status || 'ERR'}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-[var(--ink-muted)]">
                        {row.durationMs}ms
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selectedResult && (
            <div className="lg:col-span-5 max-h-[380px] overflow-auto p-3.5 space-y-3 bg-[var(--surface-deep)] font-mono text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-[var(--ink)]">
                  {selectedResult.severity === 'anomaly' ? (
                    <ShieldAlert className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                  ) : selectedResult.severity === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                  )}
                  <span>{selectedResult.label}</span>
                </div>
                <span className={`px-2 py-0.5 border text-[10px] uppercase ${SEVERITY_STYLES[selectedResult.severity]}`}>
                  HTTP {selectedResult.status || 'ERR'} · {selectedResult.durationMs}ms
                </span>
              </div>

              <div>
                <div className="text-[10px] uppercase text-[var(--ink-muted)] mb-1">Mutated Target URL</div>
                <pre className="p-2 border border-[var(--border)] bg-[var(--surface)] overflow-x-auto text-[11px] text-[var(--ink)] whitespace-pre-wrap break-all">
                  {selectedResult.method} {selectedResult.url}
                </pre>
              </div>

              <div>
                <div className="text-[10px] uppercase text-[var(--ink-muted)] mb-1">Injected Payload</div>
                <pre className="p-2 border border-[var(--border)] bg-[var(--surface)] overflow-x-auto text-[11px] text-[var(--ink-muted)] whitespace-pre-wrap break-all">
                  {selectedResult.payloadPreview || '"" (empty string)'}
                </pre>
              </div>

              <div>
                <div className="text-[10px] uppercase text-[var(--ink-muted)] mb-1">Evaluation Findings</div>
                <ul className="space-y-1">
                  {selectedResult.findings.map((f, i) => (
                    <li key={i} className="p-2 border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]">
                      {f}
                    </li>
                  ))}
                </ul>
              </div>

              {selectedResult.responseSnippet && (
                <div>
                  <div className="text-[10px] uppercase text-[var(--ink-muted)] mb-1">Response Body Snippet</div>
                  <pre className="p-2 border border-[var(--border)] bg-[var(--surface)] overflow-auto max-h-36 text-[11px] text-[var(--ink-muted)] whitespace-pre-wrap break-all">
                    {selectedResult.responseSnippet}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
