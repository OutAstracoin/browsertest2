import React, { useEffect, useState } from 'react';
import { Ban, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { ScriptCompilationEvent, ScriptMonitorConfig } from '../shared/types';

interface ScriptGuardPanelProps {
  config: ScriptMonitorConfig;
  events: ScriptCompilationEvent[];
  onSaveConfig: (cfg: ScriptMonitorConfig) => Promise<void>;
  onClearEvents: () => Promise<void>;
}

export const ScriptGuardPanel: React.FC<ScriptGuardPanelProps> = ({
  config,
  events,
  onSaveConfig,
  onClearEvents,
}) => {
  const [draft, setDraft] = useState<ScriptMonitorConfig>(config);
  const [newPattern, setNewPattern] = useState('');

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const handleSave = async (next: ScriptMonitorConfig) => {
    setDraft(next);
    await onSaveConfig(next);
  };

  const handleAddPattern = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPattern.trim();
    if (!clean || draft.blockedUrlPatterns.includes(clean)) return;
    setNewPattern('');
    await handleSave({
      ...draft,
      blockedUrlPatterns: [...draft.blockedUrlPatterns, clean],
    });
  };

  const blockedCount = events.filter((e) => e.blocked).length;
  const wasmCount = events.filter((e) => e.kind === 'wasm').length;
  const evalCount = events.filter((e) => e.kind === 'eval' || e.kind === 'new-function').length;
  const sourceMapCount = events.filter((e) => e.kind === 'bundler-sourcemap' || Boolean(e.sourceMapUrl)).length;

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border)] pb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink)]">Script Generation & Build Guard</h1>
          <p className="text-sm text-[var(--ink-muted)]">
            Detect V8 script compilation, dynamic eval/Function generation, inline scripts, Blob Workers, WebAssembly builds, and source-mapped bundles with real-time blocking.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSave({ ...draft, enabled: !draft.enabled })}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] text-xs font-semibold whitespace-nowrap ${
              draft.enabled
                ? 'bg-emerald-600 text-white'
                : 'border border-[var(--border-strong)] text-[var(--ink)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{draft.enabled ? 'Monitor Active' : 'Monitor Disabled'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onClearEvents()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] text-xs font-medium text-[var(--ink)] whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear Report</span>
          </button>
        </div>
      </div>

      {/* Report Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)]">
          <div className="text-xs text-slate-500">Detected Script Events</div>
          <div className="text-2xl font-bold mt-1 tabular-nums">{events.length}</div>
        </div>
        <div className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)]">
          <div className="text-xs text-slate-500">Blocked Compilations</div>
          <div className="text-2xl font-bold mt-1 tabular-nums text-red-600 dark:text-red-400">{blockedCount}</div>
        </div>
        <div className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)]">
          <div className="text-xs text-slate-500">Dynamic eval / Function</div>
          <div className="text-2xl font-bold mt-1 tabular-nums text-amber-600 dark:text-amber-400">{evalCount}</div>
        </div>
        <div className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)]">
          <div className="text-xs text-slate-500">WASM & SourceMap Builds</div>
          <div className="text-2xl font-bold mt-1 tabular-nums text-[var(--accent)]">
            {wasmCount} WASM · {sourceMapCount} Maps
          </div>
        </div>
      </div>

      {/* Blocking Policies */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">Runtime Compilation Blockers</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="block-dynamic-eval-checkbox"
                checked={draft.blockDynamicEval}
                onChange={(e) => void handleSave({ ...draft, blockDynamicEval: e.target.checked })}
              />
              <span>Block eval() & new Function()</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="block-wasm-checkbox"
                checked={draft.blockWasm}
                onChange={(e) => void handleSave({ ...draft, blockWasm: e.target.checked })}
              />
              <span>Block WebAssembly Compilation</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="block-inline-scripts-checkbox"
                checked={draft.blockInlineScripts}
                onChange={(e) => void handleSave({ ...draft, blockInlineScripts: e.target.checked })}
              />
              <span>Block Dynamic Inline &lt;script&gt;</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="block-blob-workers-checkbox"
                checked={draft.blockBlobWorkers}
                onChange={(e) => void handleSave({ ...draft, blockBlobWorkers: e.target.checked })}
              />
              <span>Block Blob Workers</span>
            </label>
          </div>
        </section>

        <section className="lg:col-span-6 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">Blocked External Script URL Patterns</h2>
          <form onSubmit={handleAddPattern} className="flex gap-2">
            <input
              type="text"
              aria-label="Block external script URL pattern"
              placeholder="e.g. analytics.js or cdn.example.com"
              value={newPattern}
              onChange={(e) => setNewPattern(e.target.value)}
              className="flex-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 text-xs font-mono"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[2px] bg-red-600 hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Block Pattern</span>
            </button>
          </form>
          <div className="space-y-1.5 max-h-32 overflow-auto">
            {draft.blockedUrlPatterns.length === 0 ? (
              <div className="text-xs text-slate-500">No external script URL patterns blocked.</div>
            ) : (
              draft.blockedUrlPatterns.map((pat) => (
                <div
                  key={pat}
                  className="flex items-center justify-between px-3 py-1.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/60 text-xs font-mono"
                >
                  <span className="truncate">{pat}</span>
                  <button
                    type="button"
                    aria-label={`Remove blocked script pattern ${pat}`}
                    onClick={() =>
                      void handleSave({
                        ...draft,
                        blockedUrlPatterns: draft.blockedUrlPatterns.filter((p) => p !== pat),
                      })
                    }
                    className="text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Detailed Compilation & Build Event Table */}
      <section className="border border-[var(--border)] rounded-[2px] bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface-deep)]/70 text-xs font-bold text-[var(--ink)]">
          Detailed Script Compilation & Build Report
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[var(--surface-deep)] text-slate-500 border-b border-[var(--border)] sticky top-0">
              <tr>
                <th className="py-2 px-3">Time</th>
                <th className="py-2 px-3">Event Kind</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Size</th>
                <th className="py-2 px-3">Source URL / Origin</th>
                <th className="py-2 px-3">Build / Snippet Detail</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No script compilation events captured yet. Visit a page or trigger events in /sandbox/lab.
                  </td>
                </tr>
              ) : (
                events.map((ev) => (
                  <tr key={ev.id} className="border-b border-slate-100 dark:border-slate-800/70 align-top">
                    <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold text-[var(--ink)]">
                      {ev.kind} ({ev.language})
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold">
                      <span className={ev.blocked ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>
                        {ev.blocked ? 'BLOCKED' : 'OBSERVED'}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums">{ev.lengthBytes} B</td>
                    <td className="py-2 px-3 font-mono break-all max-w-[220px]">{ev.url}</td>
                    <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300 max-w-xs break-all">
                      {ev.sourceMapUrl ? `SourceMap: ${ev.sourceMapUrl} · ` : ''}
                      {ev.snippet || ev.hash || '—'}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {ev.url.startsWith('http') && !draft.blockedUrlPatterns.includes(ev.url) && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleSave({
                              ...draft,
                              blockedUrlPatterns: [...draft.blockedUrlPatterns, ev.url],
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-[11px] font-medium whitespace-nowrap"
                        >
                          <Ban className="w-3 h-3" aria-hidden="true" />
                          <span>Block URL</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
