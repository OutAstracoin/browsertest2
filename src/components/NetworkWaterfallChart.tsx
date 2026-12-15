import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { buildNetworkWaterfallData, type WaterfallBarPoint, type WaterfallLatencyTier } from '../shared/waterfall';
import type { NetworkLogEntry } from '../shared/types';

interface NetworkWaterfallChartProps {
  entries: NetworkLogEntry[];
  selectedLogId: string | null;
  onSelectEntry: (entry: NetworkLogEntry) => void;
}

const TIER_COLORS: Record<WaterfallLatencyTier, string> = {
  fast: '#10b981',
  moderate: '#f59e0b',
  slow: '#ff4d00',
  error: '#ef4444',
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: WaterfallBarPoint }>;
}

const WaterfallTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const bar = payload[0]?.payload;
  if (!bar) return null;
  return (
    <div className="p-2.5 border border-[var(--border-strong)] bg-[var(--surface)] shadow-md font-mono text-[11px] text-[var(--ink)] max-w-xs space-y-1">
      <div className="font-bold text-[var(--accent)] truncate">
        {bar.method} {bar.path}
      </div>
      <div className="text-[10px] text-[var(--ink-muted)] truncate">{bar.host}</div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-1 border-t border-[var(--border)] tabular-nums text-[10px]">
        <span className="text-[var(--ink-faint)]">Status:</span>
        <span className="font-bold">{bar.blocked ? 'Blocked' : bar.status}</span>
        <span className="text-[var(--ink-faint)]">Start Offset:</span>
        <span>+{bar.offsetMs}ms</span>
        <span className="text-[var(--ink-faint)]">Duration:</span>
        <span className="font-bold">{bar.durationMs}ms</span>
        <span className="text-[var(--ink-faint)]">Size:</span>
        <span>{bar.sizeBytes} B</span>
      </div>
    </div>
  );
};

export const NetworkWaterfallChart: React.FC<NetworkWaterfallChartProps> = ({
  entries,
  selectedLogId,
  onSelectEntry,
}) => {
  const [chartMode, setChartMode] = useState<'timeline' | 'latency'>('timeline');
  const dataset = useMemo(() => buildNetworkWaterfallData(entries, 32), [entries]);

  const displayedBars = useMemo(() => {
    if (chartMode === 'timeline') return dataset.bars;
    return [...dataset.bars]
      .sort((a, b) => b.durationMs - a.durationMs)
      .map((b) => ({ ...b, offsetMs: 0 }));
  }, [dataset.bars, chartMode]);

  const entryById = useMemo(() => {
    const map = new Map<string, NetworkLogEntry>();
    for (const e of entries) map.set(e.id, e);
    return map;
  }, [entries]);

  if (dataset.bars.length === 0) {
    return (
      <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)]">
        No HTTP request timings captured yet. Navigate or click an endpoint inside Chromium to visualize the response time waterfall.
      </div>
    );
  }

  const chartHeight = Math.max(200, Math.min(340, displayedBars.length * 26 + 48));
  const { summary } = dataset;

  return (
    <div data-testid="network-waterfall-panel" className="p-3 bg-[var(--surface-deep)] space-y-3">
      {/* Latency Bottleneck Strip & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-2.5">
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
          <div className="inline-flex border border-[var(--border-strong)]" role="group" aria-label="Waterfall scale mode">
            <button
              type="button"
              data-testid="waterfall-mode-timeline"
              aria-pressed={chartMode === 'timeline'}
              onClick={() => setChartMode('timeline')}
              className={`px-2 py-0.5 text-[10px] uppercase ${
                chartMode === 'timeline'
                  ? 'bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Timeline
            </button>
            <button
              type="button"
              data-testid="waterfall-mode-latency"
              aria-pressed={chartMode === 'latency'}
              onClick={() => setChartMode('latency')}
              className={`px-2 py-0.5 text-[10px] uppercase border-l border-[var(--border-strong)] ${
                chartMode === 'latency'
                  ? 'bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Slowest First
            </button>
          </div>
          <span className="text-[var(--ink-muted)]">
            Span: <strong className="text-[var(--ink)]">{summary.totalSpanMs}ms</strong>
          </span>
          <span className="text-[var(--ink-muted)]">
            Avg: <strong className="text-[var(--ink)]">{summary.avgMs}ms</strong>
          </span>
          <span className="text-[var(--ink-muted)]">
            P95: <strong className="text-[var(--ink)]">{summary.p95Ms}ms</strong>
          </span>
          <span className="text-[var(--ink-muted)]">
            Bottlenecks (&ge;300ms):{' '}
            <strong className={summary.slowCount > 0 ? 'text-[var(--accent)]' : 'text-[var(--ink)]'}>
              {summary.slowCount}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-[var(--ink-muted)]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 inline-block bg-[#10b981]" aria-hidden="true" />
            <span>&lt;100ms</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 inline-block bg-[#f59e0b]" aria-hidden="true" />
            <span>100–299ms</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 inline-block bg-[#ff4d00]" aria-hidden="true" />
            <span>&ge;300ms Slow</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 inline-block bg-[#ef4444]" aria-hidden="true" />
            <span>4xx/5xx</span>
          </span>
        </div>
      </div>

      {/* Top Slowest Endpoints Strip */}
      {summary.topBottlenecks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
          <span className="uppercase tracking-[0.08em] text-[var(--ink-faint)] font-bold">
            Slowest Endpoints:
          </span>
          {summary.topBottlenecks.map((b) => {
            const matched = entryById.get(b.id);
            const active = selectedLogId === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => matched && onSelectEntry(matched)}
                className={`px-2 py-1 border tabular-nums transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                    : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]'
                }`}
                title={b.url}
              >
                <span className="text-[var(--accent)] font-bold mr-1">{b.durationMs}ms</span>
                <span>{b.shortLabel}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Recharts Horizontal Waterfall Chart */}
      <div style={{ width: '100%', height: chartHeight }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            layout="vertical"
            data={displayedBars}
            margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
            barSize={12}
          >
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false} />
            <XAxis
              type="number"
              unit="ms"
              tick={{ fill: 'var(--ink-muted)', fontSize: 10, fontFamily: 'Space Mono, monospace' }}
              stroke="var(--border-strong)"
            />
            <YAxis
              type="category"
              dataKey="shortLabel"
              width={215}
              tick={{ fill: 'var(--ink)', fontSize: 10, fontFamily: 'Space Mono, monospace' }}
              stroke="var(--border-strong)"
              interval={0}
            />
            <Tooltip
              cursor={{ fill: 'rgba(255, 77, 0, 0.08)' }}
              content={<WaterfallTooltip />}
            />
            {chartMode === 'timeline' && (
              <Bar dataKey="offsetMs" stackId="wf" fill="transparent" isAnimationActive={false} />
            )}
            <Bar
              dataKey="durationMs"
              stackId={chartMode === 'timeline' ? 'wf' : undefined}
              minPointSize={6}
              isAnimationActive={false}
              className="cursor-pointer"
              onClick={(barData) => {
                const payload = barData as unknown as { id?: string };
                if (payload?.id) {
                  const found = entryById.get(payload.id);
                  if (found) onSelectEntry(found);
                }
              }}
            >
              {displayedBars.map((bar) => (
                <Cell
                  key={bar.id}
                  fill={TIER_COLORS[bar.tier]}
                  stroke={selectedLogId === bar.id ? '#ffffff' : 'none'}
                  strokeWidth={selectedLogId === bar.id ? 1.5 : 0}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
