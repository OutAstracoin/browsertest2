import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  Download,
  Eye,
  FileCode2,
  FolderArchive,
  FolderTree,
  Image as ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ScrapeDirectoryMap } from './ScrapeDirectoryMap';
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

const CATEGORY_LABELS: Record<ScrapedAssetCategory, string> = {
  document: 'HTML / Docs',
  stylesheet: 'CSS',
  script: 'Scripts',
  image: 'Images',
  font: 'Fonts',
  media: 'Media',
  data: 'JSON / Data',
  other: 'Other',
};

const SOURCE_LABELS: Record<ScrapedAssetRecord['source'], string> = {
  'cdp-network': 'Live Network',
  'cdp-resource-tree': 'Resource Tree',
  'dom-snapshot': 'DOM Snapshot',
  'dom-inline': 'Inline DOM',
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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
  const [assetCategoryFilter, setAssetCategoryFilter] = useState<ScrapedAssetCategory | 'all'>('all');
  const [assetSearch, setAssetSearch] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [zipOptions, setZipOptions] = useState<ScrapeZipExportOptions>({
    includeAssets: true,
    includeNetwork: true,
    includeStorage: true,
    includeMessaging: true,
    includeScripts: true,
    includeLogFile: true,
  });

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

  const categoryCounts = useMemo(() => {
    const counts: Record<ScrapedAssetCategory, number> = {
      document: 0,
      stylesheet: 0,
      script: 0,
      image: 0,
      font: 0,
      media: 0,
      data: 0,
      other: 0,
    };
    for (const asset of scrapedAssets) {
      counts[asset.category] = (counts[asset.category] || 0) + 1;
    }
    return counts;
  }, [scrapedAssets]);

  const filteredAssets = useMemo(() => {
    const query = assetSearch.trim().toLowerCase();
    return scrapedAssets.filter((asset) => {
      if (assetCategoryFilter !== 'all' && asset.category !== assetCategoryFilter) {
        return false;
      }
      if (!query) return true;
      return (
        asset.url.toLowerCase().includes(query) ||
        asset.archivePath.toLowerCase().includes(query) ||
        asset.fileName.toLowerCase().includes(query) ||
        asset.mimeType.toLowerCase().includes(query)
      );
    });
  }, [scrapedAssets, assetCategoryFilter, assetSearch]);

  const selectedAsset = useMemo(
    () => scrapedAssets.find((item) => item.id === selectedAssetId) || null,
    [scrapedAssets, selectedAssetId],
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
                    {CATEGORY_LABELS[category]}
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
          <div className="divide-y divide-[var(--border)]">
            <div className="p-3 bg-[var(--surface-deep)]/40 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAssetCategoryFilter('all')}
                  className={`px-2.5 py-1 rounded-[2px] text-[11px] font-semibold transition-colors ${
                    assetCategoryFilter === 'all'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  All ({scrapedAssets.length})
                </button>
                {ALL_ASSET_CATEGORIES.map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setAssetCategoryFilter(category)}
                    className={`px-2.5 py-1 rounded-[2px] text-[11px] font-medium transition-colors ${
                      assetCategoryFilter === category
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                        : 'border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {CATEGORY_LABELS[category]} ({categoryCounts[category]})
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    data-testid="asset-search-input"
                    aria-label="Filter scraped assets"
                    placeholder="Filter URL, file, MIME..."
                    value={assetSearch}
                    onChange={(e) => setAssetSearch(e.target.value)}
                    className="pl-8 pr-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] text-xs w-52"
                  />
                </div>
                {scrapedAssets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAssetId(null);
                      void onClearScrapes(false, 'assets');
                    }}
                    className="px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] text-xs text-[var(--ink-muted)] hover:text-red-500 whitespace-nowrap"
                  >
                    Clear Assets
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--surface-deep)] text-slate-500 border-b border-[var(--border)] sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Archive Path / URL</th>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3">MIME Type</th>
                    <th className="py-2 px-3">Source</th>
                    <th className="py-2 px-3 text-right">Size</th>
                    <th className="py-2 px-3">SHA-256</th>
                    <th className="py-2 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAssets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        {scrapedAssets.length === 0
                          ? 'No page assets captured yet. Navigate inside the built-in browser or click "Scrape Page Assets" to capture HTML, CSS, JS, images, fonts, and inline resources.'
                          : 'No assets match the current category or search filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredAssets.map((asset) => {
                      const isSelected = asset.id === selectedAssetId;
                      return (
                        <tr
                          key={asset.id}
                          data-testid="scraped-asset-row"
                          className={`border-b border-slate-100 dark:border-slate-800/70 align-top transition-colors ${
                            isSelected ? 'bg-[var(--accent)]/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2 px-3 max-w-xs">
                            <button
                              type="button"
                              onClick={() => setSelectedAssetId(isSelected ? null : asset.id)}
                              className="text-left group block w-full"
                            >
                              <div className="font-mono font-semibold text-[var(--ink)] group-hover:text-[var(--accent)] truncate">
                                {asset.archivePath}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 truncate">{asset.url}</div>
                            </button>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)]">
                              {asset.category === 'image' ? (
                                <ImageIcon className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                              ) : (
                                <FileCode2 className="w-3 h-3 text-blue-500" aria-hidden="true" />
                              )}
                              {CATEGORY_LABELS[asset.category]}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {asset.mimeType}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-[var(--ink-muted)]">
                            {SOURCE_LABELS[asset.source]}
                          </td>
                          <td className="py-2 px-3 font-mono text-right whitespace-nowrap tabular-nums">
                            {formatBytes(asset.sizeBytes)}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {asset.sha256.slice(0, 12)}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="Inspect asset preview"
                                aria-label={`Inspect ${asset.fileName}`}
                                onClick={() => setSelectedAssetId(isSelected ? null : asset.id)}
                                className={`p-1 rounded-[2px] border ${
                                  isSelected
                                    ? 'border-[var(--accent)] text-[var(--accent)]'
                                    : 'border-[var(--border)] text-slate-500 hover:text-[var(--ink)]'
                                }`}
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <a
                                href={`/api/scrape/assets/${encodeURIComponent(asset.id)}/download`}
                                download={asset.fileName}
                                title={`Download ${asset.fileName}`}
                                aria-label={`Download ${asset.fileName}`}
                                className="p-1 rounded-[2px] border border-[var(--border)] text-slate-500 hover:text-emerald-600"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                              <button
                                type="button"
                                title="Remove asset"
                                aria-label={`Delete ${asset.fileName}`}
                                onClick={() => {
                                  if (isSelected) setSelectedAssetId(null);
                                  void onDeleteAsset(asset.id);
                                }}
                                className="p-1 rounded-[2px] border border-[var(--border)] text-slate-500 hover:text-red-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {selectedAsset && (
              <div
                data-testid="asset-preview-pane"
                className="p-4 bg-[var(--surface-deep)]/60 space-y-3 border-t border-[var(--border-strong)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-[var(--ink)] break-all">{selectedAsset.archivePath}</div>
                    <div className="font-mono text-[11px] text-[var(--ink-muted)] break-all">{selectedAsset.url}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`/api/scrape/assets/${encodeURIComponent(selectedAsset.id)}/download`}
                      download={selectedAsset.fileName}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Download File</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setSelectedAssetId(null)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-[var(--border-strong)] text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Close</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 text-[11px] font-mono text-[var(--ink-muted)]">
                  <span>MIME: {selectedAsset.mimeType}</span>
                  <span>Size: {formatBytes(selectedAsset.sizeBytes)}</span>
                  <span>Source: {SOURCE_LABELS[selectedAsset.source]}</span>
                  <span>SHA-256: {selectedAsset.sha256}</span>
                </div>

                {selectedAsset.previewDataUrl ? (
                  <div className="p-3 border border-[var(--border)] bg-slate-950/20 inline-block">
                    <img
                      src={selectedAsset.previewDataUrl}
                      alt={selectedAsset.fileName}
                      className="max-h-56 max-w-full object-contain"
                    />
                  </div>
                ) : selectedAsset.previewText ? (
                  <pre className="p-3 rounded-[2px] bg-slate-950 text-slate-200 font-mono text-xs overflow-auto max-h-64 whitespace-pre-wrap break-all">
                    {selectedAsset.previewText}
                  </pre>
                ) : (
                  <div className="p-3 rounded-[2px] border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--ink-muted)]">
                    Binary asset ({formatBytes(selectedAsset.sizeBytes)}). Use Download File or Export All as ZIP to inspect the full binary content.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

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
                  onClick={() => void onClearScrapes(true, 'all').then(() => onFetchLogFile().then(setLogFileState))}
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
