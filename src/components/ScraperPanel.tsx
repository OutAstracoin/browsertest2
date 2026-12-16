import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  Download,
  FolderArchive,
  FolderTree,
  Layers,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { ScrapeDirectoryMap } from './ScrapeDirectoryMap';
import { SCRAPE_CATEGORY_LABELS, ScrapedAssetsTab } from './ScrapedAssetsTab';
import { ScraperTelemetryTabs, type ScrapeLogFileState } from './ScraperTelemetryTabs';
import {
  ALL_ASSET_CATEGORIES,
  formatMaxAssetSizeMb,
  HARD_MAX_ASSET_SIZE_MB,
  normalizeScrapeConfig,
  parseMaxAssetSizeMbToKb,
} from '../shared/scrapeAssets';
import type {
  MessagingRecord,
  ScrapeConfig,
  ScrapedAssetCategory,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  ScrapeZipExportOptions,
  StorageChangeRecord,
  UrlFilterRule,
} from '../shared/types';
import { formatBytes } from '../utils/format';

interface ScraperPanelProps {
  scrapeConfig: ScrapeConfig;
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  scrapedAssets: ScrapedAssetRecord[];
  scriptEventsCount: number;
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
  onScrapeAssets: () => Promise<{
    pageUrl: string;
    capturedCount: number;
    skippedCount: number;
    scrapedAssets: ScrapedAssetRecord[];
    logFile: { fileName: string; filePath: string; content: string; sizeBytes: number };
  }>;
  onDeleteAsset: (id: string) => Promise<void>;
  onExportZip: (options: ScrapeZipExportOptions) => Promise<void>;
  onFetchLogFile: () => Promise<{ fileName: string; filePath: string; content: string; sizeBytes: number }>;
  onClearScrapes: (
    clearFile: boolean,
    target?: 'network' | 'storage' | 'messaging' | 'scripts' | 'assets' | 'all',
  ) => Promise<void>;
}

type ScrapeSubTab = 'assets' | 'dirmap' | 'network' | 'storage' | 'messaging' | 'logfile';

