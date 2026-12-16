import React, { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Gauge,
  Play,
  Plus,
  RotateCcw,
  Save,
  Square,
  Timer,
  Trash2,
} from 'lucide-react';
import { workbenchApi } from '../services/workbenchApi';
import { networkLogsToReplayTargets } from '../shared/loadTest';
import {
  buildLoadTestCsvReport,
  buildLoadTestPdfReport,
  buildLoadTestReportFilename,
} from '../shared/loadTestReport';
import type {
  BrowserProfile,
  LoadTestConfig,
  LoadTestRequestTarget,
  LoadTestRunSummary,
  LoadTestSuite,
  NetworkLogEntry,
} from '../shared/types';
import { triggerClientBlobDownload, triggerClientDownload } from '../utils/apiClient';
import { LoadTestLiveCharts } from './LoadTestLiveCharts';

interface LoadTestPanelProps {
  suites: LoadTestSuite[];
  history: LoadTestRunSummary[];
  activeRun: LoadTestRunSummary | null;
  networkLogs: NetworkLogEntry[];
  activeProfile: BrowserProfile;
  onStartRun: (config: LoadTestConfig) => Promise<void>;
  onStopRun: () => Promise<void>;
  onSaveSuite: (suite: LoadTestSuite) => Promise<void>;
  onDeleteSuite: (id: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];

interface LoadProfilePreset {
  id: string;
  label: string;
  concurrency: number;
  rampUpSec: number;
  totalRequests: number;
  delayBetweenRequestsMs: number;
}

const LOAD_PROFILE_PRESETS: LoadProfilePreset[] = [
  { id: 'burst', label: 'Burst 0s', concurrency: 10, rampUpSec: 0, totalRequests: 60, delayBetweenRequestsMs: 0 },
  { id: 'gradual', label: 'Ramp 4s', concurrency: 12, rampUpSec: 4, totalRequests: 180, delayBetweenRequestsMs: 120 },
  { id: 'sustained', label: 'Sustained 10s', concurrency: 20, rampUpSec: 10, totalRequests: 400, delayBetweenRequestsMs: 120 },
  { id: 'soak', label: 'Soak 30s', concurrency: 25, rampUpSec: 30, totalRequests: 750, delayBetweenRequestsMs: 150 },
];

export const LoadTestPanel: React.FC<LoadTestPanelProps> = ({
  suites,
  history,
  activeRun,
  networkLogs,
  activeProfile,
  onStartRun,
  onStopRun,
  onSaveSuite,
  onDeleteSuite,
  onClearHistory,
  onNotify,
}) => {
  const initialSuite = suites[0];
  const [selectedSuiteId, setSelectedSuiteId] = useState<string>(initialSuite?.id || 'custom');
  const [config, setConfig] = useState<LoadTestConfig>(() =>
    initialSuite?.config
      ? {
          ...initialSuite.config,
          rampUpSec: initialSuite.config.rampUpSec ?? 4,
        }
      : {
          suiteName: 'Recorded HTTP Load Suite',
          concurrency: 10,
          totalRequests: 48,
          rampUpSec: 4,
          timeoutMs: 5000,
          delayBetweenRequestsMs: 50,
          respectProfileHeaders: true,
          targets: [],
        },
  );
  const [expandedTargetId, setExpandedTargetId] = useState<string | null>(null);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [sampleFilter, setSampleFilter] = useState<'all' | '2xx' | '429' | 'errors'>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<boolean>(false);

  const isRunning = activeRun?.status === 'running';
  const rampUpSec = config.rampUpSec ?? 0;

  const displayRun = useMemo(() => {
    if (isRunning && activeRun) return activeRun;
    if (selectedHistoryId) {
      const found = history.find((h) => h.id === selectedHistoryId);
      if (found) return found;
    }
    return activeRun || history[0] || null;
  }, [activeRun, history, isRunning, selectedHistoryId]);

  const handleSelectSuite = (suiteId: string) => {
    setSelectedSuiteId(suiteId);
    const found = suites.find((s) => s.id === suiteId);
    if (found) {
      setConfig({
        ...found.config,
        rampUpSec: found.config.rampUpSec ?? 0,
        targets: found.config.targets.map((t) => ({ ...t, headers: { ...t.headers } })),
      });
      setErrorMsg(null);
    }
  };

  const applyLoadProfilePreset = (preset: LoadProfilePreset) => {
    setConfig((prev) => ({
      ...prev,
      concurrency: preset.concurrency,
      rampUpSec: preset.rampUpSec,
      totalRequests: preset.totalRequests,
      delayBetweenRequestsMs: preset.delayBetweenRequestsMs,
    }));
  };

  const handleImportRecordedTraffic = () => {
    setErrorMsg(null);
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
    const imported = networkLogsToReplayTargets(networkLogs, 25, origin);
    if (imported.length === 0) {
      setErrorMsg('No replayable HTTP requests found yet. Browse a target page first to capture traffic.');
      return;
    }
    setConfig((prev) => ({
      ...prev,
      targets: imported,
    }));
    onNotify(`Imported ${imported.length} recorded HTTP request${imported.length === 1 ? '' : 's'} into replay queue.`);
  };

  const handleAddTarget = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
    const next: LoadTestRequestTarget = {
      id: `tgt-${Date.now()}`,
      name: 'Custom Sandbox Endpoint',
      method: 'GET',
      url: `${origin}/api/sandbox/rate-limited`,
      headers: { Accept: 'application/json' },
      enabled: true,
    };
    setConfig((prev) => ({ ...prev, targets: [...prev.targets, next] }));
    setExpandedTargetId(next.id);
  };

