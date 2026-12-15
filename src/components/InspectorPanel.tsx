import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Trash2,
  Plus,
  RefreshCw,
  Search,
  Network,
  Cookie,
  Terminal,
  Copy,
  Check,
  PauseCircle,
  Play,
  XCircle,
  FastForward,
  SlidersHorizontal,
  Braces,
  Download,
  Radio,
  FileJson,
  FileTerminal,
  BarChart3,
  GitCompare,
} from 'lucide-react';
import { buildCurlBashCommand, networkEntryToCurlBash } from '../shared/curl';
import type { ParsedGraphQLTrafficItem } from '../shared/graphql';
import { formatHeadersMapToText, parseHeadersTextToMap } from '../shared/interceptor';
import type {
  ConsoleLogEntry,
  CookieItem,
  InterceptedRequest,
  InterceptorResolution,
  NetworkLogEntry,
  RequestInterceptorConfig,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
} from '../shared/types';
import { HttpCompareModal } from './HttpCompareModal';
import { NetworkWaterfallChart } from './NetworkWaterfallChart';

const GraphQLInspectorPanel = lazy(() =>
  import('./GraphQLInspectorPanel').then((m) => ({ default: m.GraphQLInspectorPanel })),
);
const WebSocketInspectorPanel = lazy(() =>
  import('./WebSocketInspectorPanel').then((m) => ({ default: m.WebSocketInspectorPanel })),
);

interface InspectorPanelProps {
  networkLogs: NetworkLogEntry[];
  graphqlOperations: ParsedGraphQLTrafficItem[];
  wsFrames: WebSocketFrameEntry[];
  wsConnections: WebSocketConnectionInfo[];
  consoleLogs: ConsoleLogEntry[];
  cookies: CookieItem[];
  proxyPort: number;
  upstreamLabel: string;
  interceptorConfig: RequestInterceptorConfig;
  pendingIntercepts: InterceptedRequest[];
  onUpdateInterceptorConfig: (cfg: RequestInterceptorConfig) => Promise<void>;
  onResolveIntercept: (requestId: string, resolution: InterceptorResolution) => Promise<void>;
  onForwardAllIntercepts: () => Promise<void>;
  onExportHar: () => void;
  onExportPostman: (entries: NetworkLogEntry[]) => void;
  onExportShellScript: (entries: NetworkLogEntry[]) => void;
  onClearWsFrames: () => void;
  onOpenSandboxLab?: () => void;
  onNotify: (msg: string) => void;
  onRefreshCookies: () => void;
  onAddCookie: (cookie: CookieItem) => Promise<void>;
  onDeleteCookie: (name: string, domain: string, path: string) => Promise<void>;
  onClearCookies: () => Promise<void>;
  onClearLogs: (target: 'network' | 'console') => void;
}

