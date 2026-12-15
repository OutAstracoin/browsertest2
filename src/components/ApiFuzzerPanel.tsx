import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  Play,
  ShieldAlert,
  Square,
  Zap,
} from 'lucide-react';
import { FUZZ_PAYLOAD_CATALOG, networkLogToFuzzTarget } from '../shared/apiFuzzer';
import type {
  FuzzCaseResult,
  FuzzCategory,
  FuzzFindingSeverity,
  FuzzRunConfig,
  FuzzRunSummary,
  FuzzSurface,
  NetworkLogEntry,
} from '../shared/types';

interface ApiFuzzerPanelProps {
  activeRun: FuzzRunSummary | null;
  networkLogs: NetworkLogEntry[];
  onStartRun: (config: FuzzRunConfig) => Promise<void>;
  onStopRun: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const SEVERITY_STYLES: Record<FuzzFindingSeverity, string> = {
  anomaly: 'border-red-500/70 bg-red-500/15 text-red-500 font-bold',
  error: 'border-red-500/50 bg-red-500/10 text-red-400 font-bold',
  warning: 'border-amber-500/60 bg-amber-500/10 text-amber-500 font-bold',
  handled: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-500',
};

function defaultOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
}

function triggerDownloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ApiFuzzerPanel: React.FC<ApiFuzzerPanelProps> = ({
  activeRun,
  networkLogs,
  onStartRun,
  onStopRun,
  onNotify,
}) => {
  const [config, setConfig] = useState<FuzzRunConfig>(() => ({
    targetName: 'Sandbox API Validation Target',
    method: 'POST',
    targetUrl: `${defaultOrigin()}/api/sandbox/fuzz-target`,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    baseBody: JSON.stringify({ id: '100', sku: 'PRB-01' }, null, 2),
    queryParamName: 'q',
    bodyFieldName: 'id',
    headerTargetName: 'X-Fuzz-Input',
    categories: ['malformed', 'sqli', 'boundary'],
    surfaces: ['query', 'json-body', 'header'],
    customPayloads: [],
    concurrency: 3,
    timeoutMs: 4000,
    maxCases: 45,
  }));

  const [selectedImportId, setSelectedImportId] = useState<string>('');
  const [customPayloadsText, setCustomPayloadsText] = useState<string>(
    '{"unexpected":"nested"}\n-999999999\n../../etc/passwd',
  );
  const [severityFilter, setSeverityFilter] = useState<'all' | FuzzFindingSeverity>('all');
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const isRunning = activeRun?.status === 'running';

  const importableLogs = useMemo(() => {
    return networkLogs.filter((entry) => entry.method !== 'CONNECT' && !entry.blocked).slice(0, 40);
  }, [networkLogs]);

  const categoryCounts = useMemo(() => {
    return {
      malformed: FUZZ_PAYLOAD_CATALOG.filter((p) => p.category === 'malformed').length,
      sqli: FUZZ_PAYLOAD_CATALOG.filter((p) => p.category === 'sqli').length,
      boundary: FUZZ_PAYLOAD_CATALOG.filter((p) => p.category === 'boundary').length,
    };
  }, []);

  const filteredResults = useMemo(() => {
    if (!activeRun) return [];
    if (severityFilter === 'all') return activeRun.results;
    return activeRun.results.filter((r) => r.severity === severityFilter);
  }, [activeRun, severityFilter]);

  const selectedResult: FuzzCaseResult | null = useMemo(() => {
    if (filteredResults.length === 0) return null;
    return filteredResults.find((r) => r.id === selectedResultId) || filteredResults[0];
  }, [filteredResults, selectedResultId]);

  const toggleCategory = (cat: FuzzCategory) => {
    setConfig((prev) => ({
      ...prev,
      categories: prev.categories.includes(cat)
        ? prev.categories.filter((c) => c !== cat)
        : [...prev.categories, cat],
    }));
  };

  const toggleSurface = (surface: FuzzSurface) => {
    setConfig((prev) => ({
      ...prev,
      surfaces: prev.surfaces.includes(surface)
        ? prev.surfaces.filter((s) => s !== surface)
        : [...prev.surfaces, surface],
    }));
  };

  const handleLoadSandboxPreset = () => {
    setErrorMsg(null);
    setConfig((prev) => ({
      ...prev,
      targetName: 'Sandbox API Validation Target',
      method: 'POST',
      targetUrl: `${defaultOrigin()}/api/sandbox/fuzz-target`,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      baseBody: JSON.stringify({ id: '100', sku: 'PRB-01' }, null, 2),
      queryParamName: 'q',
      bodyFieldName: 'id',
      headerTargetName: 'X-Fuzz-Input',
      surfaces: ['query', 'json-body', 'header'],
    }));
    onNotify('Loaded built-in /api/sandbox/fuzz-target validation target.');
  };

  const handleImportCaptured = (logId: string) => {
    setSelectedImportId(logId);
    const entry = importableLogs.find((l) => l.id === logId);
    if (!entry) return;
    setErrorMsg(null);
    const mapped = networkLogToFuzzTarget(entry);
    setConfig((prev) => ({
      ...prev,
      targetName: mapped.targetName,
      method: mapped.method,
      targetUrl: mapped.targetUrl,
      headers: mapped.headers,
      baseBody: mapped.baseBody || prev.baseBody,
      queryParamName: mapped.queryParamName,
      bodyFieldName: mapped.bodyFieldName,
    }));
    onNotify(`Imported captured request ${mapped.method} ${entry.path || entry.url} into API Fuzzer.`);
  };

  const handleStartOrStop = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      if (isRunning) {
        await onStopRun();
        onNotify('Stopped active API fuzzing run.');
      } else {
        const customLines = customPayloadsText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        await onStartRun({
          ...config,
          customPayloads: customLines,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to start fuzzing run');
    } finally {
      setBusy(false);
    }
  };

  const progressPct =
    activeRun && activeRun.plannedCases > 0
      ? Math.min(100, Math.round((activeRun.completedCases / activeRun.plannedCases) * 100))
      : 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <section className="panel-chrome p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Zap className="w-5 h-5 text-[var(--accent)] shrink-0" aria-hidden="true" />
              <h1 className="font-display text-lg font-bold text-[var(--ink)]">API Input Fuzzer</h1>
            </div>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              Inject malformed payloads, SQL sanitization probes, and numeric/string boundaries across query params,
              JSON bodies, and HTTP headers to surface unhandled 5xx crashes or diagnostic leaks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadSandboxPreset}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
            >
              <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Load Sandbox Target</span>
            </button>

            <button
              type="button"
              disabled={!activeRun || activeRun.results.length === 0}
              onClick={() => {
                if (!activeRun) return;
                triggerDownloadJson(
                  activeRun,
                  `prismqa-fuzz-report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
                );
                onNotify(`Exported ${activeRun.results.length} fuzz probe results as JSON.`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              data-testid="fuzzer-start-btn"
              disabled={busy}
              onClick={() => void handleStartOrStop()}
              className={`inline-flex items-center gap-1.5 px-4 py-2 font-mono text-[11px] font-bold uppercase whitespace-nowrap transition-colors ${
                isRunning
                  ? 'bg-[#ef4444] hover:bg-[#dc2626] text-white'
                  : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)]'
              }`}
            >
              {isRunning ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Stop Fuzz Run</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Start Fuzz Run</span>
                </>
              )}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="px-3 py-2 border border-red-500/60 bg-red-500/10 font-mono text-xs text-red-400"
          >
            {errorMsg}
          </div>
        )}

        {/* Configuration Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 pt-2 border-t border-[var(--border)]">
          {/* Left: Target Request & Surfaces */}
          <div className="xl:col-span-7 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-12">
                <label
                  htmlFor="fuzz-import-select"
                  className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                >
                  Import Captured Request from Network Inspector ({importableLogs.length} available)
                </label>
                <select
                  id="fuzz-import-select"
                  value={selectedImportId}
                  onChange={(e) => handleImportCaptured(e.target.value)}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] rounded-none"
                >
                  <option value="">— Select captured request to populate target —</option>
                  {importableLogs.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.method} {entry.host}
                      {entry.path} (HTTP {entry.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="fuzz-method"
                  className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                >
                  HTTP Method
                </label>
                <select
                  id="fuzz-method"
                  value={config.method}
                  onChange={(e) => setConfig((prev) => ({ ...prev, method: e.target.value }))}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] rounded-none"
                >
                  {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-9">
                <label
                  htmlFor="fuzz-target-url"
                  className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                >
                  Target URL (Local fuzzing allowed only on /api/sandbox/* or /sandbox/*)
                </label>
                <input
                  id="fuzz-target-url"
                  type="text"
                  value={config.targetUrl}
                  onChange={(e) => setConfig((prev) => ({ ...prev, targetUrl: e.target.value }))}
                  className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {/* Injection Surfaces */}
            <div className="p-3 border border-[var(--border)] bg-[var(--surface-deep)] space-y-2.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--ink-muted)] font-bold">
                Injection Surfaces & Field Targets
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.surfaces.includes('query')}
                      onChange={() => toggleSurface('query')}
                    />
                    <span>Query Param</span>
                  </label>
                  <input
                    type="text"
                    aria-label="Target query parameter name"
                    value={config.queryParamName}
                    onChange={(e) => setConfig((prev) => ({ ...prev, queryParamName: e.target.value }))}
                    placeholder="q"
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.surfaces.includes('json-body')}
                      onChange={() => toggleSurface('json-body')}
                    />
                    <span>JSON Body Field</span>
                  </label>
                  <input
                    type="text"
                    aria-label="Target JSON field name"
                    value={config.bodyFieldName}
                    onChange={(e) => setConfig((prev) => ({ ...prev, bodyFieldName: e.target.value }))}
                    placeholder="id"
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.surfaces.includes('header')}
                      onChange={() => toggleSurface('header')}
                    />
                    <span>HTTP Header</span>
                  </label>
                  <input
                    type="text"
                    aria-label="Target HTTP header name"
                    value={config.headerTargetName}
                    onChange={(e) => setConfig((prev) => ({ ...prev, headerTargetName: e.target.value }))}
                    placeholder="X-Fuzz-Input"
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]"
                  />
                </div>
              </div>

              {config.surfaces.includes('json-body') && (
                <div>
                  <label
                    htmlFor="fuzz-base-body"
                    className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Baseline JSON Request Body
                  </label>
                  <textarea
                    id="fuzz-base-body"
                    rows={4}
                    value={config.baseBody || ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, baseBody: e.target.value }))}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Right: Payload Dictionaries & Run Limits */}
          <div className="xl:col-span-5 space-y-3">
            <div className="p-3 border border-[var(--border)] bg-[var(--surface-deep)] space-y-2.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--ink-muted)] font-bold">
                Fuzz Payload Dictionaries
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <label className="flex items-center gap-2 p-2 border border-[var(--border)] bg-[var(--surface)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.categories.includes('malformed')}
                    onChange={() => toggleCategory('malformed')}
                  />
                  <span>Malformed ({categoryCounts.malformed})</span>
                </label>

                <label className="flex items-center gap-2 p-2 border border-[var(--border)] bg-[var(--surface)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.categories.includes('sqli')}
                    onChange={() => toggleCategory('sqli')}
                  />
                  <span>SQLi QA Probes ({categoryCounts.sqli})</span>
                </label>

                <label className="flex items-center gap-2 p-2 border border-[var(--border)] bg-[var(--surface)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.categories.includes('boundary')}
                    onChange={() => toggleCategory('boundary')}
                  />
                  <span>Boundary Values ({categoryCounts.boundary})</span>
                </label>

                <label className="flex items-center gap-2 p-2 border border-[var(--border)] bg-[var(--surface)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.categories.includes('custom')}
                    onChange={() => toggleCategory('custom')}
                  />
                  <span>Custom Payloads</span>
                </label>
              </div>

              {config.categories.includes('custom') && (
                <div>
                  <label
                    htmlFor="fuzz-custom-lines"
                    className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Custom Payloads (one per line)
                  </label>
                  <textarea
                    id="fuzz-custom-lines"
                    rows={3}
                    value={customPayloadsText}
                    onChange={(e) => setCustomPayloadsText(e.target.value)}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 font-mono text-[11px] text-[var(--ink)]"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <label
                    htmlFor="fuzz-concurrency"
                    className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Concurrency
                  </label>
                  <input
                    id="fuzz-concurrency"
                    type="number"
                    min={1}
                    max={8}
                    value={config.concurrency}
                    onChange={(e) => setConfig((prev) => ({ ...prev, concurrency: Number(e.target.value) || 1 }))}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] tabular-nums text-[var(--ink)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="fuzz-max-cases"
                    className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Max Cases
                  </label>
                  <input
                    id="fuzz-max-cases"
                    type="number"
                    min={1}
                    max={80}
                    value={config.maxCases}
                    onChange={(e) => setConfig((prev) => ({ ...prev, maxCases: Number(e.target.value) || 20 }))}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] tabular-nums text-[var(--ink)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="fuzz-timeout"
                    className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                  >
                    Timeout (ms)
                  </label>
                  <input
                    id="fuzz-timeout"
                    type="number"
                    min={500}
                    max={15000}
                    step={500}
                    value={config.timeoutMs}
                    onChange={(e) => setConfig((prev) => ({ ...prev, timeoutMs: Number(e.target.value) || 4000 }))}
                    className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] tabular-nums text-[var(--ink)]"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3" data-testid="fuzz-kpi-strip">
        <div className="panel-chrome p-3.5">
          <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Run Progress</div>
          <div className="font-mono text-lg font-bold text-[var(--ink)] mt-1 tabular-nums">
            {activeRun ? `${activeRun.completedCases}/${activeRun.plannedCases}` : 'Idle'}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-faint)] mt-0.5 uppercase">
            {activeRun ? `${activeRun.status} · ${progressPct}%` : 'Ready to fuzz'}
          </div>
        </div>

        <div className="panel-chrome p-3.5">
          <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Anomalies (5xx / Leaks)</div>
          <div className="font-mono text-lg font-bold text-red-500 mt-1 tabular-nums">
            {activeRun ? activeRun.anomalies : 0}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-faint)] mt-0.5">Unhandled crashes or leaks</div>
        </div>

        <div className="panel-chrome p-3.5">
          <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Warnings</div>
          <div className="font-mono text-lg font-bold text-amber-500 mt-1 tabular-nums">
            {activeRun ? activeRun.warnings : 0}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-faint)] mt-0.5">Slow or permissive 2xx</div>
        </div>

        <div className="panel-chrome p-3.5">
          <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Cleanly Handled</div>
          <div className="font-mono text-lg font-bold text-emerald-500 mt-1 tabular-nums">
            {activeRun ? activeRun.handled : 0}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-faint)] mt-0.5">Validated 4xx / Safe 2xx</div>
        </div>

        <div className="panel-chrome p-3.5">
          <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Avg Response Time</div>
          <div className="font-mono text-lg font-bold text-[var(--ink)] mt-1 tabular-nums">
            {activeRun ? `${activeRun.avgMs}ms` : '—'}
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-faint)] mt-0.5">
            Errors: {activeRun ? activeRun.errors : 0}
          </div>
        </div>
      </section>

      {/* Results Table & Detail Inspector */}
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
    </div>
  );
};
