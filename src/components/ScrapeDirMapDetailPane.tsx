import React from 'react';
import { ArrowRight, Download, Trash2 } from 'lucide-react';
import {
  ASSET_SOURCE_DISPLAY,
  formatDirMapBytes,
  type DirMapNode,
} from '../shared/scrapeDirMap';

interface ScrapeDirMapDetailPaneProps {
  selectedNode: DirMapNode;
  breadcrumbTrail: DirMapNode[];
  syntheticPreview: string | null;
  onSelectNode: (nodeId: string, expandFolder?: boolean) => void;
  onDeleteAsset: (assetId: string) => Promise<void>;
}

export const ScrapeDirMapDetailPane: React.FC<ScrapeDirMapDetailPaneProps> = ({
  selectedNode,
  breadcrumbTrail,
  syntheticPreview,
  onSelectNode,
  onDeleteAsset,
}) => {
  const sourceEntries = selectedNode.sourceBreakdown
    ? Object.entries(selectedNode.sourceBreakdown).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div
      data-testid="dirmap-detail-pane"
      className="lg:col-span-5 max-h-[32rem] overflow-auto p-4 bg-[var(--surface-deep)]/35 space-y-4 text-xs"
    >
      {/* Clickable Parent-Child Breadcrumb Trail */}
      <nav
        aria-label="Resource ancestry breadcrumb"
        data-testid="dirmap-breadcrumb"
        className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-[var(--ink-muted)]"
      >
        {breadcrumbTrail.map((crumb, idx) => {
          const isLast = idx === breadcrumbTrail.length - 1;
          return (
            <React.Fragment key={crumb.id}>
              {idx > 0 && <span aria-hidden="true">/</span>}
              {isLast ? (
                <span className="text-[var(--ink)] font-semibold break-all">
                  {crumb.name.replace(/\/$/, '')}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectNode(crumb.id, true)}
                  className="hover:text-[var(--accent)] hover:underline transition-colors break-all"
                >
                  {crumb.name.replace(/\/$/, '')}
                </button>
              )}
            </React.Fragment>
          );
        })}
      </nav>

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="text-[11px] text-[var(--ink-muted)]">
            {selectedNode.relationRole === 'parent-page'
              ? 'Parent Page Container'
              : selectedNode.kind === 'folder'
                ? 'Directory Summary'
                : selectedNode.kind === 'asset'
                  ? 'Child Resource Mapping'
                  : 'Combined Bundle File'}
          </div>
          <h3 className="font-mono font-bold text-sm text-[var(--ink)] break-words">
            {selectedNode.name}
          </h3>
          {selectedNode.path && selectedNode.path !== selectedNode.name && (
            <div className="font-mono text-[11px] text-[var(--ink-muted)] break-all">
              {selectedNode.kind === 'folder' && selectedNode.relationRole !== 'parent-page'
                ? `${selectedNode.path}/`
                : selectedNode.path}
            </div>
          )}
        </div>
        {selectedNode.asset && (
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={`/api/scrape/assets/${encodeURIComponent(selectedNode.asset.id)}/download`}
              download={selectedNode.asset.fileName}
              aria-label={`Download ${selectedNode.asset.fileName}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download</span>
            </a>
            <button
              type="button"
              aria-label={`Remove ${selectedNode.asset.fileName}`}
              onClick={() => {
                const idToDelete = selectedNode.asset!.id;
                onSelectNode('dir:root');
                void onDeleteAsset(idToDelete);
              }}
              className="p-1.5 rounded-[2px] border border-[var(--border-strong)] text-slate-500 hover:text-red-500"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Unboxed Key Metadata */}
      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums border-y border-[var(--border)] py-2">
        {selectedNode.kind === 'folder' ? (
          <>
            <span>
              {selectedNode.fileCount} {selectedNode.fileCount === 1 ? 'file' : 'files'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatDirMapBytes(selectedNode.sizeBytes)}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                selectedNode.includedInZip
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }
            >
              {selectedNode.includedInZip
                ? selectedNode.excludedCount > 0
                  ? `${selectedNode.fileCount - selectedNode.excludedCount} included, ${selectedNode.excludedCount} excluded`
                  : 'All included in ZIP'
                : 'Excluded from ZIP'}
            </span>
          </>
        ) : (
          <>
            <span>{formatDirMapBytes(selectedNode.sizeBytes)}</span>
            {selectedNode.asset && (
              <>
                <span aria-hidden="true">·</span>
                <span>{selectedNode.asset.mimeType}</span>
                <span aria-hidden="true">·</span>
                <span>{ASSET_SOURCE_DISPLAY[selectedNode.asset.source]}</span>
              </>
            )}
            {typeof selectedNode.recordCount === 'number' && !selectedNode.asset && (
              <>
                <span aria-hidden="true">·</span>
                <span>{selectedNode.recordCount} records</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={
                selectedNode.includedInZip
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }
            >
              {selectedNode.includedInZip ? 'Included in ZIP' : 'Excluded by ZIP options'}
            </span>
          </>
        )}
      </div>

      {/* How It Was Combined */}
      {(selectedNode.combineRule || selectedNode.description) && (
        <div className="space-y-1">
          <div className="text-[11px] font-semibold text-[var(--ink)]">How It Was Combined</div>
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            {selectedNode.combineRule || selectedNode.description}
          </p>
        </div>
      )}

      {/* Asset Combination Trace */}
      {selectedNode.asset && (
        <div className="space-y-2 border border-[var(--border)] bg-[var(--surface)] p-3 rounded-[2px]">
          <div className="text-[11px] font-semibold text-[var(--ink)]">Resource Path Mapping</div>
          <div className="space-y-1.5 font-mono text-[11px]">
            <div>
              <span className="text-[var(--ink-muted)]">Parent Page: </span>
              <span className="text-[var(--ink)] break-all">{selectedNode.asset.pageUrl || 'N/A'}</span>
            </div>
            <div className="flex items-start gap-1.5">
              <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <span className="text-[var(--ink-muted)]">Source URL: </span>
                <span className="text-[var(--ink)] break-all">{selectedNode.asset.url}</span>
              </div>
            </div>
            <div className="flex items-start gap-1.5">
              <ArrowRight
                className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <span className="text-[var(--ink-muted)]">ZIP Archive Path: </span>
                <span className="text-[var(--ink)] font-semibold break-all">
                  {selectedNode.asset.archivePath}
                </span>
              </div>
            </div>
            <div>
              <span className="text-[var(--ink-muted)]">SHA-256: </span>
              <span className="text-[var(--ink-muted)] break-all">{selectedNode.asset.sha256}</span>
            </div>
          </div>
        </div>
      )}

      {/* Folder Source Breakdown */}
      {selectedNode.kind === 'folder' && sourceEntries.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-[var(--ink)]">Combined Sources in This Directory</div>
          <div className="space-y-1.5">
            {sourceEntries.map(([sourceLabel, count]) => {
              const pct = selectedNode.fileCount > 0 ? Math.round((count / selectedNode.fileCount) * 100) : 0;
              return (
                <div key={sourceLabel} className="space-y-0.5">
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-[var(--ink)]">{sourceLabel}</span>
                    <span className="text-[var(--ink-muted)]">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1 bg-[var(--border)] overflow-hidden rounded-[1px]">
                    <div className="h-full bg-[var(--accent)]" style={{ width: `${Math.max(4, pct)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Direct Children Quick Navigation */}
      {selectedNode.kind === 'folder' && selectedNode.children && selectedNode.children.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--ink)]">
            Direct Child Entries ({selectedNode.children.length})
          </div>
          <div className="border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)] max-h-40 overflow-auto">
            {selectedNode.children.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => onSelectNode(child.id, child.kind === 'folder')}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-[var(--surface-deep)]/60 transition-colors"
              >
                <span className="font-mono truncate text-[var(--ink)]">
                  {child.kind === 'folder' && child.relationRole !== 'parent-page'
                    ? `${child.name}/`
                    : child.name}
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)] shrink-0 tabular-nums">
                  {child.kind === 'folder' ? `${child.fileCount} files` : formatDirMapBytes(child.sizeBytes)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Asset Content Preview */}
      {selectedNode.asset && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--ink)]">Content Preview</div>
          {selectedNode.asset.previewDataUrl ? (
            <div className="p-2.5 border border-[var(--border)] bg-slate-950/20 inline-block">
              <img
                src={selectedNode.asset.previewDataUrl}
                alt={selectedNode.asset.fileName}
                referrerPolicy="no-referrer"
                className="max-h-44 max-w-full object-contain"
              />
            </div>
          ) : selectedNode.asset.previewText ? (
            <pre className="p-2.5 rounded-[2px] bg-slate-950 text-slate-200 font-mono text-[11px] overflow-auto max-h-48 whitespace-pre-wrap break-all">
              {selectedNode.asset.previewText}
            </pre>
          ) : (
            <div className="p-2.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]">
              Binary asset ({formatDirMapBytes(selectedNode.asset.sizeBytes)}). Use Download or Export All as ZIP to inspect raw bytes.
            </div>
          )}
        </div>
      )}

      {/* Synthetic Bundle File Preview */}
      {syntheticPreview && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--ink)]">Combined File Preview</div>
          <pre className="p-2.5 rounded-[2px] bg-slate-950 text-slate-200 font-mono text-[11px] overflow-auto max-h-48 whitespace-pre-wrap break-all">
            {syntheticPreview}
          </pre>
        </div>
      )}
    </div>
  );
};