  const updateTarget = (id: string, patch: Partial<LoadTestRequestTarget>) => {
    setConfig((prev) => ({
      ...prev,
      targets: prev.targets.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  };

  const removeTarget = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      targets: prev.targets.filter((t) => t.id !== id),
    }));
  };

  const handleRunOrStop = async () => {
    setErrorMsg(null);
    setBusyAction(true);
    try {
      if (isRunning) {
        await onStopRun();
      } else {
        setSelectedHistoryId(null);
        await onStartRun(config);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Load test execution failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveSuite = async () => {
    setErrorMsg(null);
    const id = selectedSuiteId && selectedSuiteId !== 'custom' ? selectedSuiteId : `load-suite-${Date.now()}`;
    const name = config.suiteName.trim() || 'Untitled Load Suite';
    try {
      await onSaveSuite({
        id,
        name,
        config: { ...config, suiteName: name },
        updatedAt: new Date().toISOString(),
      });
      setSelectedSuiteId(id);
      onNotify(`Saved load test suite "${name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save suite');
    }
  };

  const handleResetSandboxLimiter = async () => {
    try {
      await workbenchApi.resetSandboxRateLimiter();
      onNotify('Reset sandbox rate-limit sliding window.');
    } catch {
      setErrorMsg('Unable to reset sandbox rate limiter.');
    }
  };

  const handleExportReportCsv = (run: LoadTestRunSummary) => {
    try {
      const csv = buildLoadTestCsvReport(run);
      const filename = buildLoadTestReportFilename(run.suiteName, 'csv');
      triggerClientDownload(csv, filename, 'text/csv;charset=utf-8');
      onNotify(`Exported CSV load test summary (${filename}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export CSV report.');
    }
  };

  const handleExportReportPdf = (run: LoadTestRunSummary) => {
    try {
      const pdfBytes = buildLoadTestPdfReport(run);
      const filename = buildLoadTestReportFilename(run.suiteName, 'pdf');
      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      triggerClientBlobDownload(blob, filename);
      onNotify(`Exported PDF load test summary (${filename}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export PDF report.');
    }
  };

  const filteredSamples = useMemo(() => {
    if (!displayRun) return [];
    const list = displayRun.recentSamples || [];
    if (sampleFilter === '2xx') return list.filter((s) => s.status >= 200 && s.status < 300);
    if (sampleFilter === '429') return list.filter((s) => s.status === 429 || s.rateLimited);
    if (sampleFilter === 'errors') return list.filter((s) => s.status === 0 || (s.status >= 400 && s.status !== 429) || Boolean(s.error));
    return list;
  }, [displayRun, sampleFilter]);

  const maxBucketCount = useMemo(() => {
    if (!displayRun) return 1;
    return Math.max(1, ...displayRun.latencyBuckets.map((b) => b.count));
  }, [displayRun]);

  const enabledTargetCount = config.targets.filter((t) => t.enabled).length;
  const progressPct =
    displayRun && displayRun.plannedRequests > 0
      ? Math.min(100, Math.round((displayRun.completedRequests / displayRun.plannedRequests) * 100))
      : 0;

  const runRampSec = displayRun?.rampUpSec ?? 0;
  const runRampElapsedSec = ((displayRun?.rampUpElapsedMs ?? 0) / 1000).toFixed(1);
  const runRampProgressPct = displayRun?.rampUpProgressPct ?? (runRampSec > 0 ? 0 : 100);
  const runPhaseLabel =
    displayRun?.phase === 'ramping'
      ? 'Ramping Up'
      : displayRun?.phase === 'steady'
        ? 'Steady Load'
        : displayRun?.status === 'aborted'
          ? 'Stopped'
          : 'Completed';

  return (
    <div className="space-y-3.5">
      {/* Header & Concurrency / Ramp-Up Workbench Controls */}
      <section className="panel-chrome p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold text-[var(--ink)]">
              Load Testing Workbench
            </h1>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Configure virtual worker concurrency and staggered ramp-up timers to benchmark live throughput, latency, and rate limits.
            </p>
          </div>

          <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleImportRecordedTraffic}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import Recorded HTTP ({networkLogs.filter((l) => l.method !== 'CONNECT' && !l.blocked).length})</span>
            </button>

            <button
              type="button"
              onClick={() => void handleResetSandboxLimiter()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap shrink-0 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Limiter</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveSuite()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap shrink-0 transition-colors"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Save Suite</span>
            </button>

            <button
              type="button"
              data-testid="lt-run-btn"
              disabled={busyAction}
              onClick={() => void handleRunOrStop()}
              className={`inline-flex items-center gap-1.5 px-4 py-2 font-mono text-[11px] font-bold uppercase whitespace-nowrap shrink-0 transition-colors ${
                isRunning
                  ? 'bg-[#ef4444] hover:bg-[#dc2626] text-white'
                  : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)]'
              } disabled:opacity-60`}
            >
              {isRunning ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Stop Run</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Run Load Test</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Suite Selector & Quick Load Profiles */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-3 border-t border-[var(--border)]">
          <div className="lg:col-span-4">
            <label htmlFor="lt-suite-select" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Saved Suite
            </label>
            <div className="flex items-center gap-1.5">
              <select
                id="lt-suite-select"
                value={selectedSuiteId}
                onChange={(e) => handleSelectSuite(e.target.value)}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-2 text-xs font-mono text-[var(--ink)] rounded-none"
              >
                {suites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="custom">Custom Replay Queue</option>
              </select>
              {selectedSuiteId !== 'custom' && suites.length > 1 && (
                <button
                  type="button"
                  aria-label="Delete selected suite"
                  onClick={() => void onDeleteSuite(selectedSuiteId)}
                  className="p-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-red-500 hover:border-red-500/50"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="lt-suite-name" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Run Name
            </label>
            <input
              id="lt-suite-name"
              type="text"
              value={config.suiteName}
              onChange={(e) => setConfig((prev) => ({ ...prev, suiteName: e.target.value }))}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-2 text-xs font-mono text-[var(--ink)]"
            />
          </div>

          <div className="lg:col-span-5">
            <span className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Quick Ramp Profiles
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {LOAD_PROFILE_PRESETS.map((preset) => {
                const isSelected =
                  config.concurrency === preset.concurrency &&
                  rampUpSec === preset.rampUpSec &&
                  config.totalRequests === preset.totalRequests;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`lt-preset-${preset.id}`}
                    onClick={() => applyLoadProfilePreset(preset)}
                    className={`px-2 py-2 border font-mono text-[10px] whitespace-nowrap transition-colors ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                        : 'border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Concurrency Slider, Ramp-Up Timer Slider, and Request Limits */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 pt-3 border-t border-[var(--border)]">
          {/* Configurable Concurrency */}
          <div className="xl:col-span-4 border border-[var(--border)] bg-[var(--surface-deep)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="lt-concurrency"
                className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-[var(--ink)]"
              >
                <Gauge className="w-3.5 h-3.5 text-[#0ea5e9]" aria-hidden="true" />
                <span>Concurrency (Workers)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="lt-concurrency"
                  data-testid="lt-concurrency"
                  type="number"
                  min={1}
                  max={50}
                  value={config.concurrency}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      concurrency: Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                    }))
                  }
                  className="w-16 border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-right text-xs font-mono font-bold tabular-nums text-[var(--ink)]"
                />
                <span className="font-mono text-[10px] text-[var(--ink-muted)]">/ 50</span>
              </div>
            </div>
            <input
              type="range"
              aria-label="Concurrency virtual workers slider"
              data-testid="lt-concurrency-slider"
              min={1}
              max={50}
              step={1}
              value={config.concurrency}
              onChange={(e) => setConfig((prev) => ({ ...prev, concurrency: Number(e.target.value) || 1 }))}
              className="w-full accent-[#0ea5e9] cursor-pointer"
            />
            <div className="flex items-center justify-between font-mono text-[10px] text-[var(--ink-faint)] tabular-nums">
              <span>1 worker</span>
              <span>25 workers</span>
              <span>50 max</span>
            </div>
          </div>

          {/* Configurable Ramp-Up Timer */}
          <div className="xl:col-span-4 border border-[var(--border)] bg-[var(--surface-deep)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="lt-ramp-up"
                className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-[var(--ink)]"
              >
                <Timer className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                <span>Ramp-Up Timer (Seconds)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="lt-ramp-up"
                  data-testid="lt-ramp-up"
                  type="number"
                  min={0}
                  max={120}
                  value={rampUpSec}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      rampUpSec: Math.max(0, Math.min(120, Math.round(Number(e.target.value) || 0))),
                    }))
                  }
                  className="w-16 border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-right text-xs font-mono font-bold tabular-nums text-[var(--ink)]"
                />
                <span className="font-mono text-[10px] text-[var(--ink-muted)]">sec</span>
              </div>
            </div>
            <input
              type="range"
              aria-label="Ramp-up timer seconds slider"
              data-testid="lt-ramp-up-slider"
              min={0}
              max={60}
              step={1}
              value={Math.min(60, rampUpSec)}
              onChange={(e) => setConfig((prev) => ({ ...prev, rampUpSec: Number(e.target.value) || 0 }))}
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex items-center justify-between font-mono text-[10px] text-[var(--ink-faint)] tabular-nums">
              <span>0s burst</span>
              <span>
                {rampUpSec > 0 && config.concurrency > 1
                  ? `+1 worker / ${(rampUpSec / Math.max(1, config.concurrency - 1)).toFixed(2)}s`
                  : 'All launch at t=0s'}
              </span>
              <span>60s+</span>
            </div>
          </div>

          {/* Total Requests, Timeout & Per-Request Delay */}
          <div className="md:col-span-2 xl:col-span-4 grid grid-cols-3 gap-2 border border-[var(--border)] bg-[var(--surface-deep)] p-3 content-between">
            <div>
              <label htmlFor="lt-total" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Requests
              </label>
              <input
                id="lt-total"
                data-testid="lt-total"
                type="number"
                min={1}
                max={1000}
                value={config.totalRequests}
                onChange={(e) => setConfig((prev) => ({ ...prev, totalRequests: Number(e.target.value) || 1 }))}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs font-mono tabular-nums text-[var(--ink)]"
              />
              <span className="block mt-1 font-mono text-[9px] text-[var(--ink-faint)]">1–1000 max</span>
            </div>

            <div>
              <label htmlFor="lt-delay" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Pace Delay
              </label>
              <input
                id="lt-delay"
                data-testid="lt-delay"
                type="number"
                min={0}
                max={5000}
                step={25}
                value={config.delayBetweenRequestsMs}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, delayBetweenRequestsMs: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs font-mono tabular-nums text-[var(--ink)]"
              />
              <span className="block mt-1 font-mono text-[9px] text-[var(--ink-faint)]">ms / worker</span>
            </div>

            <div>
              <label htmlFor="lt-timeout" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Timeout
              </label>
              <input
                id="lt-timeout"
                type="number"
                min={500}
                max={30000}
                step={250}
                value={config.timeoutMs}
                onChange={(e) => setConfig((prev) => ({ ...prev, timeoutMs: Number(e.target.value) || 5000 }))}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-xs font-mono tabular-nums text-[var(--ink)]"
              />
              <span className="block mt-1 font-mono text-[9px] text-[var(--ink-faint)]">ms / req</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-muted)]">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={config.respectProfileHeaders}
              onChange={(e) => setConfig((prev) => ({ ...prev, respectProfileHeaders: e.target.checked }))}
              className="accent-[var(--accent)]"
            />
            <span>Inject active profile headers &amp; User-Agent ({activeProfile.name})</span>
          </label>
          <span className="font-mono tabular-nums text-[11px]">
            {config.targets.length} target{config.targets.length === 1 ? '' : 's'} · {enabledTargetCount} enabled
          </span>
        </div>

        {errorMsg && (
          <div role="alert" className="px-3 py-2 border border-red-500/50 bg-red-500/10 font-mono text-xs text-red-500">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Live Execution Telemetry, Ramp-Up Progress & Real-Time Throughput Charts */}
      {!displayRun ? (
        <div className="space-y-4">
          <LoadTestLiveCharts
            run={null}
            plannedConcurrency={config.concurrency}
            plannedRampUpSec={rampUpSec}
          />
          <section className="panel-chrome p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h2 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
                Ready to Benchmark
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Start the load test to stream live RPS throughput, active worker scaling, and p95 latency telemetry.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunOrStop()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Run First Load Test</span>
            </button>
          </section>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* KPI Summary & Live Ramp-Up Timer Strip */}
          <section className="panel-chrome p-4 space-y-3" data-testid="lt-ramp-status">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--ink-muted)] font-mono">
                <span className="font-bold text-sm text-[var(--ink)] font-display">{displayRun.suiteName}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1.5 font-bold uppercase ${
                    displayRun.phase === 'ramping'
                      ? 'text-amber-500'
                      : displayRun.status === 'running'
                        ? 'text-[var(--accent)]'
                        : displayRun.status === 'aborted'
                          ? 'text-amber-500'
                          : 'text-emerald-500'
                  }`}
                >
                  {displayRun.status === 'running' && (
                    <Activity className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
                  )}
                  <span>{runPhaseLabel}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-[var(--ink)]">
                  {displayRun.status === 'running'
                    ? `${displayRun.activeWorkers ?? 0} / ${displayRun.concurrency} active workers`
                    : `${displayRun.concurrency} workers`}
                </span>
                {runRampSec > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-amber-500">
                      Ramp-Up {displayRun.status === 'running' ? `${runRampElapsedSec}s / ${runRampSec}s (${runRampProgressPct}%)` : `${runRampSec}s`}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{(displayRun.elapsedMs / 1000).toFixed(2)}s elapsed</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)] mr-1">
                  {displayRun.completedRequests} / {displayRun.plannedRequests} requests ({progressPct}%)
                </span>
                <button
                  type="button"
                  data-testid="lt-export-csv"
                  onClick={() => handleExportReportCsv(displayRun)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)] whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  data-testid="lt-export-pdf"
                  onClick={() => handleExportReportPdf(displayRun)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)] whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <span>Export PDF</span>
                </button>
              </div>
            </div>

            {displayRun.status === 'running' && (
              <div className="space-y-2">
                {runRampSec > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between font-mono text-[10px] uppercase text-[var(--ink-muted)] tabular-nums">
                      <span>Ramp-Up Timer Progress</span>
                      <span>
                        {runRampElapsedSec}s / {runRampSec}.0s ({runRampProgressPct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[var(--surface-deep)] overflow-hidden">
                      <div
                        className="h-full bg-amber-500 transition-all duration-150"
                        style={{ width: `${runRampProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase text-[var(--ink-muted)] tabular-nums">
                    <span>Request Queue Progress</span>
                    <span>
                      {displayRun.completedRequests} / {displayRun.plannedRequests} ({progressPct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[var(--surface-deep)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-150"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-[var(--border)]">
              <div>
                <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Throughput</div>
                <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[var(--ink)]">
                  {displayRun.requestsPerSec.toFixed(1)} <span className="text-xs font-normal text-[var(--ink-muted)]">req/s</span>
                </div>
                <div className="mt-0.5 text-xs text-[var(--ink-muted)] font-mono tabular-nums">
                  peak {(displayRun.peakRps ?? displayRun.requestsPerSec).toFixed(1)} req/s · {displayRun.completedRequests}/{displayRun.plannedRequests}
                </div>
              </div>

              <div>
                <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">p95 Response Time</div>
                <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[var(--ink)]">
                  {displayRun.p95Ms} <span className="text-xs font-normal text-[var(--ink-muted)]">ms</span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                  min {displayRun.minMs} · p50 {displayRun.p50Ms} · p99 {displayRun.p99Ms} · max {displayRun.maxMs}
                </div>
              </div>

              <div>
                <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">2xx Responses</div>
                <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-500">
                  {displayRun.success2xx}
                </div>
                <div className="mt-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                  {displayRun.completedRequests
                    ? `${Math.round((displayRun.success2xx / displayRun.completedRequests) * 100)}% success rate`
                    : '0% success rate'}
                </div>
              </div>

              <div>
                <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Rate Limits &amp; Errors</div>
                <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-500">
                  {displayRun.rateLimited429}{' '}
                  <span className="text-xs font-medium text-[var(--ink-muted)]">429 limited</span>
                </div>
                <div className="mt-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                  {displayRun.serverError5xx} 5xx · {displayRun.networkErrors} network errors
                </div>
              </div>
            </div>
          </section>

          {/* Live Throughput & Latency Charts */}
          <LoadTestLiveCharts
            run={displayRun}
            plannedConcurrency={config.concurrency}
            plannedRampUpSec={rampUpSec}
          />
        </div>
      )}

      {/* Replay Queue Targets */}
      <section className="panel-chrome p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">Replay Targets</h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Workers cycle round-robin across enabled targets. Public URLs and local sandbox routes are permitted.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddTarget}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Target</span>
          </button>
        </div>

        {config.targets.length === 0 ? (
          <div className="py-8 text-center border border-dashed border-[var(--border-strong)] space-y-2">
            <p className="font-mono text-xs text-[var(--ink-muted)]">
              No HTTP targets in the replay queue yet. Import captured proxy requests or add a target endpoint.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleImportRecordedTraffic}
                className="px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase"
              >
                Import Recorded HTTP
              </button>
              <button
                type="button"
                onClick={handleAddTarget}
                className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)]"
              >
                Add Target
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] border border-[var(--border-strong)] overflow-hidden">
            {config.targets.map((target) => {
              const expanded = expandedTargetId === target.id;
              return (
                <div key={target.id} className="bg-[var(--surface-deep)]">
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={target.enabled}
                      aria-label={`Enable ${target.name}`}
                      onChange={(e) => updateTarget(target.id, { enabled: e.target.checked })}
                      className="accent-[var(--accent)] shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => setExpandedTargetId(expanded ? null : target.id)}
                      aria-label={`Toggle details for ${target.name}`}
                      className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] shrink-0"
                    >
                      {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                    <select
                      value={target.method}
                      onChange={(e) => updateTarget(target.id, { method: e.target.value })}
                      className="border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs font-mono font-bold text-[var(--ink)] rounded-none shrink-0"
                    >
                      {HTTP_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={target.url}
                      onChange={(e) => updateTarget(target.id, { url: e.target.value })}
                      placeholder="https://example.com/api/resource"
                      className="flex-1 min-w-[200px] border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-xs font-mono text-[var(--ink)]"
                    />
                    <button
                      type="button"
                      onClick={() => removeTarget(target.id)}
                      aria-label={`Remove ${target.url}`}
                      className="p-1.5 text-[var(--ink-muted)] hover:text-red-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {expanded && (
                    <div className="px-4 pb-3 pt-2 grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-[var(--border)] bg-[var(--sidebar-bg)]">
                      <div>
                        <label className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                          Headers (JSON object)
                        </label>
                        <textarea
                          rows={3}
                          defaultValue={JSON.stringify(target.headers || {}, null, 2)}
                          onBlur={(e) => {
                            try {
                              const parsed = JSON.parse(e.target.value) as Record<string, string>;
                              if (parsed && typeof parsed === 'object') {
                                updateTarget(target.id, { headers: parsed });
                              }
                            } catch {
                              // Keep existing headers if invalid JSON
                            }
                          }}
                          className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 text-xs font-mono text-[var(--ink)]"
                        />
                      </div>
                      <div>
                        <label className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                          Request Body (POST/PUT/PATCH)
                        </label>
                        <textarea
                          rows={3}
                          value={target.body || ''}
                          onChange={(e) => updateTarget(target.id, { body: e.target.value })}
                          placeholder='{"action":"ping"}'
                          className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 text-xs font-mono text-[var(--ink)]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Detailed Run Breakdown Tables & History */}
      {displayRun && (
        <div className="space-y-4">
          {/* Status Breakdown + Latency Histogram */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="panel-chrome p-5 space-y-3">
              <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">HTTP Status Breakdown</h3>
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
                <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">Response Latency Distribution</h3>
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
              <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">Per-Endpoint Performance</h3>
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
                <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">Recent Request Samples</h3>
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
                    const selected = displayRun?.id === run.id;
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => setSelectedHistoryId(run.id)}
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
      )}
    </div>
  );
};