const INTERCEPT_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  networkLogs,
  graphqlOperations,
  wsFrames,
  wsConnections,
  consoleLogs,
  cookies,
  proxyPort,
  upstreamLabel,
  interceptorConfig,
  pendingIntercepts,
  onUpdateInterceptorConfig,
  onResolveIntercept,
  onForwardAllIntercepts,
  onExportHar,
  onExportPostman,
  onExportShellScript,
  onClearWsFrames,
  onOpenSandboxLab,
  onNotify,
  onRefreshCookies,
  onAddCookie,
  onDeleteCookie,
  onClearCookies,
  onClearLogs,
}) => {
  const [subTab, setSubTab] = useState<'network' | 'interceptor' | 'graphql' | 'websocket' | 'cookies' | 'console'>('network');
  const [networkView, setNetworkView] = useState<'table' | 'waterfall'>('table');
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [selectedLog, setSelectedLog] = useState<NetworkLogEntry | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [compareIds, setCompareIds] = useState<[string | null, string | null]>([null, null]);
  const [consoleLevel, setConsoleLevel] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Interceptor filter draft & active paused request editor state
  const [urlPatternDraft, setUrlPatternDraft] = useState(interceptorConfig.urlPattern);
  const [methodsDraft, setMethodsDraft] = useState<string[]>(interceptorConfig.methods);
  const [selectedInterceptId, setSelectedInterceptId] = useState<string | null>(null);
  const [editMethod, setEditMethod] = useState('GET');
  const [editUrl, setEditUrl] = useState('');
  const [editHeadersText, setEditHeadersText] = useState('');
  const [editBody, setEditBody] = useState('');
  const [mockMode, setMockMode] = useState(false);
  const [mockStatus, setMockStatus] = useState('200');
  const [mockBody, setMockBody] = useState('{"intercepted":true,"mocked":true}');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const [cookieName, setCookieName] = useState('');
  const [cookieValue, setCookieValue] = useState('');
  const [cookieDomain, setCookieDomain] = useState('127.0.0.1');
  const [cookiePath, setCookiePath] = useState('/');

  useEffect(() => {
    setUrlPatternDraft(interceptorConfig.urlPattern);
    setMethodsDraft(interceptorConfig.methods);
  }, [interceptorConfig.urlPattern, interceptorConfig.methods]);

  const activeIntercept = useMemo(() => {
    if (pendingIntercepts.length === 0) return null;
    if (selectedInterceptId) {
      const found = pendingIntercepts.find((item) => item.requestId === selectedInterceptId);
      if (found) return found;
    }
    return pendingIntercepts[0];
  }, [pendingIntercepts, selectedInterceptId]);

  useEffect(() => {
    if (!activeIntercept) {
      setSelectedInterceptId(null);
      return;
    }
    setSelectedInterceptId(activeIntercept.requestId);
    setEditMethod(activeIntercept.method);
    setEditUrl(activeIntercept.url);
    setEditHeadersText(formatHeadersMapToText(activeIntercept.headers));
    setEditBody(activeIntercept.postData || '');
    setMockMode(false);
  }, [activeIntercept?.requestId]);

  const filteredNetwork = useMemo(() => {
    return networkLogs.filter((entry) => {
      if (methodFilter !== 'ALL' && entry.method !== methodFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        entry.url.toLowerCase().includes(q) ||
        entry.host.toLowerCase().includes(q) ||
        String(entry.status).includes(q)
      );
    });
  }, [networkLogs, methodFilter, search]);

  const exportTargetEntries = useMemo(() => {
    if (selectedIds.size === 0) return filteredNetwork;
    const picked = filteredNetwork.filter((e) => selectedIds.has(e.id));
    return picked.length > 0 ? picked : filteredNetwork;
  }, [filteredNetwork, selectedIds]);

  const toggleRowChecked = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllFilteredChecked = () => {
    const allChecked = filteredNetwork.length > 0 && filteredNetwork.every((e) => selectedIds.has(e.id));
    if (allChecked) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredNetwork.map((e) => e.id)));
    }
  };

  const openComparisonModal = (preferIdA?: string | null, preferIdB?: string | null) => {
    const pool = filteredNetwork.length > 0 ? filteredNetwork : networkLogs;
    if (preferIdA) {
      const other = preferIdB || pool.find((e) => e.id !== preferIdA)?.id || preferIdA;
      setCompareIds([preferIdA, other]);
      setCompareOpen(true);
      return;
    }
    const checked = pool.filter((e) => selectedIds.has(e.id));
    if (checked.length >= 2) {
      setCompareIds([checked[0].id, checked[1].id]);
    } else if (checked.length === 1) {
      const other = pool.find((e) => e.id !== checked[0].id)?.id || checked[0].id;
      setCompareIds([checked[0].id, other]);
    } else {
      setCompareIds([pool[0]?.id || null, pool[1]?.id || pool[0]?.id || null]);
    }
    setCompareOpen(true);
  };

  const filteredCookies = useMemo(() => {
    if (!search.trim()) return cookies;
    const q = search.toLowerCase();
    return cookies.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.value.toLowerCase().includes(q) ||
        c.domain.toLowerCase().includes(q),
    );
  }, [cookies, search]);

  const filteredConsole = useMemo(() => {
    return consoleLogs.filter((c) => {
      if (consoleLevel !== 'ALL' && c.level !== consoleLevel) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return c.message.toLowerCase().includes(q) || c.source.toLowerCase().includes(q);
    });
  }, [consoleLogs, consoleLevel, search]);

  const handleCopyCurl = async (curlCmd: string, id: string) => {
    await copyTextWithFallback(curlCmd);
    setCopiedId(id);
    onNotify('Copied request as cURL (bash).');
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1800);
  };

  const handleToggleInterceptor = async () => {
    await onUpdateInterceptorConfig({
      enabled: !interceptorConfig.enabled,
      urlPattern: urlPatternDraft,
      methods: methodsDraft,
    });
  };

  const handleSaveInterceptorFilter = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateInterceptorConfig({
      enabled: interceptorConfig.enabled,
      urlPattern: urlPatternDraft,
      methods: methodsDraft,
    });
    onNotify('Saved Request Interceptor rules.');
  };

  const toggleDraftMethod = (method: string) => {
    setMethodsDraft((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method],
    );
  };

  const handleResolveActive = async (action: 'forward' | 'drop' | 'mock') => {
    if (!activeIntercept) return;
    setResolvingId(activeIntercept.requestId);
    try {
      if (action === 'drop') {
        await onResolveIntercept(activeIntercept.requestId, { action: 'drop' });
        onNotify(`Dropped ${activeIntercept.method} ${activeIntercept.url}`);
      } else if (action === 'mock') {
        await onResolveIntercept(activeIntercept.requestId, {
          action: 'mock',
          mockStatus: Number(mockStatus) || 200,
          mockHeaders: { 'Content-Type': 'application/json' },
          mockBody,
        });
        onNotify(`Fulfilled ${activeIntercept.url} with mock ${mockStatus || 200} response.`);
      } else {
        await onResolveIntercept(activeIntercept.requestId, {
          action: 'forward',
          method: editMethod,
          url: editUrl,
          headers: parseHeadersTextToMap(editHeadersText),
          postData: editBody,
        });
        onNotify(`Forwarded ${editMethod} ${editUrl}`);
      }
    } finally {
      setResolvingId(null);
    }
  };

  const handleCreateCookie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookieName.trim()) return;
    await onAddCookie({
      name: cookieName.trim(),
      value: cookieValue,
      domain: cookieDomain.trim() || '127.0.0.1',
      path: cookiePath.trim() || '/',
      sameSite: 'Lax',
    });
    setCookieName('');
    setCookieValue('');
  };

  const selectedCurlPreview = useMemo(() => {
    return selectedLog ? networkEntryToCurlBash(selectedLog) : '';
  }, [selectedLog]);

  return (
    <section
      aria-label="Real-time Inspector"
      className="panel-chrome overflow-hidden"
    >
      {/* Inspector Header Tabs */}
      <div className="px-3 border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-end gap-1 pt-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('network')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[11px] font-mono uppercase whitespace-nowrap border-t-2 transition-colors ${
              subTab === 'network'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-bold border-t-[var(--accent)] border-x border-x-[var(--border-strong)]'
                : 'border-t-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Network className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">Network ({networkLogs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('interceptor')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[11px] font-mono uppercase whitespace-nowrap border-t-2 transition-colors ${
              subTab === 'interceptor'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-bold border-t-[var(--accent)] border-x border-x-[var(--border-strong)]'
                : 'border-t-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">Interceptor ({pendingIntercepts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('graphql')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[11px] font-mono uppercase whitespace-nowrap border-t-2 transition-colors ${
              subTab === 'graphql'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-bold border-t-[var(--accent)] border-x border-x-[var(--border-strong)]'
                : 'border-t-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Braces className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">GraphQL ({graphqlOperations.length})</span>
          </button>
          <button
            type="button"
            data-testid="inspector-ws-tab"
            onClick={() => setSubTab('websocket')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[11px] font-mono uppercase whitespace-nowrap border-t-2 transition-colors ${
              subTab === 'websocket'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-bold border-t-[var(--accent)] border-x border-x-[var(--border-strong)]'
                : 'border-t-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">WebSockets ({wsFrames.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('cookies');
              onRefreshCookies();
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[11px] font-mono uppercase whitespace-nowrap border-t-2 transition-colors ${
              subTab === 'cookies'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-bold border-t-[var(--accent)] border-x border-x-[var(--border-strong)]'
                : 'border-t-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Cookie className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">Cookies ({cookies.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('console')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[11px] font-mono uppercase whitespace-nowrap border-t-2 transition-colors ${
              subTab === 'console'
                ? 'bg-[var(--surface)] text-[var(--ink)] font-bold border-t-[var(--accent)] border-x border-x-[var(--border-strong)]'
                : 'border-t-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">Console ({consoleLogs.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 py-1.5">
          <button
            type="button"
            aria-pressed={interceptorConfig.enabled}
            onClick={() => void handleToggleInterceptor()}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 border font-mono text-[11px] uppercase whitespace-nowrap transition-colors ${
              interceptorConfig.enabled
                ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]'
            }`}
          >
            <PauseCircle className="w-3 h-3" aria-hidden="true" />
            <span>{interceptorConfig.enabled ? 'Intercept: On' : 'Intercept: Off'}</span>
          </button>

          <span
            className="hidden 2xl:inline-flex font-mono text-[10px] text-[var(--ink-muted)] bg-[var(--surface-elevated)] px-2 py-1 border border-[var(--border)] tabular-nums"
            title={`Middleman 127.0.0.1:${proxyPort} · ${upstreamLabel}`}
          >
            Middleman :{proxyPort} · {upstreamLabel}
          </span>

          {subTab !== 'interceptor' && subTab !== 'graphql' && subTab !== 'websocket' && (
            <div className="relative">
              <Search className="w-3 h-3 text-[var(--ink-faint)] absolute left-2 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                aria-label="Filter inspector entries"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter..."
                className="pl-6 pr-2 py-1 w-32 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          )}

          {subTab === 'network' && (
            <>
              <div className="inline-flex border border-[var(--border-strong)]" role="group" aria-label="Network display mode">
                <button
                  type="button"
                  data-testid="network-view-table"
                  aria-pressed={networkView === 'table'}
                  onClick={() => setNetworkView('table')}
                  className={`px-2 py-1 font-mono text-[10px] uppercase transition-colors ${
                    networkView === 'table'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                      : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Table
                </button>
                <button
                  type="button"
                  data-testid="network-view-waterfall"
                  aria-pressed={networkView === 'waterfall'}
                  onClick={() => setNetworkView('waterfall')}
                  className={`inline-flex items-center gap-1 px-2 py-1 font-mono text-[10px] uppercase border-l border-[var(--border-strong)] transition-colors ${
                    networkView === 'waterfall'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                      : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" aria-hidden="true" />
                  <span>Waterfall</span>
                </button>
              </div>
              <select
                aria-label="Filter HTTP method"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--ink)] rounded-none"
              >
                <option value="ALL">All Methods</option>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="DELETE">DELETE</option>
                <option value="CONNECT">CONNECT</option>
              </select>
              <button
                type="button"
                data-testid="network-compare-btn"
                disabled={networkLogs.length === 0}
                onClick={() => openComparisonModal()}
                className={`inline-flex items-center gap-1 px-2.5 py-1 border font-mono text-[11px] disabled:opacity-45 whitespace-nowrap ${
                  selectedIds.size === 2
                    ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                    : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
                }`}
              >
                <GitCompare className="w-3 h-3" aria-hidden="true" />
                <span>{selectedIds.size === 2 ? 'Compare (2)' : 'Compare'}</span>
              </button>
              <button
                type="button"
                onClick={onExportHar}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
              >
                <Download className="w-3 h-3" aria-hidden="true" />
                <span>Export HAR</span>
              </button>
              <button
                type="button"
                data-testid="export-postman-btn"
                disabled={exportTargetEntries.length === 0}
                onClick={() => onExportPostman(exportTargetEntries)}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap"
              >
                <FileJson className="w-3 h-3" aria-hidden="true" />
                <span>Postman{selectedIds.size > 0 ? ` (${exportTargetEntries.length})` : ''}</span>
              </button>
              <button
                type="button"
                data-testid="export-shell-btn"
                disabled={exportTargetEntries.length === 0}
                onClick={() => onExportShellScript(exportTargetEntries)}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap"
              >
                <FileTerminal className="w-3 h-3" aria-hidden="true" />
                <span>Shell (.sh)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedLog(null);
                  setSelectedIds(new Set());
                  onClearLogs('network');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </>
          )}
          {subTab === 'cookies' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onRefreshCookies}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>Sync</span>
              </button>
              <button
                type="button"
                onClick={() => void onClearCookies()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-red-500/40 bg-red-500/10 font-mono text-[11px] text-red-500 hover:bg-red-500/20"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Clear All</span>
              </button>
            </div>
          )}
          {subTab === 'console' && (
            <>
              <select
                aria-label="Filter log level"
                value={consoleLevel}
                onChange={(e) => setConsoleLevel(e.target.value)}
                className="border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--ink)] rounded-none"
              >
                <option value="ALL">All Levels</option>
                <option value="info">Info</option>
                <option value="warn">Warn</option>
                <option value="error">Error</option>
              </select>
              <button
                type="button"
                onClick={() => onClearLogs('console')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Alert Bar when requests are paused and user is viewing another tab */}
      {pendingIntercepts.length > 0 && subTab !== 'interceptor' && (
        <div className="px-3 py-2 bg-[var(--accent-dim)] border-b border-[var(--accent)] flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <span className="text-[var(--ink)] font-semibold tabular-nums">
            {pendingIntercepts.length} request(s) paused by Request Interceptor
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('interceptor')}
              className="px-2.5 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-bold uppercase text-[11px]"
            >
              Inspect Queue
            </button>
            <button
              type="button"
              onClick={() => void onForwardAllIntercepts()}
              className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] uppercase text-[11px]"
            >
              Forward All
            </button>
          </div>
        </div>
      )}

      {/* SubTab 1: Real-Time Network Traffic */}
      {subTab === 'network' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
          <div
            className={`${selectedLog ? 'lg:col-span-7' : 'lg:col-span-12'} ${
              networkView === 'waterfall' ? 'max-h-[420px]' : 'max-h-72'
            } overflow-auto`}
          >
            {networkView === 'waterfall' ? (
              <NetworkWaterfallChart
                entries={filteredNetwork}
                selectedLogId={selectedLog?.id || null}
                onSelectEntry={setSelectedLog}
              />
            ) : filteredNetwork.length === 0 ? (
              <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)]">
                No HTTP traffic captured yet. Navigate inside the built-in browser to inspect middleman proxy requests.
              </div>
            ) : (
              <table className="w-full text-left border-collapse font-mono text-[11px]">
                <thead className="sticky top-0 bg-[var(--sidebar-bg)] border-b-2 border-[var(--border-strong)] text-[10px] uppercase tracking-[0.08em] text-[var(--ink-muted)]">
                  <tr>
                    <th className="py-2 px-2 w-7">
                      <input
                        type="checkbox"
                        aria-label="Select all filtered requests for export"
                        checked={filteredNetwork.length > 0 && filteredNetwork.every((e) => selectedIds.has(e.id))}
                        onChange={toggleAllFilteredChecked}
                      />
                    </th>
                    <th className="py-2 px-2.5 font-bold">Method</th>
                    <th className="py-2 px-2.5 font-bold">Status</th>
                    <th className="py-2 px-2.5 font-bold">Host & Path</th>
                    {!selectedLog && <th className="py-2 px-2.5 font-bold">Route</th>}
                    {!selectedLog && <th className="py-2 px-2.5 font-bold text-right">Time</th>}
                    {!selectedLog && <th className="py-2 px-2.5 font-bold text-right">Size</th>}
                    <th className="py-2 px-2.5 font-bold text-right">Copy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredNetwork.map((entry) => {
                    const isSelected = selectedLog?.id === entry.id;
                    const isCopied = copiedId === entry.id;
                    const statusColor = entry.blocked
                      ? 'text-red-500 font-bold'
                      : entry.status >= 400
                        ? 'text-red-500 font-bold'
                        : entry.status >= 300
                          ? 'text-amber-500 font-bold'
                          : 'text-emerald-500 font-bold';
                    return (
                      <tr
                        key={entry.id}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-[var(--accent-dim)] text-[var(--ink)]'
                            : 'hover:bg-[var(--accent-dim)]/50'
                        }`}
                      >
                        <td className="py-2 px-2">
                          <input
                            type="checkbox"
                            aria-label={`Select ${entry.method} ${entry.path} for export`}
                            checked={selectedIds.has(entry.id)}
                            onChange={() => toggleRowChecked(entry.id)}
                          />
                        </td>
                        <td className="py-2 px-2.5 font-bold text-[var(--ink)] whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(entry)}
                            className="text-left w-full focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                          >
                            {entry.method}
                          </button>
                        </td>
                        <td className={`py-2 px-2.5 tabular-nums whitespace-nowrap ${statusColor}`}>
                          {entry.status} {entry.blocked ? 'Blocked' : ''}
                        </td>
                        <td className={`py-2 px-2.5 truncate text-[var(--ink)] ${selectedLog ? 'max-w-[200px]' : 'max-w-[260px]'}`}>
                          <button
                            type="button"
                            onClick={() => setSelectedLog(entry)}
                            className="text-left w-full truncate"
                            title={entry.url}
                          >
                            {entry.host}
                            {entry.path}
                          </button>
                        </td>
                        {!selectedLog && (
                          <td className="py-2 px-2.5 text-[var(--ink-muted)] whitespace-nowrap">
                            {entry.route}
                            {entry.pluginTags && entry.pluginTags.length > 0 && ` · ${entry.pluginTags.join(', ')}`}
                          </td>
                        )}
                        {!selectedLog && (
                          <td className="py-2 px-2.5 text-right tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                            {entry.durationMs}ms
                          </td>
                        )}
                        {!selectedLog && (
                          <td className="py-2 px-2.5 text-right tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                            {entry.sizeBytes}B
                          </td>
                        )}
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`Copy ${entry.method} ${entry.path} as cURL (bash)`}
                            onClick={() => void handleCopyCurl(networkEntryToCurlBash(entry), entry.id)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 border text-[10px] font-mono uppercase whitespace-nowrap transition-colors ${
                              isCopied
                                ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-500 font-bold'
                                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]'
                            }`}
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3 h-3" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                <span>cURL</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {selectedLog && (
            <div className="lg:col-span-5 max-h-72 overflow-auto p-3 space-y-3 bg-[var(--surface-deep)] text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-mono font-bold text-[var(--ink)] truncate" title={`${selectedLog.method} ${selectedLog.url}`}>
                  {selectedLog.method} {selectedLog.url}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openComparisonModal(selectedLog.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] uppercase whitespace-nowrap"
                  >
                    <GitCompare className="w-3 h-3" aria-hidden="true" />
                    <span>Compare</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyCurl(selectedCurlPreview, `detail-${selectedLog.id}`)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 border font-mono text-[11px] uppercase whitespace-nowrap ${
                      copiedId === `detail-${selectedLog.id}`
                        ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-500 font-bold'
                        : 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]'
                    }`}
                  >
                    {copiedId === `detail-${selectedLog.id}` ? (
                      <>
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>Copied cURL</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>Copy cURL (bash)</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedLog(null)}
                    className="font-mono text-[11px] text-[var(--ink-muted)] hover:text-[var(--accent)] shrink-0"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div className="text-[var(--ink-muted)] font-mono text-[11px]">
                Status: {selectedLog.status} {selectedLog.statusText} · Route: {selectedLog.route}
              </div>
              <div>
                <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">cURL (bash)</div>
                <pre
                  data-testid="network-curl-preview"
                  className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink)] select-all whitespace-pre"
                >
                  {selectedCurlPreview}
                </pre>
              </div>
              {selectedLog.requestBody && (
                <div>
                  <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Request Body</div>
                  <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)] max-h-28">
                    {selectedLog.requestBody}
                  </pre>
                </div>
              )}
              <div>
                <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Request Headers</div>
                <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)]">
                  {JSON.stringify(selectedLog.requestHeaders, null, 2)}
                </pre>
              </div>
              <div>
                <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Response Headers</div>
                <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)]">
                  {JSON.stringify(selectedLog.responseHeaders, null, 2)}
                </pre>
              </div>
              {selectedLog.responseBodySnippet && (
                <div>
                  <div className="font-mono text-[11px] font-bold text-[var(--ink)] mb-1">Response Preview</div>
                  <pre className="p-2 bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[11px] text-[var(--ink-muted)] max-h-36">
                    {selectedLog.responseBodySnippet}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SubTab 2: Live Request Interceptor */}
      {subTab === 'interceptor' && (
        <div className="divide-y divide-[var(--border)]">
          {/* Interceptor Rule Controls */}
          <form
            onSubmit={handleSaveInterceptorFilter}
            className="p-3 bg-[var(--surface-deep)] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleToggleInterceptor()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 border font-mono text-[11px] font-bold uppercase whitespace-nowrap transition-colors ${
                  interceptorConfig.enabled
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
                }`}
              >
                <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{interceptorConfig.enabled ? 'Disable Interceptor' : 'Enable Interceptor'}</span>
              </button>

              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Interceptor URL filter pattern"
                  value={urlPatternDraft}
                  onChange={(e) => setUrlPatternDraft(e.target.value)}
                  placeholder="Optional URL filter (e.g. /api/sandbox/*)"
                  className="w-60 border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex items-center gap-1" role="group" aria-label="Intercepted HTTP methods">
                {INTERCEPT_METHODS.map((m) => {
                  const active = methodsDraft.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleDraftMethod(m)}
                      className={`px-2 py-1 border font-mono text-[10px] uppercase transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>

              <button
                type="submit"
                className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] text-[var(--ink)] uppercase whitespace-nowrap"
              >
                Apply Filter
              </button>
            </div>

            <button
              type="button"
              disabled={pendingIntercepts.length === 0}
              onClick={() => void onForwardAllIntercepts()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] disabled:opacity-40 font-mono text-[11px] text-[var(--ink)] uppercase whitespace-nowrap"
            >
              <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">Forward All ({pendingIntercepts.length})</span>
            </button>
          </form>

          {/* Paused Queue & Request Editor */}
          {pendingIntercepts.length === 0 || !activeIntercept ? (
            <div className="p-8 text-center font-mono text-xs text-[var(--ink-muted)] space-y-1.5">
              <div className="font-bold text-[var(--ink)]">
                {interceptorConfig.enabled
                  ? 'Request Interceptor is armed — waiting for matching browser requests'
                  : 'Request Interceptor is disabled by default (pass-through mode)'}
              </div>
              <div>
                {interceptorConfig.enabled
                  ? 'Trigger an action or navigate inside the Chromium viewport to pause, inspect, edit, mock, or drop outbound requests.'
                  : 'Click "Enable Interceptor" above to pause matching browser requests before they reach the network.'}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
              <div className="lg:col-span-4 max-h-80 overflow-auto divide-y divide-[var(--border)]">
                {pendingIntercepts.map((item) => {
                  const selected = item.requestId === activeIntercept.requestId;
                  return (
                    <button
                      key={item.requestId}
                      type="button"
                      onClick={() => setSelectedInterceptId(item.requestId)}
                      className={`w-full text-left p-3 font-mono text-[11px] transition-colors ${
                        selected ? 'bg-[var(--accent-dim)]' : 'hover:bg-[var(--surface-deep)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-bold text-[var(--accent)]">{item.method}</span>
                        <span className="text-[10px] text-[var(--ink-faint)] tabular-nums">
                          {item.resourceType} · {new Date(item.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="text-[var(--ink)] truncate" title={item.url}>
                        {item.url}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-8 p-3 space-y-3 bg-[var(--surface-deep)] text-xs font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    Paused Request · {activeIntercept.resourceType} · Tab {activeIntercept.tabId}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyCurl(
                          buildCurlBashCommand({
                            method: editMethod,
                            url: editUrl,
                            headers: parseHeadersTextToMap(editHeadersText),
                            body: editBody,
                          }),
                          `int-${activeIntercept.requestId}`,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] text-[11px] uppercase"
                    >
                      {copiedId === `int-${activeIntercept.requestId}` ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                          <span>Copied cURL</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          <span>Copy cURL (bash)</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setMockMode((v) => !v)}
                      aria-pressed={mockMode}
                      className={`px-2.5 py-1 border text-[11px] uppercase ${
                        mockMode
                          ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                          : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {mockMode ? 'Mock Mode: On' : 'Mock Response'}
                    </button>

                    <button
                      type="button"
                      disabled={resolvingId === activeIntercept.requestId}
                      onClick={() => void handleResolveActive('drop')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-red-500/40 bg-red-500/10 text-red-500 hover:bg-red-500/20 text-[11px] font-bold uppercase"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Drop</span>
                    </button>

                    <button
                      type="button"
                      disabled={resolvingId === activeIntercept.requestId}
                      onClick={() => void handleResolveActive(mockMode ? 'mock' : 'forward')}
                      className="inline-flex items-center gap-1.5 px-3 py-1 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-[11px] font-bold uppercase"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{mockMode ? 'Send Mock Response' : 'Forward Request'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="int-method"
                      className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                    >
                      Method
                    </label>
                    <select
                      id="int-method"
                      value={editMethod}
                      onChange={(e) => setEditMethod(e.target.value)}
                      className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1.5 text-[11px] text-[var(--ink)] rounded-none"
                    >
                      {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-9">
                    <label
                      htmlFor="int-url"
                      className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                    >
                      Target URL
                    </label>
                    <input
                      id="int-url"
                      type="text"
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                      className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>

                {mockMode ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1 border-t border-[var(--border)]">
                    <div className="sm:col-span-3">
                      <label
                        htmlFor="int-mock-status"
                        className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                      >
                        Mock Status
                      </label>
                      <input
                        id="int-mock-status"
                        type="number"
                        value={mockStatus}
                        onChange={(e) => setMockStatus(e.target.value)}
                        className="w-full border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--ink)] tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-9">
                      <label
                        htmlFor="int-mock-body"
                        className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                      >
                        Mock Response Body (JSON / Text)
                      </label>
                      <textarea
                        id="int-mock-body"
                        rows={3}
                        value={mockBody}
                        onChange={(e) => setMockBody(e.target.value)}
                        className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="int-headers"
                        className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                      >
                        Request Headers (Name: Value)
                      </label>
                      <textarea
                        id="int-headers"
                        rows={4}
                        value={editHeadersText}
                        onChange={(e) => setEditHeadersText(e.target.value)}
                        className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="int-body"
                        className="block text-[10px] uppercase text-[var(--ink-muted)] mb-1"
                      >
                        Request Body
                      </label>
                      <textarea
                        id="int-body"
                        rows={4}
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        placeholder="No request body"
                        className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SubTab 3: GraphQL Operations */}
      {subTab === 'graphql' && (
        <Suspense fallback={<div className="p-4 font-mono text-[11px] text-[var(--ink-muted)]">Loading GraphQL inspector…</div>}>
          <GraphQLInspectorPanel
            compact
            operations={graphqlOperations}
            onNotify={onNotify}
            onOpenSandboxLab={onOpenSandboxLab}
          />
        </Suspense>
      )}

      {/* SubTab 3b: WebSocket Frames */}
      {subTab === 'websocket' && (
        <Suspense fallback={<div className="p-4 font-mono text-[11px] text-[var(--ink-muted)]">Loading WebSocket inspector…</div>}>
          <WebSocketInspectorPanel
            compact
            frames={wsFrames}
            connections={wsConnections}
            onClearFrames={onClearWsFrames}
            onOpenSandboxLab={onOpenSandboxLab}
            onNotify={onNotify}
          />
        </Suspense>
      )}

      {/* SubTab 4: Live Cookie Manager */}
      {subTab === 'cookies' && (
        <div className="p-3 space-y-3">
          <form onSubmit={handleCreateCookie} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
            <div>
              <label htmlFor="ck-name" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Cookie Name
              </label>
              <input
                id="ck-name"
                type="text"
                value={cookieName}
                onChange={(e) => setCookieName(e.target.value)}
                placeholder="session_override"
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
              />
            </div>
            <div>
              <label htmlFor="ck-value" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Value
              </label>
              <input
                id="ck-value"
                type="text"
                value={cookieValue}
                onChange={(e) => setCookieValue(e.target.value)}
                placeholder="qa-token-123"
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
              />
            </div>
            <div>
              <label htmlFor="ck-domain" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Domain
              </label>
              <input
                id="ck-domain"
                type="text"
                value={cookieDomain}
                onChange={(e) => setCookieDomain(e.target.value)}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
              />
            </div>
            <div>
              <label htmlFor="ck-path" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Path
              </label>
              <input
                id="ck-path"
                type="text"
                value={cookiePath}
                onChange={(e) => setCookiePath(e.target.value)}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 text-xs font-mono text-[var(--ink)]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Set Cookie</span>
            </button>
          </form>

          <div className="max-h-56 overflow-auto border border-[var(--border)]">
            {filteredCookies.length === 0 ? (
              <div className="p-6 text-center font-mono text-xs text-[var(--ink-muted)]">
                No cookies stored in the active Chromium profile yet.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-[11px] font-mono">
                <thead className="bg-[var(--sidebar-bg)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)]">
                  <tr>
                    <th className="py-2 px-3 font-bold">Name</th>
                    <th className="py-2 px-3 font-bold">Value</th>
                    <th className="py-2 px-3 font-bold">Domain · Path</th>
                    <th className="py-2 px-3 font-bold">Flags</th>
                    <th className="py-2 px-3 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredCookies.map((c) => (
                    <tr key={`${c.name}-${c.domain}-${c.path}`}>
                      <td className="py-2 px-3 font-bold text-[var(--ink)]">{c.name}</td>
                      <td className="py-2 px-3 max-w-[200px] truncate text-[var(--ink-muted)]">{c.value}</td>
                      <td className="py-2 px-3 text-[var(--ink-muted)]">
                        {c.domain} · {c.path}
                      </td>
                      <td className="py-2 px-3 text-[var(--ink-muted)]">
                        {[c.httpOnly ? 'HttpOnly' : '', c.secure ? 'Secure' : '', c.sameSite || 'Lax']
                          .filter(Boolean)
                          .join(' · ')}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void onDeleteCookie(c.name, c.domain, c.path)}
                          aria-label={`Delete cookie ${c.name}`}
                          className="text-red-500 hover:underline text-[11px]"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* SubTab 4: Console & Debug Logs */}
      {subTab === 'console' && (
        <div className="max-h-64 overflow-auto divide-y divide-[var(--border)] font-mono text-[11px]">
          {filteredConsole.length === 0 ? (
            <div className="p-8 text-center text-[var(--ink-muted)]">
              No browser console, macro, or proxy debug messages yet.
            </div>
          ) : (
            filteredConsole.map((log) => (
              <div key={log.id} className="px-3 py-2 flex items-start gap-3">
                <span className="text-[var(--ink-faint)] shrink-0 tabular-nums">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
                <span
                  className={`shrink-0 font-bold w-12 ${
                    log.level === 'error'
                      ? 'text-red-500'
                      : log.level === 'warn'
                        ? 'text-amber-500'
                        : 'text-[var(--accent)]'
                  }`}
                >
                  {log.level.toUpperCase()}
                </span>
                <span className="text-[var(--ink-muted)] shrink-0 w-16">{log.source}</span>
                <span className="text-[var(--ink)] break-all">{log.message}</span>
              </div>
            ))
          )}
        </div>
      )}

      <HttpCompareModal
        open={compareOpen}
        entries={filteredNetwork.length > 0 ? filteredNetwork : networkLogs}
        initialIdA={compareIds[0]}
        initialIdB={compareIds[1]}
        onClose={() => setCompareOpen(false)}
        onNotify={onNotify}
      />
    </section>
  );
};
