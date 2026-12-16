import React from 'react';
import { Download, RefreshCw } from 'lucide-react';
import type {
  MessagingRecord,
  ScrapedNetworkRecord,
  StorageChangeRecord,
} from '../shared/types';

export interface ScrapeLogFileState {
  fileName: string;
  filePath: string;
  content: string;
  sizeBytes: number;
}

interface ScraperTelemetryTabsProps {
  activeTab: 'network' | 'storage' | 'messaging' | 'logfile';
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  logFileState: ScrapeLogFileState | null;
  onRefreshLogFile: () => Promise<void>;
  onTruncateLogFile: () => Promise<void>;
}

export const ScraperTelemetryTabs: React.FC<ScraperTelemetryTabsProps> = ({
  activeTab,
  scrapedNetwork,
  storageChanges,
  messagingRecords,
  logFileState,
  onRefreshLogFile,
  onTruncateLogFile,
}) => {
  if (activeTab === 'network') {
    return (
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
    );
  }

  if (activeTab === 'storage') {
    return (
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
    );
  }

  if (activeTab === 'messaging') {
    return (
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
    );
  }

  return (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="font-mono text-slate-600 dark:text-slate-300">
          {logFileState ? `${logFileState.filePath} (${logFileState.sizeBytes} bytes)` : 'Loading log file...'}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onRefreshLogFile()}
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
            onClick={() => void onTruncateLogFile()}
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
  );
};
