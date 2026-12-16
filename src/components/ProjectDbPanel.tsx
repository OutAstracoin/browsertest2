import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  Download,
  RefreshCw,
  Search,
  FolderTree,
  Tag,
  Trash2,
} from 'lucide-react';
import { workbenchApi } from '../services/workbenchApi';
import type {
  ProjectDbAnnotation,
  ProjectDbSearchHit,
  ProjectDbSearchResult,
  ProjectDbStats,
  ProjectSiteMapNode,
  ProxyCaInfo,
  ProxyMitmConfig,
  WorkspaceSnapshot,
} from '../shared/types';
import { formatBytes } from '../utils/format';
import {
  ProjectDbAnnotationsTab,
  ProjectDbHitDetailPane,
  ProjectDbSiteMapTab,
  colorBorderClass,
} from './ProjectDbViews';
import { ProxyMitmCaCard } from './ProxyMitmCaCard';

interface ProjectDbPanelProps {
  proxyPort: number;
  mitmConfig: ProxyMitmConfig;
  onUpdateMitmConfig: (cfg: ProxyMitmConfig) => Promise<{ workspace: WorkspaceSnapshot; caInfo: ProxyCaInfo }>;
  onNotify: (msg: string) => void;
}

export const ProjectDbPanel: React.FC<ProjectDbPanelProps> = ({
  proxyPort,
  mitmConfig,
  onUpdateMitmConfig,
  onNotify,
}) => {
  // Proxy Data Plane & TLS CA state
  const [caInfo, setCaInfo] = useState<ProxyCaInfo | null>(null);

  // Project DB & Indexing state
  const [subTab, setSubTab] = useState<'search' | 'sitemap' | 'annotations'>('search');
  const [stats, setStats] = useState<ProjectDbStats | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [protocolFilter, setProtocolFilter] = useState('ALL');
  const [annotatedOnly, setAnnotatedOnly] = useState(false);
  const [searchResult, setSearchResult] = useState<ProjectDbSearchResult | null>(null);
  const [selectedHit, setSelectedHit] = useState<ProjectDbSearchHit | null>(null);

  const [siteMapHost, setSiteMapHost] = useState('');
  const [siteMapNodes, setSiteMapNodes] = useState<ProjectSiteMapNode[]>([]);
  const [annotations, setAnnotations] = useState<ProjectDbAnnotation[]>([]);

  // Inline annotation form state
  const [annLabel, setAnnLabel] = useState('');
  const [annColor, setAnnColor] = useState<ProjectDbAnnotation['color']>('amber');
  const [annNote, setAnnNote] = useState('');
  const [savingAnn, setSavingAnn] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [caRes, statsRes, searchRes, siteMapRes, annRes] = await Promise.all([
        workbenchApi.fetchProxyCaInfo(),
        workbenchApi.fetchProjectDbStats(),
        workbenchApi.searchProjectDb({
          q: searchQuery,
          method: methodFilter,
          statusGroup: statusFilter,
          protocol: protocolFilter,
          annotatedOnly,
          limit: 60,
        }),
        workbenchApi.fetchProjectSiteMap(siteMapHost),
        workbenchApi.fetchProjectAnnotations(),
      ]);
      setCaInfo(caRes);
      setStats(statsRes);
      setSearchResult(searchRes);
      setSiteMapNodes(siteMapRes.nodes);
      setAnnotations(annRes.annotations);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load Project DB telemetry.');
    }
  }, [searchQuery, methodFilter, statusFilter, protocolFilter, annotatedOnly, siteMapHost, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSelectHit = (hit: ProjectDbSearchHit) => {
    setSelectedHit(hit);
    setAnnLabel(hit.annotation?.label || '');
    setAnnColor(hit.annotation?.color || 'amber');
    setAnnNote(hit.annotation?.note || '');
  };

  const handleSaveAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHit || !annLabel.trim()) return;
    setSavingAnn(true);
    try {
      const res = await workbenchApi.saveProjectAnnotation({
        targetType: 'http',
        targetId: selectedHit.id,
        label: annLabel.trim(),
        color: annColor,
        note: annNote.trim(),
      });
      setStats(res.stats);
      setSelectedHit((prev) => (prev ? { ...prev, annotation: res.annotation } : prev));
      await loadAll();
      onNotify(`Annotated transaction ${selectedHit.method} ${selectedHit.path}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save annotation.');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleDeleteAnnotation = async (id: string) => {
    try {
      const res = await workbenchApi.deleteProjectAnnotation(id);
      setStats(res.stats);
      if (selectedHit?.annotation?.id === id) {
        setSelectedHit({ ...selectedHit, annotation: undefined });
        setAnnLabel('');
        setAnnNote('');
      }
      await loadAll();
      onNotify('Deleted annotation.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete annotation.');
    }
  };

  const handleClearDb = async () => {
    try {
      const res = await workbenchApi.clearProjectDb();
      setStats(res.stats);
      setSelectedHit(null);
      await loadAll();
      onNotify('Cleared Project SQLite captured transactions and FTS5 index.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to clear Project DB.');
    }
  };

  return (
    <div className="space-y-4" data-testid="project-db-panel">
      {/* Section 1: Interception Proxy Data Plane & Local Root CA */}
      <ProxyMitmCaCard
        proxyPort={proxyPort}
        mitmConfig={mitmConfig}
        caInfo={caInfo}
        onUpdateMitmConfig={onUpdateMitmConfig}
        onCaInfoChange={setCaInfo}
        onNotify={onNotify}
      />

      {/* Section 2: Portable Single-File SQLite Project Database & FTS5 Index */}
      <div className="bg-[var(--surface)] border-2 border-[var(--border-strong)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <Database className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
              <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-[var(--ink)]">
                Portable Project Database &amp; FTS5 Index
              </h2>
              <span className="px-2 py-0.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[10px] tabular-nums text-[var(--ink-muted)]">
                {stats?.dbFileName || 'prismqa-project.sqlite'} · {stats ? formatBytes(stats.dbSizeBytes) : '—'}
              </span>
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
              Single-file SQLite WAL database with FTS5 full-text search across URLs, headers, and bodies, plus site map aggregation and transaction annotations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[10px] uppercase text-[var(--ink)]"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <a
              href="/api/project-db/download"
              download={stats?.dbFileName || 'prismqa-project.sqlite'}
              data-testid="download-sqlite-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download .sqlite</span>
            </a>
            <button
              type="button"
              onClick={() => void handleClearDb()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[var(--border-strong)] text-red-500 hover:bg-red-500/10 font-mono text-[10px] uppercase"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Clear DB</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            { label: 'HTTP Transactions', value: stats?.httpTransactionCount ?? 0 },
            { label: 'FTS5 Indexed Docs', value: stats?.ftsIndexedCount ?? 0 },
            { label: 'WebSocket Frames', value: stats?.wsFrameCount ?? 0 },
            { label: 'Site Map Nodes', value: stats?.siteMapNodeCount ?? 0 },
            { label: 'Annotations', value: stats?.annotationCount ?? 0 },
          ].map((metric) => (
            <div
              key={metric.label}
              className="border border-[var(--border)] bg-[var(--surface-deep)] px-3 py-2"
            >
              <div className="font-mono text-[10px] uppercase text-[var(--ink-faint)]">{metric.label}</div>
              <div className="font-mono text-lg font-bold tabular-nums text-[var(--ink)] mt-0.5">
                {metric.value}
              </div>
            </div>
          ))}
        </div>

        {/* Sub-Tab Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex border border-[var(--border-strong)]" role="tablist">
            {(
              [
                ['search', 'Indexed Search (FTS5)', Search],
                ['sitemap', `Site Map (${siteMapNodes.length})`, FolderTree],
                ['annotations', `Annotations (${annotations.length})`, Tag],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={subTab === key}
                data-testid={`projdb-tab-${key}`}
                onClick={() => setSubTab(key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] uppercase border-r last:border-r-0 border-[var(--border-strong)] ${
                  subTab === key
                    ? 'bg-[var(--surface-elevated)] text-[var(--ink)] font-bold'
                    : 'bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {subTab === 'search' && searchResult && (
            <span
              data-testid="projdb-query-time"
              className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400"
            >
              {searchResult.totalMatched} match(es) in {searchResult.queryTimeMs.toFixed(2)} ms
            </span>
          )}
        </div>

        {/* Sub-Tab: FTS5 Indexed Search */}
        {subTab === 'search' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
              <div className="md:col-span-5 relative">
                <Search
                  className="w-3.5 h-3.5 text-[var(--ink-faint)] absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Full-text search headers, URLs, and bodies"
                  data-testid="projdb-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Full-text search URLs, headers, request/response bodies..."
                  className="w-full pl-8 pr-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <select
                aria-label="Filter by HTTP method"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="md:col-span-2 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2 py-1.5 font-mono text-xs text-[var(--ink)]"
              >
                <option value="ALL">All Methods</option>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
              </select>

              <select
                aria-label="Filter by HTTP status group"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="md:col-span-2 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2 py-1.5 font-mono text-xs text-[var(--ink)]"
              >
                <option value="ALL">All Statuses</option>
                <option value="2xx">2xx OK</option>
                <option value="3xx">3xx Redirect</option>
                <option value="4xx">4xx Client Err</option>
                <option value="5xx">5xx Server Err</option>
              </select>

              <select
                aria-label="Filter by protocol"
                value={protocolFilter}
                onChange={(e) => setProtocolFilter(e.target.value)}
                className="md:col-span-2 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2 py-1.5 font-mono text-xs text-[var(--ink)]"
              >
                <option value="ALL">All Protocols</option>
                <option value="http/1.1">HTTP/1.1</option>
                <option value="h2">HTTP/2 (h2)</option>
                <option value="ws">WS</option>
                <option value="wss">WSS</option>
              </select>

              <label className="md:col-span-1 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase text-[var(--ink-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={annotatedOnly}
                  onChange={(e) => setAnnotatedOnly(e.target.checked)}
                />
                <span>Tagged</span>
              </label>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
              {/* Transaction Table */}
              <div className="xl:col-span-7 max-h-[340px] overflow-auto border border-[var(--border)]">
                {!searchResult || searchResult.items.length === 0 ? (
                  <div className="p-6 text-center font-mono text-xs text-[var(--ink-muted)]">
                    No indexed HTTP transactions match your query yet. Browse pages in the Browser tab to stream traffic into SQLite.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse font-mono text-[11px]">
                    <thead className="bg-[var(--sidebar-bg)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)] sticky top-0">
                      <tr>
                        <th className="py-2 px-2.5">Method</th>
                        <th className="py-2 px-2.5">Status</th>
                        <th className="py-2 px-2.5">Proto</th>
                        <th className="py-2 px-2.5">Host &amp; Path</th>
                        <th className="py-2 px-2.5">Tag</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {searchResult.items.map((hit) => {
                        const isSelected = selectedHit?.id === hit.id;
                        return (
                          <tr
                            key={hit.id}
                            data-testid="projdb-hit-row"
                            onClick={() => handleSelectHit(hit)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-[var(--surface-elevated)]' : 'hover:bg-[var(--surface-deep)]'
                            }`}
                          >
                            <td className="py-1.5 px-2.5 font-bold text-[var(--ink)]">{hit.method}</td>
                            <td className="py-1.5 px-2.5 tabular-nums text-[var(--ink-muted)]">{hit.status}</td>
                            <td className="py-1.5 px-2.5 text-[10px] uppercase text-[var(--ink-faint)]">
                              {hit.protocol || 'http/1.1'}
                            </td>
                            <td className="py-1.5 px-2.5 max-w-[260px] truncate text-[var(--ink)]" title={hit.url}>
                              {hit.host}
                              {hit.path}
                            </td>
                            <td className="py-1.5 px-2.5">
                              {hit.annotation ? (
                                <span
                                  className={`px-1.5 py-0.5 border text-[9px] uppercase font-bold ${colorBorderClass(
                                    hit.annotation.color,
                                  )}`}
                                >
                                  {hit.annotation.label}
                                </span>
                              ) : (
                                <span className="text-[var(--ink-faint)]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Detail & Annotation Editor */}
              <ProjectDbHitDetailPane
                selectedHit={selectedHit}
                annLabel={annLabel}
                annColor={annColor}
                annNote={annNote}
                savingAnn={savingAnn}
                onChangeLabel={setAnnLabel}
                onChangeColor={setAnnColor}
                onChangeNote={setAnnNote}
                onSaveAnnotation={handleSaveAnnotation}
              />
            </div>
          </div>
        )}

        {/* Sub-Tab: Site Map */}
        {subTab === 'sitemap' && (
          <ProjectDbSiteMapTab
            siteMapHost={siteMapHost}
            siteMapNodes={siteMapNodes}
            onChangeHost={setSiteMapHost}
          />
        )}

        {/* Sub-Tab: Annotations */}
        {subTab === 'annotations' && (
          <ProjectDbAnnotationsTab
            annotations={annotations}
            onDeleteAnnotation={(id) => void handleDeleteAnnotation(id)}
          />
        )}
      </div>
    </div>
  );
};
