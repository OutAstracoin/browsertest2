import React, { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ALL_ASSET_CATEGORIES } from '../shared/scrapeAssets';
import type { ScrapedAssetCategory, ScrapedAssetRecord } from '../shared/types';
import { formatBytes } from '../utils/format';

export const SCRAPE_CATEGORY_LABELS: Record<ScrapedAssetCategory, string> = {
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

interface ScrapedAssetsTabProps {
  scrapedAssets: ScrapedAssetRecord[];
  onDeleteAsset: (id: string) => Promise<void>;
  onClearAssets: () => Promise<void>;
}

export const ScrapedAssetsTab: React.FC<ScrapedAssetsTabProps> = ({
  scrapedAssets,
  onDeleteAsset,
  onClearAssets,
}) => {
  const [assetCategoryFilter, setAssetCategoryFilter] = useState<ScrapedAssetCategory | 'all'>('all');
  const [assetSearch, setAssetSearch] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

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

  return (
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
              {SCRAPE_CATEGORY_LABELS[category]} ({categoryCounts[category]})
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
                void onClearAssets();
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
                        {SCRAPE_CATEGORY_LABELS[asset.category]}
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
  );
};
