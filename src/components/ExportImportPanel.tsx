import React, { useState } from 'react';
import { Download, FileArchive, FileJson, FileTerminal, Upload } from 'lucide-react';
import type { ExportBundle } from '../shared/types';

interface ExportImportPanelProps {
  networkLogCount: number;
  savedSessionCount: number;
  onExport: (passphrase?: string) => Promise<ExportBundle>;
  onDownloadHar: (includeSavedSessions: boolean) => void;
  onDownloadPostman: () => void;
  onDownloadShellScript: () => void;
  onImport: (bundle: unknown, passphrase?: string) => Promise<void>;
}

export const ExportImportPanel: React.FC<ExportImportPanelProps> = ({
  networkLogCount,
  savedSessionCount,
  onExport,
  onDownloadHar,
  onDownloadPostman,
  onDownloadShellScript,
  onImport,
}) => {
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [importText, setImportText] = useState('');
  const [includeSessionsInHar, setIncludeSessionsInHar] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleDownloadExport = async (encrypted: boolean) => {
    try {
      const bundle = await onExport(encrypted ? exportPassphrase : undefined);
      const json = JSON.stringify(bundle, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = encrypted ? 'prismqa-encrypted-bundle.json' : 'prismqa-workspace-config.json';
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(encrypted ? 'Exported AES-256-GCM encrypted bundle.' : 'Exported workspace JSON configuration.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportText(text);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed = JSON.parse(importText);
      await onImport(parsed, importPassphrase || undefined);
      setStatusMsg('Configuration and profiles imported successfully.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Invalid JSON or passphrase');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b-2 border-[var(--border-strong)] pb-4">
        <h1 className="font-brand text-xl font-extrabold uppercase tracking-tight text-[var(--ink)]">
          Export & Import Configurations
        </h1>
        <p className="text-xs font-mono text-[var(--ink-muted)] mt-1">
          Port browser profiles, privacy rules, plugins, test suites, and HAR 1.2 network captures across environments.
        </p>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 border border-[var(--accent)] bg-[var(--accent-dim)] font-mono text-xs text-[var(--ink)]">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">Export Workspace Bundle</h2>
          <p className="text-xs text-[var(--ink-muted)]">
            Includes all browser profiles, saved sessions, custom headers, macro suites, and plugins.
          </p>
          <div>
            <label htmlFor="exp-pass" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Optional Encryption Passphrase (for encrypted bundle)
            </label>
            <input
              id="exp-pass"
              type="password"
              value={exportPassphrase}
              onChange={(e) => setExportPassphrase(e.target.value)}
              placeholder="Leave blank for plain JSON"
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 font-mono text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadExport(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-xs font-bold uppercase"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download Plain JSON</span>
            </button>
            <button
              type="button"
              disabled={!exportPassphrase.trim()}
              onClick={() => void handleDownloadExport(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-xs font-semibold uppercase disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download Encrypted JSON</span>
            </button>
          </div>
        </section>

        <section className="p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">
            Export Network & Sessions (HAR 1.2)
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            Exports captured HTTP requests, responses, headers, cookies, query strings, and timing data in standard HTTP
            Archive (HAR 1.2) JSON format compatible with Chrome DevTools and Charles/mitmproxy.
          </p>
          <div className="grid grid-cols-2 gap-3 font-mono text-xs">
            <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)]">
              <div className="text-[10px] uppercase text-[var(--ink-faint)]">Captured Requests</div>
              <div className="text-sm font-bold text-[var(--ink)] tabular-nums">{networkLogCount}</div>
            </div>
            <div className="p-2.5 border border-[var(--border)] bg-[var(--surface-deep)]">
              <div className="text-[10px] uppercase text-[var(--ink-faint)]">Saved Profile Sessions</div>
              <div className="text-sm font-bold text-[var(--ink)] tabular-nums">{savedSessionCount}</div>
            </div>
          </div>
          <label className="flex items-center gap-2 font-mono text-xs text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeSessionsInHar}
              onChange={(e) => setIncludeSessionsInHar(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Include saved profile session metadata & cookie counts as HAR pages</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onDownloadHar(includeSessionsInHar)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-xs font-bold uppercase"
            >
              <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download .HAR Archive</span>
            </button>
            <button
              type="button"
              data-testid="export-panel-postman-btn"
              disabled={networkLogCount === 0}
              onClick={onDownloadPostman}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs text-[var(--ink)] uppercase disabled:opacity-45"
            >
              <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Postman v2.1 (.json)</span>
            </button>
            <button
              type="button"
              data-testid="export-panel-shell-btn"
              disabled={networkLogCount === 0}
              onClick={onDownloadShellScript}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs text-[var(--ink)] uppercase disabled:opacity-45"
            >
              <FileTerminal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Replay Script (.sh)</span>
            </button>
            <a
              href={`/api/export/har?sessions=${includeSessionsInHar ? '1' : '0'}`}
              download="prismqa-session.har"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-xs text-[var(--ink)] uppercase"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Server Stream (.har)</span>
            </a>
          </div>
        </section>

        <section className="lg:col-span-2 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <h2 className="font-mono text-sm font-bold uppercase text-[var(--ink)]">Import Configuration</h2>
          <form onSubmit={handleImportSubmit} className="space-y-3">
            <div>
              <label htmlFor="imp-file" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Load JSON File
              </label>
              <input
                id="imp-file"
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleFilePick(e)}
                className="block w-full font-mono text-xs text-[var(--ink-muted)]"
              />
            </div>
            <div>
              <label htmlFor="imp-json" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Configuration JSON Payload
              </label>
              <textarea
                id="imp-json"
                rows={5}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='{"schemaVersion": 1, ...}'
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] p-2.5 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="imp-pass" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                Decryption Passphrase (if importing encrypted bundle)
              </label>
              <input
                id="imp-pass"
                type="password"
                value={importPassphrase}
                onChange={(e) => setImportPassphrase(e.target.value)}
                className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-2 font-mono text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={!importText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-xs font-bold uppercase disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Validate & Import</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