export const ScraperPanel: React.FC<ScraperPanelProps> = ({
  scrapeConfig,
  scrapedNetwork,
  storageChanges,
  messagingRecords,
  scrapedAssets,
  scriptEventsCount,
  onSaveConfig,
  onCollectSnapshot,
  onScrapeAssets,
  onDeleteAsset,
  onExportZip,
  onFetchLogFile,
  onClearScrapes,
}) => {
  const [draft, setDraft] = useState<ScrapeConfig>(() => normalizeScrapeConfig(scrapeConfig));
  const [maxAssetMbInput, setMaxAssetMbInput] = useState<string>(() =>
    formatMaxAssetSizeMb(normalizeScrapeConfig(scrapeConfig).maxAssetSizeKb),
  );
  const [maxAssetMbError, setMaxAssetMbError] = useState<string | null>(null);
  const [newFilterPattern, setNewFilterPattern] = useState('');
  const [newFilterNote, setNewFilterNote] = useState('');
  const [subTab, setSubTab] = useState<ScrapeSubTab>('assets');
  const [actionError, setActionError] = useState<string | null>(null);

  const [zipOptions, setZipOptions] = useState<ScrapeZipExportOptions>({
    includeAssets: true,
    includeNetwork: true,
    includeStorage: true,
    includeMessaging: true,
    includeScripts: true,
    includeLogFile: true,
  });

  const [logFileState, setLogFileState] = useState<ScrapeLogFileState | null>(null);

  const [liveSnapshot, setLiveSnapshot] = useState<{
    url: string;
    localStorage: Record<string, string>;
    sessionStorage: Record<string, string>;
    indexedDB: string[];
    cacheStorage: string[];
    serviceWorkers: string[];
    cookies: Array<{ name: string; value: string }>;
  } | null>(null);

  const [lastAssetScrape, setLastAssetScrape] = useState<{
    pageUrl: string;
    capturedCount: number;
    skippedCount: number;
  } | null>(null);

  const [busySnapshot, setBusySnapshot] = useState(false);
  const [busyAssets, setBusyAssets] = useState(false);
  const [busyZip, setBusyZip] = useState(false);

  const tabsSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const norm = normalizeScrapeConfig(scrapeConfig);
    setDraft(norm);
    setMaxAssetMbInput(formatMaxAssetSizeMb(norm.maxAssetSizeKb));
    setMaxAssetMbError(null);
  }, [scrapeConfig]);

  useEffect(() => {
    if (subTab === 'logfile' || subTab === 'dirmap') {
      void onFetchLogFile().then(setLogFileState).catch(() => {});
    }
  }, [subTab, onFetchLogFile]);

  const combinedBundleEntryCount = useMemo(() => {
    let count = 2; // manifest.json + README.txt
    if (zipOptions.includeAssets) count += scrapedAssets.length + 1; // assets + data/assets-index.json
    if (zipOptions.includeNetwork) count += 1;
    if (zipOptions.includeStorage) count += 1;
    if (zipOptions.includeMessaging) count += 1;
    if (zipOptions.includeScripts) count += 1;
    if (zipOptions.includeLogFile) count += 1;
    return count;
  }, [scrapedAssets.length, zipOptions]);

  const handleOpenDirectoryMap = () => {
    setSubTab('dirmap');
    tabsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const totalAssetBytes = useMemo(
    () => scrapedAssets.reduce((sum, asset) => sum + asset.sizeBytes, 0),
    [scrapedAssets],
  );

  const activeAssetCategories = draft.assetCategories ?? [...ALL_ASSET_CATEGORIES];

  const handleSave = async (nextCfg: ScrapeConfig) => {
    const normalized = normalizeScrapeConfig(nextCfg);
    setDraft(normalized);
    setActionError(null);
    try {
      await onSaveConfig(normalized);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save scrape configuration.');
    }
  };

  const handleToggleAssetCategory = async (category: ScrapedAssetCategory) => {
    const exists = activeAssetCategories.includes(category);
    const nextCategories = exists
      ? activeAssetCategories.filter((c) => c !== category)
      : [...activeAssetCategories, category];
    await handleSave({
      ...draft,
      assetCategories: nextCategories,
    });
  };

  const handleApplyMaxAssetMb = async (rawValue: string | number = maxAssetMbInput) => {
    const parsed = parseMaxAssetSizeMbToKb(rawValue);
    if (!parsed.valid || !parsed.kb) {
      setMaxAssetMbError(parsed.error || 'Enter a valid size in MB.');
      return;
    }
    setMaxAssetMbError(null);
    setMaxAssetMbInput(formatMaxAssetSizeMb(parsed.kb));
    await handleSave({
      ...draft,
      maxAssetSizeKb: parsed.kb,
    });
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
    setBusySnapshot(true);
    setActionError(null);
    try {
      const res = await onCollectSnapshot();
      setLiveSnapshot(res.snapshot);
      setLogFileState(res.logFile);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to capture storage snapshot.');
    } finally {
      setBusySnapshot(false);
    }
  };

  const handleTriggerAssetScrape = async () => {
    setBusyAssets(true);
    setActionError(null);
    try {
      const res = await onScrapeAssets();
      setLastAssetScrape({
        pageUrl: res.pageUrl,
        capturedCount: res.capturedCount,
        skippedCount: res.skippedCount,
      });
      setLogFileState(res.logFile);
      setSubTab((prev) => (prev === 'dirmap' ? 'dirmap' : 'assets'));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to scrape page assets and resources.');
    } finally {
      setBusyAssets(false);
    }
  };

  const handleTriggerZipExport = async () => {
    setBusyZip(true);
    setActionError(null);
    try {
      await onExportZip(zipOptions);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to generate ZIP archive.');
    } finally {
      setBusyZip(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border)] pb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink)]">Data, Assets & Storage Scraper</h1>
          <p className="text-sm text-[var(--ink-muted)]">
            Capture page assets & resources (HTML, CSS, JS, images, fonts, media), HTTP payloads, storage, and WebSocket traffic — and export the full scrape bundle as a ZIP archive.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAssets}
            data-testid="scrape-assets-btn"
            onClick={() => void handleTriggerAssetScrape()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--accent-ink)] text-xs font-semibold whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busyAssets ? 'Scraping Assets...' : 'Scrape Page Assets'}</span>
          </button>
          <button
            type="button"
            disabled={busySnapshot}
            data-testid="scrape-snapshot-btn"
            onClick={() => void handleTriggerSnapshot()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busySnapshot ? 'Capturing...' : 'Scrape Storage Snapshot'}</span>
          </button>
          <button
            type="button"
            disabled={busyZip}
            data-testid="export-scrape-zip-btn"
            onClick={() => void handleTriggerZipExport()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
          >
            <FolderArchive className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busyZip ? 'Building ZIP...' : 'Export All as ZIP'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onClearScrapes(false, 'all')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] text-xs font-medium whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear Buffers</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-2.5 border border-red-400 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs"
        >
          <span>{actionError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setActionError(null)}
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Config & URL Exclusion Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 p-5 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--ink)]">Capture & Asset Settings</h2>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <label className="flex items-center gap-2 p-2.5 rounded-[2px] border border-[var(--border)] cursor-pointer sm:col-span-2 bg-[var(--surface-deep)]/40">
              <input
                type="checkbox"
                data-testid="toggle-capture-assets"
                checked={draft.captureAssets ?? true}
                onChange={(e) => void handleSave({ ...draft, captureAssets: e.target.checked })}
              />
              <span className="font-semibold text-[var(--ink)]">
                Auto-Capture Page Assets & Resources (HTML, CSS, JS, Images, Fonts, Media)
              </span>
            </label>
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

          <div className="space-y-2.5 border-t border-[var(--border)] pt-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[var(--ink)]">Asset Types to Capture</span>
              <span className="text-[11px] font-mono text-[var(--ink-muted)] tabular-nums">
                Active limit: {formatMaxAssetSizeMb(draft.maxAssetSizeKb)} MB / asset
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_ASSET_CATEGORIES.map((category) => {
                const enabled = activeAssetCategories.includes(category);
                return (
                  <button
                    key={category}
                    type="button"
                    data-testid={`asset-cat-toggle-${category}`}
                    onClick={() => void handleToggleAssetCategory(category)}
                    className={`px-2.5 py-1 rounded-[2px] text-[11px] font-medium border transition-colors ${
                      enabled
                        ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--ink)] font-semibold'
                        : 'border-[var(--border)] text-[var(--ink-muted)] opacity-60'
                    }`}
                  >
                    {SCRAPE_CATEGORY_LABELS[category]}
                  </button>
                );
              })}
            </div>

            <div className="pt-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="scrape-max-asset-mb" className="text-xs font-medium text-[var(--ink)]">
                  Max per asset (MB)
                </label>
                <div className="flex flex-wrap items-center gap-1">
                  {[0.5, 2, 10, 50].map((presetMb) => {
                    const isActive = Math.round(presetMb * 1024) === (draft.maxAssetSizeKb ?? 2048);
                    return (
                      <button
                        key={presetMb}
                        type="button"
                        data-testid={`preset-max-mb-${presetMb}`}
                        onClick={() => void handleApplyMaxAssetMb(presetMb)}
                        className={`px-2 py-0.5 rounded-[2px] border font-mono text-[10px] tabular-nums transition-colors ${
                          isActive
                            ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--ink)] font-semibold'
                            : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {presetMb} MB
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    id="scrape-max-asset-mb"
                    data-testid="scrape-max-asset-mb-input"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.02"
                    max={HARD_MAX_ASSET_SIZE_MB}
                    value={maxAssetMbInput}
                    onChange={(e) => {
                      setMaxAssetMbInput(e.target.value);
                      if (maxAssetMbError) setMaxAssetMbError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleApplyMaxAssetMb();
                      }
                    }}
                    placeholder="e.g. 15"
                    className="w-full rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] text-[var(--ink)] px-3 py-1.5 pr-11 text-xs font-mono tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-[var(--ink-muted)]">
                    MB
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="apply-max-asset-mb-btn"
                  onClick={() => void handleApplyMaxAssetMb()}
                  className="px-3.5 py-1.5 rounded-[2px] bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold whitespace-nowrap"
                >
                  Apply Limit
                </button>
              </div>
              {maxAssetMbError ? (
                <p data-testid="scrape-max-asset-mb-error" className="text-[11px] text-red-500 font-mono">
                  {maxAssetMbError}
                </p>
              ) : (
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Enter any custom size from 0.02 MB up to {HARD_MAX_ASSET_SIZE_MB} MB (decimals like 2.5 supported).
                </p>
              )}
            </div>
          </div>

          <div className="flex items-end gap-2 border-t border-[var(--border)] pt-3">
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
              Skip scraping page assets, HTTP payloads, storage changes, and WebSocket traffic matching enabled domains or URL patterns (e.g. example.com or *.analytics.net).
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

          <div className="space-y-1.5 max-h-56 overflow-auto">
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

      {/* Save Whole Scrape Data as ZIP */}
      <section
        data-testid="zip-export-section"
        className="p-4 border-2 border-[var(--border-strong)] bg-[var(--surface)] space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">Save Whole Scrape Data as ZIP Archive</h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Packages manifest.json, captured assets/ files, structured JSON datasets (with auth headers redacted), and the session log into one downloadable .zip archive.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="open-dirmap-from-zip-btn"
              onClick={handleOpenDirectoryMap}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] text-[var(--ink)] text-xs font-semibold whitespace-nowrap"
            >
              <FolderTree className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View Dir Map ({combinedBundleEntryCount})</span>
            </button>
            <button
              type="button"
              disabled={busyZip}
              data-testid="download-zip-bundle-btn"
              onClick={() => void handleTriggerZipExport()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[2px] bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{busyZip ? 'Generating Archive...' : 'Download Complete Scrape (.zip)'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
          <label className="flex items-center gap-2 px-2.5 py-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={zipOptions.includeAssets}
              onChange={(e) => setZipOptions((prev) => ({ ...prev, includeAssets: e.target.checked }))}
            />
            <span className="truncate">
              Assets ({scrapedAssets.length} · {formatBytes(totalAssetBytes)})
            </span>
          </label>
          <label className="flex items-center gap-2 px-2.5 py-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={zipOptions.includeNetwork}
              onChange={(e) => setZipOptions((prev) => ({ ...prev, includeNetwork: e.target.checked }))}
            />
            <span className="truncate">HTTP ({scrapedNetwork.length})</span>
          </label>
          <label className="flex items-center gap-2 px-2.5 py-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={zipOptions.includeStorage}
              onChange={(e) => setZipOptions((prev) => ({ ...prev, includeStorage: e.target.checked }))}
            />
            <span className="truncate">Storage ({storageChanges.length})</span>
          </label>
          <label className="flex items-center gap-2 px-2.5 py-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={zipOptions.includeMessaging}
              onChange={(e) => setZipOptions((prev) => ({ ...prev, includeMessaging: e.target.checked }))}
            />
            <span className="truncate">Messaging ({messagingRecords.length})</span>
          </label>
          <label className="flex items-center gap-2 px-2.5 py-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={zipOptions.includeScripts}
              onChange={(e) => setZipOptions((prev) => ({ ...prev, includeScripts: e.target.checked }))}
            />
            <span className="truncate">Scripts ({scriptEventsCount})</span>
          </label>
          <label className="flex items-center gap-2 px-2.5 py-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={zipOptions.includeLogFile}
              onChange={(e) => setZipOptions((prev) => ({ ...prev, includeLogFile: e.target.checked }))}
            />
            <span className="truncate">Session .txt Log</span>
          </label>
        </div>
      </section>

      {lastAssetScrape && (
        <section
          data-testid="last-asset-scrape-summary"
          className="px-4 py-3 border border-[var(--border-strong)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div>
            <span className="font-bold text-[var(--ink)]">Last On-Demand Page Asset Scrape:</span>{' '}
            <span className="font-mono text-[var(--ink-muted)] break-all">{lastAssetScrape.pageUrl}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              Captured: {lastAssetScrape.capturedCount}
            </span>
            <span className="text-slate-500">Skipped: {lastAssetScrape.skippedCount}</span>
            <span className="text-[var(--ink)] font-semibold">
              Buffered Total: {scrapedAssets.length} ({formatBytes(totalAssetBytes)})
            </span>
            <button
              type="button"
              onClick={handleOpenDirectoryMap}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface-deep)] hover:border-[var(--accent)] text-[var(--ink)] font-sans text-xs font-semibold whitespace-nowrap"
            >
              <FolderTree className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Inspect Dir Map</span>
            </button>
          </div>
        </section>
      )}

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

      {/* Scraped Telemetry, Directory Map & Assets Tables */}
      <section
        ref={tabsSectionRef}
        className="border border-[var(--border)] rounded-[2px] bg-white dark:bg-slate-900 overflow-hidden"
      >
        <div className="border-b border-[var(--border)] bg-[var(--surface-deep)]/70 px-3 py-2 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                ['assets', `Assets & Resources (${scrapedAssets.length})`],
                ['dirmap', `Directory Map (${combinedBundleEntryCount})`],
                ['network', `HTTP Payloads (${scrapedNetwork.length})`],
                ['storage', `Storage & Workers (${storageChanges.length})`],
                ['messaging', `WebSockets & Messaging (${messagingRecords.length})`],
                ['logfile', 'External .txt Log File'],
              ] as Array<[ScrapeSubTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                data-testid={`scrape-tab-${key}`}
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

        {subTab === 'dirmap' && (
          <ScrapeDirectoryMap
            scrapedAssets={scrapedAssets}
            scrapedNetwork={scrapedNetwork}
            storageChanges={storageChanges}
            messagingRecords={messagingRecords}
            scriptEventsCount={scriptEventsCount}
            logFileName={draft.logFileName}
            logFileContent={logFileState?.content}
            logFileSizeBytes={logFileState?.sizeBytes ?? 0}
            zipOptions={zipOptions}
            onDeleteAsset={onDeleteAsset}
            onScrapeAssets={handleTriggerAssetScrape}
            busyAssets={busyAssets}
          />
        )}

        {subTab === 'assets' && (
          <ScrapedAssetsTab
            scrapedAssets={scrapedAssets}
            onDeleteAsset={onDeleteAsset}
            onClearAssets={() => onClearScrapes(false, 'assets')}
          />
        )}

        {(subTab === 'network' || subTab === 'storage' || subTab === 'messaging' || subTab === 'logfile') && (
          <ScraperTelemetryTabs
            activeTab={subTab}
            scrapedNetwork={scrapedNetwork}
            storageChanges={storageChanges}
            messagingRecords={messagingRecords}
            logFileState={logFileState}
            onRefreshLogFile={async () => {
              const latest = await onFetchLogFile();
              setLogFileState(latest);
            }}
            onTruncateLogFile={async () => {
              await onClearScrapes(true, 'all');
              const latest = await onFetchLogFile();
              setLogFileState(latest);
            }}
          />
        )}
      </section>
    </div>
  );
};
