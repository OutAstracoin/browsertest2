import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Download, FileUp, GitCompare, Radio, Sparkles } from 'lucide-react';
import { buildHarArchive, type HarArchive } from '../shared/har';
import {
  createSampleHarDiffPair,
  diffHarArchives,
  parseHarArchiveJson,
  type HarDiffEntryResult,
  type HarDiffMatchMode,
} from '../shared/harDiff';
import type { BrowserProfile, CookieItem, NetworkLogEntry } from '../shared/types';

interface HarDiffPanelProps {
  networkLogs: NetworkLogEntry[];
  activeProfile: BrowserProfile;
  profiles: BrowserProfile[];
  cookies: CookieItem[];
  currentUrl: string;
  onNotify: (msg: string) => void;
}

type DiffFilterMode = 'all' | 'regressions' | 'modified' | 'added' | 'removed';

export const HarDiffPanel: React.FC<HarDiffPanelProps> = ({
  networkLogs,
  activeProfile,
  profiles,
  cookies,
  currentUrl,
  onNotify,
}) => {
  const [baselineArchive, setBaselineArchive] = useState<HarArchive | null>(null);
  const [candidateArchive, setCandidateArchive] = useState<HarArchive | null>(null);
  const [baselineLabel, setBaselineLabel] = useState<string>('No Baseline HAR Loaded');
  const [candidateLabel, setCandidateLabel] = useState<string>('No Candidate HAR Loaded');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [matchMode, setMatchMode] = useState<HarDiffMatchMode>('path-and-query');
  const [latencyThresholdMs, setLatencyThresholdMs] = useState<number>(50);
  const [latencyThresholdPct, setLatencyThresholdPct] = useState<number>(25);
  const [filterMode, setFilterMode] = useState<DiffFilterMode>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);

  const report = useMemo(() => {
    if (!baselineArchive || !candidateArchive) return null;
    return diffHarArchives(baselineArchive, candidateArchive, {
      matchMode,
      latencyThresholdMs,
      latencyThresholdPct,
      redactSensitiveHeaders: true,
    });
  }, [baselineArchive, candidateArchive, matchMode, latencyThresholdMs, latencyThresholdPct]);

  const filteredEntries = useMemo(() => {
    if (!report) return [];
    const q = searchTerm.trim().toLowerCase();
    return report.entries.filter((entry) => {
      if (filterMode === 'regressions') {
        if (!entry.statusRegression && !entry.latencyRegression) return false;
      } else if (filterMode === 'modified' && entry.changeType !== 'modified') {
        return false;
      } else if (filterMode === 'added' && entry.changeType !== 'added') {
        return false;
      } else if (filterMode === 'removed' && entry.changeType !== 'removed') {
        return false;
      }
      if (!q) return true;
      return (
        entry.displayPath.toLowerCase().includes(q) ||
        entry.method.toLowerCase().includes(q) ||
        String(entry.baselineStatus || '').includes(q) ||
        String(entry.candidateStatus || '').includes(q)
      );
    });
  }, [report, filterMode, searchTerm]);

  const selectedEntry: HarDiffEntryResult | null = useMemo(() => {
    if (filteredEntries.length === 0) return null;
    return filteredEntries.find((e) => e.id === selectedEntryId) || filteredEntries[0];
  }, [filteredEntries, selectedEntryId]);

  const handleFileUpload = async (slot: 'baseline' | 'candidate', file: File | null) => {
    if (!file) return;
    setLoadError(null);
    try {
      const text = await file.text();
      const parsed = parseHarArchiveJson(text);
      if (!parsed.valid || !parsed.archive) {
        setLoadError(parsed.error || 'Invalid HAR file.');
        return;
      }
      if (slot === 'baseline') {
        setBaselineArchive(parsed.archive);
        setBaselineLabel(`${file.name} (${parsed.archive.log.entries.length} reqs)`);
      } else {
        setCandidateArchive(parsed.archive);
        setCandidateLabel(`${file.name} (${parsed.archive.log.entries.length} reqs)`);
      }
      onNotify(`Loaded ${slot === 'baseline' ? 'Baseline A' : 'Candidate B'} HAR (${file.name}).`);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to read HAR file.');
    }
  };

  const handleLoadCurrentTraffic = (slot: 'baseline' | 'candidate') => {
    setLoadError(null);
    const har = buildHarArchive({
      networkLogs,
      activeProfile,
      profiles,
      liveCookies: cookies,
      currentUrl,
      includeSavedSessions: false,
    });
    const label = `Live Workbench Capture (${har.log.entries.length} reqs · ${new Date().toLocaleTimeString()})`;
    if (slot === 'baseline') {
      setBaselineArchive(har);
      setBaselineLabel(label);
    } else {
      setCandidateArchive(har);
      setCandidateLabel(label);
    }
    onNotify(`Captured ${har.log.entries.length} live requests into ${slot === 'baseline' ? 'Baseline A' : 'Candidate B'}.`);
  };

  const handleLoadSamplePair = () => {
    setLoadError(null);
    const sample = createSampleHarDiffPair();
    setBaselineArchive(sample.baseline);
    setCandidateArchive(sample.candidate);
    setBaselineLabel('Sample: Baseline v2.4.0 Staging (4 reqs)');
    setCandidateLabel('Sample: Candidate v2.5.0-rc1 Build (4 reqs)');
    setSelectedEntryId(null);
    onNotify('Loaded sample v2.4.0 vs v2.5.0-rc1 HAR regression comparison.');
  };

  const handleSwapSides = () => {
    const prevA = baselineArchive;
    const prevB = candidateArchive;
    const prevLabelA = baselineLabel;
    const prevLabelB = candidateLabel;
    setBaselineArchive(prevB);
    setCandidateArchive(prevA);
    setBaselineLabel(prevLabelB);
    setCandidateLabel(prevLabelA);
    onNotify('Swapped Baseline A and Candidate B archives.');
  };

  const handleExportReport = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prismqa-har-diff-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Exported HAR comparison report JSON.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[var(--border-strong)] pb-4">
        <div>
          <h1 className="font-brand text-xl font-extrabold uppercase tracking-tight text-[var(--ink)]">
            HAR Archive Comparison &amp; Regression Diff
          </h1>
          <p className="text-xs font-mono text-[var(--ink-muted)] mt-1">
            Diff two HAR 1.2 captures to pinpoint HTTP status failures, header drift, JSON payload mutations, and latency regressions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleLoadSamplePair}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs uppercase text-[var(--ink)] whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>Load Sample Pair</span>
          </button>
          <button
            type="button"
            onClick={handleSwapSides}
            disabled={!baselineArchive && !candidateArchive}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] disabled:opacity-40 font-mono text-xs uppercase text-[var(--ink)] whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Swap A ↔ B</span>
          </button>
          <button
            type="button"
            onClick={handleExportReport}
            disabled={!report}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-ink)] font-mono text-xs font-bold uppercase whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export Diff JSON</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="px-4 py-2.5 border border-red-500/50 bg-red-500/10 font-mono text-xs text-red-400">
          {loadError}
        </div>
      )}

      {/* Dual Archive Input Slots */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-bold uppercase text-[var(--ink)]">Baseline Archive (A)</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)] truncate">{baselineLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)] cursor-pointer">
              <FileUp className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Upload .har File</span>
              <input
                type="file"
                accept=".har,.json,application/json"
                className="sr-only"
                onChange={(e) => void handleFileUpload('baseline', e.target.files?.[0] || null)}
              />
            </label>
            <button
              type="button"
              onClick={() => handleLoadCurrentTraffic('baseline')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)]"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>Load Live Capture ({networkLogs.length})</span>
            </button>
          </div>
        </div>

        <div className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-bold uppercase text-[var(--ink)]">Candidate Archive (B)</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)] truncate">{candidateLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)] cursor-pointer">
              <FileUp className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Upload .har File</span>
              <input
                type="file"
                accept=".har,.json,application/json"
                className="sr-only"
                onChange={(e) => void handleFileUpload('candidate', e.target.files?.[0] || null)}
              />
            </label>
            <button
              type="button"
              onClick={() => handleLoadCurrentTraffic('candidate')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)]"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>Load Live Capture ({networkLogs.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Matching & Latency Threshold Controls */}
      <div className="border border-[var(--border-strong)] bg-[var(--surface)] p-3.5 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="har-match-mode" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Endpoint Matching Key
            </label>
            <select
              id="har-match-mode"
              value={matchMode}
              onChange={(e) => setMatchMode(e.target.value as HarDiffMatchMode)}
              className="border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
            >
              <option value="path-and-query">Method + Path &amp; Query (Cross-Host)</option>
              <option value="path-only">Method + Path Only</option>
              <option value="full-url">Method + Full Origin &amp; URL</option>
            </select>
          </div>
          <div>
            <label htmlFor="har-lat-ms" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Latency Threshold (ms)
            </label>
            <input
              id="har-lat-ms"
              type="number"
              min={0}
              step={10}
              value={latencyThresholdMs}
              onChange={(e) => setLatencyThresholdMs(Math.max(0, Number(e.target.value) || 0))}
              className="w-24 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[var(--ink)]"
            />
          </div>
          <div>
            <label htmlFor="har-lat-pct" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Latency Threshold (%)
            </label>
            <input
              id="har-lat-pct"
              type="number"
              min={0}
              step={5}
              value={latencyThresholdPct}
              onChange={(e) => setLatencyThresholdPct(Math.max(0, Number(e.target.value) || 0))}
              className="w-24 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[var(--ink)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'regressions', 'modified', 'added', 'removed'] as DiffFilterMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`px-2.5 py-1.5 border font-mono text-[10px] uppercase font-bold ${
                filterMode === mode
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {mode}
            </button>
          ))}
          <input
            aria-label="Filter compared endpoints"
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search path or status..."
            className="border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] w-48"
          />
        </div>
      </div>

      {!report ? (
        <div className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-10 text-center space-y-4">
          <GitCompare className="w-8 h-8 text-[var(--accent)] mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">
              Load Two HAR Archives to Begin Comparison
            </h2>
            <p className="font-mono text-xs text-[var(--ink-muted)] max-w-xl mx-auto">
              Upload Baseline &amp; Candidate `.har` files, load your current live workbench traffic into either slot, or run the built-in sample regression comparison.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleLoadSamplePair}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-xs font-bold uppercase"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Run Sample HAR Diff</span>
            </button>
            <button
              type="button"
              onClick={() => handleLoadCurrentTraffic('baseline')}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-xs uppercase text-[var(--ink)]"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>Snapshot Live Capture as Baseline A</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)]">
            <div className="p-3.5">
              <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Matched / Delta Calls</div>
              <div className="font-mono text-lg font-bold tabular-nums text-[var(--ink)] mt-1">
                {report.summary.matchedCount}{' '}
                <span className="text-xs font-normal text-[var(--ink-muted)]">
                  (+{report.summary.addedCount} / -{report.summary.removedCount})
                </span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Status Regressions</div>
              <div
                className={`font-mono text-lg font-bold tabular-nums mt-1 ${
                  report.summary.statusRegressionsCount > 0 ? 'text-red-500' : 'text-emerald-500'
                }`}
              >
                {report.summary.statusRegressionsCount}{' '}
                <span className="text-xs font-normal text-[var(--ink-muted)]">
                  ({report.summary.statusChangesCount} changed)
                </span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Latency Regressions</div>
              <div
                className={`font-mono text-lg font-bold tabular-nums mt-1 ${
                  report.summary.latencyRegressionsCount > 0 ? 'text-amber-500' : 'text-emerald-500'
                }`}
              >
                {report.summary.latencyRegressionsCount}{' '}
                <span className="text-xs font-normal text-[var(--ink-muted)]">
                  (avg {report.summary.avgLatencyDeltaMs >= 0 ? '+' : ''}
                  {report.summary.avgLatencyDeltaMs}ms)
                </span>
              </div>
            </div>
            <div className="p-3.5">
              <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Header Drift</div>
              <div className="font-mono text-lg font-bold tabular-nums text-[var(--ink)] mt-1">
                {report.summary.headerChangesCount}
              </div>
            </div>
            <div className="p-3.5">
              <div className="font-mono text-[10px] uppercase text-[var(--ink-muted)]">Payload Changes</div>
              <div className="font-mono text-lg font-bold tabular-nums text-[var(--ink)] mt-1">
                {report.summary.payloadChangesCount}
              </div>
            </div>
          </div>

          {/* Comparison Grid + Selected Entry Detail */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 border-2 border-[var(--border-strong)] bg-[var(--surface)] overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[var(--border-strong)] bg-[var(--surface-deep)] flex items-center justify-between">
                <span className="font-mono text-xs font-bold uppercase text-[var(--ink)]">
                  Compared Endpoints ({filteredEntries.length})
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
                  Avg {report.summary.avgLatencyBaselineMs}ms → {report.summary.avgLatencyCandidateMs}ms
                </span>
              </div>
              <div className="max-h-[520px] overflow-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead className="sticky top-0 bg-[var(--surface-elevated)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)]">
                    <tr>
                      <th className="py-2 px-3">State</th>
                      <th className="py-2 px-2">Endpoint</th>
                      <th className="py-2 px-2 text-right">Status</th>
                      <th className="py-2 px-3 text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {filteredEntries.map((entry) => {
                      const active = selectedEntry?.id === entry.id;
                      const badgeClass =
                        entry.statusRegression
                          ? 'text-red-500 border-red-500/40 bg-red-500/10'
                          : entry.latencyRegression
                            ? 'text-amber-500 border-amber-500/40 bg-amber-500/10'
                            : entry.changeType === 'added'
                              ? 'text-sky-400 border-sky-500/40 bg-sky-500/10'
                              : entry.changeType === 'removed'
                                ? 'text-orange-400 border-orange-500/40 bg-orange-500/10'
                                : entry.changeType === 'modified'
                                  ? 'text-amber-400 border-amber-500/30 bg-amber-500/5'
                                  : 'text-emerald-500 border-emerald-500/30 bg-emerald-500/5';

                      return (
                        <tr
                          key={entry.id}
                          onClick={() => setSelectedEntryId(entry.id)}
                          className={`cursor-pointer ${
                            active ? 'bg-[var(--surface-elevated)]' : 'hover:bg-[var(--surface-elevated)]/40'
                          }`}
                        >
                          <td className="py-2.5 px-3 align-top whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 border text-[10px] uppercase font-bold ${badgeClass}`}>
                              {entry.statusRegression
                                ? 'STATUS REG'
                                : entry.latencyRegression
                                  ? 'SLOWDOWN'
                                  : entry.changeType}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 align-top max-w-[230px]">
                            <div className="truncate font-bold text-[var(--ink)]">
                              <span className="text-[var(--accent)] mr-1.5">{entry.method}</span>
                              {entry.displayPath}
                            </div>
                            <div className="text-[10px] text-[var(--ink-muted)] mt-0.5 flex flex-wrap gap-2">
                              {entry.headerDiffs.length > 0 && <span>{entry.headerDiffs.length} hdr diff</span>}
                              {entry.payloadDiff.textChanged && (
                                <span className="tabular-nums">
                                  body {entry.payloadDiff.deltaBytes >= 0 ? '+' : ''}
                                  {entry.payloadDiff.deltaBytes}B
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap align-top">
                            {entry.baselineStatus ?? '—'} →{' '}
                            <span className={entry.statusRegression ? 'text-red-500 font-bold' : ''}>
                              {entry.candidateStatus ?? '—'}
                            </span>
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right tabular-nums whitespace-nowrap align-top ${
                              entry.latencyRegression
                                ? 'text-amber-500 font-bold'
                                : entry.latencyImproved
                                  ? 'text-emerald-500'
                                  : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            {entry.changeType === 'added' || entry.changeType === 'removed'
                              ? `${entry.candidateTimeMs ?? entry.baselineTimeMs ?? 0}ms`
                              : `${entry.latencyDeltaMs >= 0 ? '+' : ''}${entry.latencyDeltaMs}ms`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Selected Entry Detail Diff Inspector */}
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
                          {selectedEntry.latencyPctChange !== null ? ` (${selectedEntry.latencyPctChange > 0 ? '+' : ''}${selectedEntry.latencyPctChange}%)` : ''}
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
          </div>
        </>
      )}
    </div>
  );
};
