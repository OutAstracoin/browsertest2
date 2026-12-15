import React, { useEffect, useState } from 'react';
import { Download, Plus, RefreshCw, Trash2, Camera } from 'lucide-react';
import type {
  MessagingRecord,
  ScrapeConfig,
  ScrapedNetworkRecord,
  StorageChangeRecord,
  UrlFilterRule,
} from '../shared/types';

interface ScraperPanelProps {
  scrapeConfig: ScrapeConfig;
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  onSaveConfig: (cfg: ScrapeConfig) => Promise<void>;
  onCollectSnapshot: () => Promise<{
    snapshot: {
      url: string;
      localStorage: Record<string, string>;
      sessionStorage: Record<string, string>;
      indexedDB: string[];
      cacheStorage: string[];
      serviceWorkers: string[];
      cookies: Array<{ name: string; value: string }>;
    };
    logFile: { fileName: string; filePath: string; content: string; sizeBytes: number };
  }>;
  onFetchLogFile: () => Promise<{ fileName: string; filePath: string; content: string; sizeBytes: number }>;
  onClearScrapes: (clearFile: boolean) => Promise<void>;
}

type ScrapeSubTab = 'network' | 'storage' | 'messaging' | 'logfile';

export const ScraperPanel: React.FC<ScraperPanelProps> = ({
  scrapeConfig,
  scrapedNetwork,
  storageChanges,
  messagingRecords,
  onSaveConfig,
  onCollectSnapshot,
  onFetchLogFile,
  onClearScrapes,
}) => {
  const [draft, setDraft] = useState<ScrapeConfig>(scrapeConfig);
  const [newFilterPattern, setNewFilterPattern] = useState('');
  const [newFilterNote, setNewFilterNote] = useState('');
  const [subTab, setSubTab] = useState<ScrapeSubTab>('network');
  const [logFileState, setLogFileState] = useState<{
    fileName: string;
    filePath: string;
    content: string;
    sizeBytes: number;
  } | null>(null);
  const [liveSnapshot, setLiveSnapshot] = useState<{
    url: string;
    localStorage: Record<string, string>;
    sessionStorage: Record<string, string>;
    indexedDB: string[];
    cacheStorage: string[];
    serviceWorkers: string[];
    cookies: Array<{ name: string; value: string }>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(scrapeConfig);
  }, [scrapeConfig]);

  useEffect(() => {
    if (subTab === 'logfile') {
      void onFetchLogFile().then(setLogFileState).catch(() => {});
    }
  }, [subTab, onFetchLogFile]);

  const handleSave = async (nextCfg: ScrapeConfig) => {
    setDraft(nextCfg);
    await onSaveConfig(nextCfg);
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const pattern = newFilterPattern.trim();
    if (!pattern) return;
    const rule: UrlFilterRule = {
      id: `excl-${Date.now()}`,
      pattern,
      enabled: true,
      note: newFilterNote.trim() || undefined,
    };
    const next = {
      ...draft,
      excludedUrlRules: [...draft.excludedUrlRules, rule],
    };
    setNewFilterPattern('');
    setNewFilterNote('');
    await handleSave(next);
  };

  const handleTriggerSnapshot = async () => {
    setBusy(true);
    try {
      const res = await onCollectSnapshot();
      setLiveSnapshot(res.snapshot);
      setLogFileState(res.logFile);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border)] pb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink)]">Data, Storage & Messaging Scraper</h1>
          <p className="text-sm text-[var(--ink-muted)]">
            Capture all HTTP payloads, cookies, localStorage, IndexedDB, Cache, Service Workers, and WebSocket traffic with URL exclusions and external text logging.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            data-testid="scrape-snapshot-btn"
            onClick={() => void handleTriggerSnapshot()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busy ? 'Capturing...' : 'Scrape Storage Snapshot'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onClearScrapes(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] text-xs font-medium text-[var(--ink)] whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear Buffers</span>
          </button>
        </div>
      </div>

      {/* Config & URL Exclusion Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--ink)]">Capture & External File Settings</h2>
            <button
              type="button"
              data-testid="toggle-scrape-master"
              onClick={() => void handleSave({ ...draft, enabled: !draft.enabled })}
              className={`px-3 py-1 rounded-[2px] text-xs font-semibold whitespace-nowrap ${
                draft.enabled
                  ? 'bg-emerald-600 text-white'
                  : 'border border-[var(--border-strong)] text-slate-600 dark:text-slate-300'
              }`}
            >
              {draft.enabled ? 'Scraping Active' : 'Scraping Paused'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.captureNetworkPayloads}
                onChange={(e) => void handleSave({ ...draft, captureNetworkPayloads: e.target.checked })}
              />
              <span>HTTP Request/Response Payloads</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.captureStorageChanges}
                onChange={(e) => void handleSave({ ...draft, captureStorageChanges: e.target.checked })}
              />
              <span>Storage, Cookies, IDB, Cache & SW</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.captureMessaging}
                onChange={(e) => void handleSave({ ...draft, captureMessaging: e.target.checked })}
              />
              <span>WebSockets & Cross-Context Messaging</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.writeExternalFile}
                onChange={(e) => void handleSave({ ...draft, writeExternalFile: e.target.checked })}
              />
              <span>Append to External .txt Log File</span>
            </label>
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="scrape-log-filename" className="block text-xs text-slate-500 mb-1">
                External Text File Name (stored under data/scrapes/)
              </label>
              <input
                id="scrape-log-filename"
                type="text"
                value={draft.logFileName}
                onChange={(e) => setDraft({ ...draft, logFileName: e.target.value })}
                className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 text-xs font-mono"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSave(draft)}
              className="px-3.5 py-1.5 rounded-[2px] bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold whitespace-nowrap"
            >
              Save Filename
            </button>
          </div>
        </section>

        <section className="lg:col-span-6 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[var(--ink)]">URL Exclusion Filters</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Skip scraping requests, storage changes, and WebSocket traffic matching enabled domains or URL patterns (e.g. example.com or *.analytics.net).
            </p>
          </div>

          <form onSubmit={handleAddRule} className="flex flex-wrap gap-2">
            <input
              type="text"
              aria-label="Excluded URL or domain pattern"
              placeholder="e.g. example.com or *.cdn.net"
              value={newFilterPattern}
              onChange={(e) => setNewFilterPattern(e.target.value)}
              className="flex-1 min-w-[160px] rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 text-xs font-mono"
            />
            <input
              type="text"
              aria-label="Filter note"
              placeholder="Optional note"
              value={newFilterNote}
              onChange={(e) => setNewFilterNote(e.target.value)}
              className="w-36 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              data-testid="add-url-exclusion-btn"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Filter</span>
            </button>
          </form>

          <div className="space-y-1.5 max-h-40 overflow-auto">
            {draft.excludedUrlRules.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/60 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-[var(--ink)] truncate">
                    {rule.pattern}
                  </div>
                  {rule.note && <div className="text-[11px] text-slate-500 truncate">{rule.note}</div>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid={`toggle-filter-${rule.pattern}`}
                    onClick={() =>
                      void handleSave({
                        ...draft,
                        excludedUrlRules: draft.excludedUrlRules.map((r) =>
                          r.id === rule.id ? { ...r, enabled: !r.enabled } : r,
                        ),
                      })
                    }
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap ${
                      rule.enabled
                        ? 'bg-amber-600 text-white'
                        : 'border border-[var(--border-strong)] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {rule.enabled ? 'Excluded' : 'Inactive'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove filter ${rule.pattern}`}
                    onClick={() =>
                      void handleSave({
                        ...draft,
                        excludedUrlRules: draft.excludedUrlRules.filter((r) => r.id !== rule.id),
                      })
                    }
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {liveSnapshot && (
        <section className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-2">
          <div className="text-xs font-bold text-[var(--ink)]">
            Latest Live Storage & Worker Snapshot ({liveSnapshot.url})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-2.5 rounded-[2px] border border-[var(--border)]">
              <div className="text-slate-500">localStorage Keys</div>
              <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">
                {Object.keys(liveSnapshot.localStorage).length}
              </div>
            </div>
            <div className="p-2.5 rounded-[2px] border border-[var(--border)]">
              <div className="text-slate-500">sessionStorage Keys</div>
              <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">
                {Object.keys(liveSnapshot.sessionStorage).length}
              </div>
            </div>
            <div className="p-2.5 rounded-[2px] border border-[var(--border)]">
              <div className="text-slate-500">Cookies</div>
              <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">{liveSnapshot.cookies.length}</div>
            </div>
            <div className="p-2.5 rounded-[2px] border border-[var(--border)]">
              <div className="text-slate-500">IndexedDB Databases</div>
              <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">{liveSnapshot.indexedDB.length}</div>
            </div>
            <div className="p-2.5 rounded-[2px] border border-[var(--border)]">
              <div className="text-slate-500">Cache Stores</div>
              <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">{liveSnapshot.cacheStorage.length}</div>
            </div>
            <div className="p-2.5 rounded-[2px] border border-[var(--border)]">
              <div className="text-slate-500">Service Workers</div>
              <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">
                {liveSnapshot.serviceWorkers.length}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Scraped Telemetry Tables */}
      <section className="border border-[var(--border)] rounded-[2px] bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-[var(--border)] bg-[var(--surface-deep)]/70 px-3 py-2 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                ['network', `HTTP Payloads (${scrapedNetwork.length})`],
                ['storage', `Storage & Workers (${storageChanges.length})`],
                ['messaging', `WebSockets & Messaging (${messagingRecords.length})`],
                ['logfile', 'External .txt Log File'],
              ] as Array<[ScrapeSubTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`px-3 py-1.5 rounded-[2px] text-xs font-semibold whitespace-nowrap transition-colors ${
                  subTab === key
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-[var(--ink-muted)] hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'network' && (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--surface-deep)] text-slate-500 border-b border-[var(--border)] sticky top-0">
                <tr>
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">Method</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">URL</th>
                  <th className="py-2 px-3">Scraped Payload Snippet</th>
                </tr>
              </thead>
              <tbody>
                {scrapedNetwork.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No scraped HTTP payloads yet. Navigate inside the built-in browser to record traffic.
                    </td>
                  </tr>
                ) : (
                  scrapedNetwork.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100 dark:border-slate-800/70 align-top">
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(item.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold">{item.method}</td>
                      <td className="py-2 px-3 font-mono tabular-nums">{item.status ?? '—'}</td>
                      <td className="py-2 px-3 font-mono break-all max-w-xs">{item.url}</td>
                      <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300 max-w-md truncate">
                        {item.bodySnippet || `${item.sizeBytes} bytes`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'storage' && (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--surface-deep)] text-slate-500 border-b border-[var(--border)] sticky top-0">
                <tr>
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">Store Type</th>
                  <th className="py-2 px-3">Operation</th>
                  <th className="py-2 px-3">Key / Scope</th>
                  <th className="py-2 px-3">Value / Detail</th>
                  <th className="py-2 px-3">URL</th>
                </tr>
              </thead>
              <tbody>
                {storageChanges.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No storage or worker mutations recorded yet. Open /sandbox/lab or click Scrape Storage Snapshot.
                    </td>
                  </tr>
                ) : (
                  storageChanges.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100 dark:border-slate-800/70 align-top">
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(item.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2 px-3 font-semibold text-[var(--accent)]">{item.storageType}</td>
                      <td className="py-2 px-3 font-mono">{item.operation}</td>
                      <td className="py-2 px-3 font-mono break-all max-w-[180px]">{item.key}</td>
                      <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300 max-w-xs break-all">
                        {item.newValue || item.oldValue || item.detail || '—'}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-500 break-all max-w-[200px]">{item.url}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'messaging' && (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--surface-deep)] text-slate-500 border-b border-[var(--border)] sticky top-0">
                <tr>
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">Transport</th>
                  <th className="py-2 px-3">Direction</th>
                  <th className="py-2 px-3">Endpoint / Origin</th>
                  <th className="py-2 px-3">Payload Frame</th>
                </tr>
              </thead>
              <tbody>
                {messagingRecords.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No WebSocket, postMessage, or BroadcastChannel frames captured yet.
                    </td>
                  </tr>
                ) : (
                  messagingRecords.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100 dark:border-slate-800/70 align-top">
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(item.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2 px-3 font-semibold">{item.transport}</td>
                      <td className="py-2 px-3 font-mono">{item.direction}</td>
                      <td className="py-2 px-3 font-mono break-all max-w-xs">{item.url}</td>
                      <td className="py-2 px-3 font-mono text-[var(--ink-muted)] break-all max-w-md">
                        {item.payload}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'logfile' && (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-mono text-slate-600 dark:text-slate-300">
                {logFileState ? `${logFileState.filePath} (${logFileState.sizeBytes} bytes)` : 'Loading log file...'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onFetchLogFile().then(setLogFileState)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] border border-[var(--border-strong)] text-xs font-medium whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Refresh</span>
                </button>
                <a
                  href="/api/scrape/log-file/download"
                  download
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download .txt</span>
                </a>
                <button
                  type="button"
                  onClick={() => void onClearScrapes(true).then(() => onFetchLogFile().then(setLogFileState))}
                  className="px-2.5 py-1.5 rounded-[2px] border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-medium whitespace-nowrap"
                >
                  Truncate File
                </button>
              </div>
            </div>
            <pre
              data-testid="external-log-tail"
              className="p-3 rounded-[2px] bg-slate-950 text-slate-200 font-mono text-xs overflow-auto max-h-80 whitespace-pre-wrap"
            >
              {logFileState?.content || 'External text log file is currently empty.'}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
};
