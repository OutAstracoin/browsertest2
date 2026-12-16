import React, { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildLoadTestTimeseries, buildPlannedRampCurve } from '../shared/loadTest';
import type { LoadTestRunSummary, LoadTestTimeseriesPoint } from '../shared/types';

interface LoadTestLiveChartsProps {
  run: LoadTestRunSummary | null;
  plannedConcurrency: number;
  plannedRampUpSec: number;
}

interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string;
}

const ChartTooltipCard: React.FC<{
  active?: boolean;
  label?: string | number;
  payload?: TooltipPayloadItem[];
  unitMap?: Record<string, string>;
}> = ({ active, label, payload, unitMap }) => {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 shadow-lg text-xs font-mono">
      <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)] mb-1.5 border-b border-[var(--border)] pb-1">
        t = {label}
      </div>
      <div className="space-y-1">
        {payload.map((entry) => {
          const key = String(entry.dataKey || entry.name || '');
          const unit = unitMap?.[key] || '';
          return (
            <div key={key} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
                <span
                  className="inline-block w-2 h-2 shrink-0"
                  style={{ backgroundColor: entry.color || 'var(--accent)' }}
                />
                <span>{entry.name}</span>
              </span>
              <span className="font-bold tabular-nums text-[var(--ink)]">
                {entry.value}
                {unit}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const LoadTestLiveCharts: React.FC<LoadTestLiveChartsProps> = ({
  run,
  plannedConcurrency,
  plannedRampUpSec,
}) => {
  const plannedCurve = useMemo(
    () => buildPlannedRampCurve(plannedConcurrency, plannedRampUpSec),
    [plannedConcurrency, plannedRampUpSec],
  );

  const series: LoadTestTimeseriesPoint[] = useMemo(() => {
    if (!run) return [];
    let raw = run.timeseries || [];
    // Synthesize timeseries for legacy runs stored in vault before timeseries support was added
    if (raw.length === 0 && (run.recentSamples?.length || 0) > 0) {
      raw = buildLoadTestTimeseries({
        samples: run.recentSamples,
        startedAtMs: Date.parse(run.startedAt) || 0,
        elapsedMs: Math.max(250, run.elapsedMs || 250),
        workerCount: Math.max(1, run.concurrency || 1),
        rampUpSec: run.rampUpSec ?? 0,
      });
    }
    if (raw.length === 0) return [];
    // Ensure a smooth baseline point at 0s if only 1 bucket exists early in a run
    if (raw.length === 1) {
      const first = raw[0];
      return [
        {
          offsetSec: 0,
          label: '0s',
          rps: 0,
          successRps: 0,
          rateLimitedRps: 0,
          errorRps: 0,
          avgMs: 0,
          p95Ms: 0,
          activeWorkers: Math.min(1, first.activeWorkers || 1),
          sampleCount: 0,
        },
        first,
      ];
    }
    return raw;
  }, [run]);

  const latestPoint = series[series.length - 1];
  const peakRps = useMemo(() => {
    if (!run) return 0;
    if (typeof run.peakRps === 'number') return run.peakRps;
    return series.reduce((acc, p) => Math.max(acc, p.rps), run.requestsPerSec || 0);
  }, [run, series]);

  const rampMarkerLabel = useMemo(() => {
    const rampSec = run?.rampUpSec ?? 0;
    if (rampSec <= 0 || series.length === 0) return null;
    // Pick the closest point label at or just after rampSec for clean ReferenceLine placement
    const match = series.find((pt) => pt.offsetSec >= rampSec);
    return match ? match.label : null;
  }, [run?.rampUpSec, series]);

  // Pre-run preview mode: show planned concurrency ramp-up curve before the first test runs
  if (!run) {
    const rampEndLabel = plannedRampUpSec > 0 ? `${plannedRampUpSec}s` : null;
    return (
      <section className="panel-chrome p-4 space-y-2.5" data-testid="lt-planned-ramp-chart">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
              Planned Concurrency &amp; Ramp-Up Schedule
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              {plannedRampUpSec > 0
                ? `Linearly scales from 1 to ${plannedConcurrency} virtual workers over ${plannedRampUpSec}s before steady-state replay.`
                : `Instant burst: launches all ${plannedConcurrency} virtual workers simultaneously at t = 0s.`}
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 bg-[#0ea5e9]" />
              <span>Target: {plannedConcurrency} workers</span>
            </span>
            <span>Ramp-Up: {plannedRampUpSec}s</span>
          </div>
        </div>

        <div className="h-[196px] w-full min-w-0">
          <ResponsiveContainer width="100%" height={196} minWidth={0}>
            <ComposedChart data={plannedCurve} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="ltPlannedWorkersGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--ink-muted)', fontSize: 11, fontFamily: 'monospace' }}
                axisLine={{ stroke: 'var(--border-strong)' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                domain={[0, Math.max(2, plannedConcurrency)]}
                tick={{ fill: 'var(--ink-muted)', fontSize: 11, fontFamily: 'monospace' }}
                axisLine={false}
                tickLine={false}
                width={36}
              />
              <Tooltip content={<ChartTooltipCard unitMap={{ plannedWorkers: ' workers' }} />} />
              {rampEndLabel && (
                <ReferenceLine
                  x={rampEndLabel}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                  label={{
                    value: `Full Load (${rampEndLabel})`,
                    position: 'insideTopRight',
                    fill: '#f59e0b',
                    fontSize: 10,
                    fontFamily: 'monospace',
                  }}
                />
              )}
              <Area
                type="stepAfter"
                dataKey="plannedWorkers"
                name="Active Workers"
                stroke="#0ea5e9"
                strokeWidth={2}
                fill="url(#ltPlannedWorkersGrad)"
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>
    );
  }

  const maxWorkersDomain = Math.max(2, run.concurrency || 1);
  const emptyLabel =
    run.status === 'running'
      ? 'Collecting live throughput samples...'
      : 'No time-series data recorded for this run.';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4" data-testid="lt-live-charts">
      {/* Live Throughput (RPS) & Active Workers Chart */}
      <section className="panel-chrome p-4 space-y-2.5" data-testid="lt-throughput-chart">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
                Live Throughput &amp; Worker Ramp-Up
              </h3>
              {run.status === 'running' && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase font-bold text-[var(--accent)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-pulse" />
                  Live
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 text-[10px] font-mono text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#2563eb]" />
                <span>RPS</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#10b981]" />
                <span>2xx</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#f59e0b]" />
                <span>429</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2.5 h-0.5 bg-[#0ea5e9]" />
                <span>Workers</span>
              </span>
            </div>
          </div>

          <p className="text-[11px] font-mono tabular-nums text-[var(--ink-muted)]">
            Current {latestPoint ? latestPoint.rps.toFixed(1) : run.requestsPerSec.toFixed(1)} req/s · Peak{' '}
            {peakRps.toFixed(1)} req/s · Avg {run.requestsPerSec.toFixed(1)} req/s
          </p>
        </div>

        <div className="h-[208px] w-full min-w-0">
          {series.length === 0 ? (
            <div className="h-full flex items-center justify-center border border-dashed border-[var(--border)] font-mono text-xs text-[var(--ink-muted)]">
              {emptyLabel}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={208} minWidth={0}>
              <ComposedChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="ltTotalRpsGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--ink-muted)', fontSize: 10, fontFamily: 'monospace' }}
                  axisLine={{ stroke: 'var(--border-strong)' }}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  yAxisId="rps"
                  tick={{ fill: 'var(--ink-muted)', fontSize: 10, fontFamily: 'monospace' }}
                  axisLine={false}
                  tickLine={false}
                  width={38}
                />
                <YAxis
                  yAxisId="workers"
                  orientation="right"
                  allowDecimals={false}
                  domain={[0, maxWorkersDomain]}
                  tick={{ fill: '#0ea5e9', fontSize: 10, fontFamily: 'monospace' }}
                  axisLine={false}
                  tickLine={false}
                  width={30}
                />
                <Tooltip
                  content={
                    <ChartTooltipCard
                      unitMap={{
                        rps: ' req/s',
                        successRps: ' req/s',
                        rateLimitedRps: ' req/s',
                        errorRps: ' req/s',
                        activeWorkers: ' workers',
                      }}
                    />
                  }
                />
                {rampMarkerLabel && (
                  <ReferenceLine
                    x={rampMarkerLabel}
                    yAxisId="rps"
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Ramp End',
                      position: 'insideTopRight',
                      fill: '#f59e0b',
                      fontSize: 10,
                      fontFamily: 'monospace',
                    }}
                  />
                )}
                <Area
                  yAxisId="rps"
                  type="monotone"
                  dataKey="rps"
                  name="Total RPS"
                  stroke="#2563eb"
                  strokeWidth={2}
                  fill="url(#ltTotalRpsGrad)"
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="rps"
                  type="monotone"
                  dataKey="successRps"
                  name="2xx OK RPS"
                  stroke="#10b981"
                  strokeWidth={1.75}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="rps"
                  type="monotone"
                  dataKey="rateLimitedRps"
                  name="429 Limited RPS"
                  stroke="#f59e0b"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="workers"
                  type="stepAfter"
                  dataKey="activeWorkers"
                  name="Active Workers"
                  stroke="#0ea5e9"
                  strokeWidth={1.75}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Live Response Latency Trend Chart */}
      <section className="panel-chrome p-4 space-y-2.5" data-testid="lt-latency-chart">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">
              Live Response Latency Trend
            </h3>

            <div className="flex items-center gap-2.5 text-[10px] font-mono text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#f59e0b]" />
                <span>p95 ms</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#10b981]" />
                <span>Avg ms</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#ef4444]" />
                <span>Error RPS</span>
              </span>
            </div>
          </div>

          <p className="text-[11px] font-mono tabular-nums text-[var(--ink-muted)]">
            Avg {run.avgMs} ms · p50 {run.p50Ms} ms · p95 {run.p95Ms} ms · Max {run.maxMs} ms
          </p>
        </div>

        <div className="h-[208px] w-full min-w-0">
          {series.length === 0 ? (
            <div className="h-full flex items-center justify-center border border-dashed border-[var(--border)] font-mono text-xs text-[var(--ink-muted)]">
              {emptyLabel}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={208} minWidth={0}>
              <ComposedChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="ltP95Grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--ink-muted)', fontSize: 10, fontFamily: 'monospace' }}
                  axisLine={{ stroke: 'var(--border-strong)' }}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  yAxisId="ms"
                  tick={{ fill: 'var(--ink-muted)', fontSize: 10, fontFamily: 'monospace' }}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                />
                <Tooltip
                  content={
                    <ChartTooltipCard
                      unitMap={{
                        p95Ms: ' ms',
                        avgMs: ' ms',
                        errorRps: ' err/s',
                      }}
                    />
                  }
                />
                {rampMarkerLabel && (
                  <ReferenceLine
                    x={rampMarkerLabel}
                    yAxisId="ms"
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                  />
                )}
                <Area
                  yAxisId="ms"
                  type="monotone"
                  dataKey="p95Ms"
                  name="p95 Latency"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fill="url(#ltP95Grad)"
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="ms"
                  type="monotone"
                  dataKey="avgMs"
                  name="Avg Latency"
                  stroke="#10b981"
                  strokeWidth={1.75}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="ms"
                  type="monotone"
                  dataKey="errorRps"
                  name="Error RPS"
                  stroke="#ef4444"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>
    </div>
  );
};
