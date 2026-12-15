import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  FolderTree,
  Globe,
  Image as ImageIcon,
  Layers,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  ASSET_SOURCE_DISPLAY,
  buildDirMapJsonReport,
  buildDirMapTextReport,
  buildScrapeDirectoryMap,
  collectFolderIdsUpToDepth,
  findDirMapNodeById,
  formatDirMapBytes,
  getDirMapBreadcrumb,
  renderAsciiDirTree,
  type DirMapNode,
  type DirMapViewMode,
} from '../shared/scrapeDirMap';
import type {
  MessagingRecord,
  ScrapeZipExportOptions,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  StorageChangeRecord,
} from '../shared/types';

interface ScrapeDirectoryMapProps {
  scrapedAssets: ScrapedAssetRecord[];
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  scriptEventsCount: number;
  logFileName: string;
  logFileContent?: string;
  logFileSizeBytes?: number;
  zipOptions: ScrapeZipExportOptions;
  onDeleteAsset: (id: string) => Promise<void>;
  onScrapeAssets: () => Promise<void>;
  busyAssets: boolean;
}

function renderNodeIcon(node: DirMapNode, isExpanded: boolean) {
  if (node.kind === 'folder') {
    if (node.relationRole === 'parent-page') {
      return <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />;
    }
    return isExpanded ? (
      <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
    ) : (
      <Folder className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
    );
  }
  if (node.kind === 'bundle-meta') {
    return <Archive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />;
  }
  if (node.kind === 'bundle-dataset') {
    return <FileJson className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />;
  }
  if (node.kind === 'bundle-log') {
    return <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />;
  }
  if (node.asset?.category === 'image') {
    return <ImageIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />;
  }
  if (node.asset?.category === 'data') {
    return <FileJson className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />;
  }
  return <FileCode2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />;
}

function triggerClientFileDownload(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ScrapeDirectoryMap: React.FC<ScrapeDirectoryMapProps> = ({
  scrapedAssets,
  scrapedNetwork,
  storageChanges,
  messagingRecords,
  scriptEventsCount,
  logFileName,
  logFileContent,
  logFileSizeBytes = 0,
  zipOptions,
  onDeleteAsset,
  onScrapeAssets,
  busyAssets,
}) => {
  const [viewMode, setViewMode] = useState<DirMapViewMode>('archive');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAscii, setShowAscii] = useState(false);
  const [copiedAscii, setCopiedAscii] = useState(false);
  const [exportedKind, setExportedKind] = useState<'json' | 'txt' | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('dir:root');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(['dir:root', 'dir:assets', 'dir:data', 'dir:logs']),
  );

  const dirMap = useMemo(
    () =>
      buildScrapeDirectoryMap({
        scrapedAssets,
        scrapedNetwork,
        storageChanges,
        messagingRecords,
        scriptEventsCount,
        logFileName,
        logFileSizeBytes,
        zipOptions,
        viewMode,
        searchQuery,
      }),
    [
      scrapedAssets,
      scrapedNetwork,
      storageChanges,
      messagingRecords,
      scriptEventsCount,
      logFileName,
      logFileSizeBytes,
      zipOptions,
      viewMode,
      searchQuery,
    ],
  );

  useEffect(() => {
    setExpandedIds(new Set(dirMap.allFolderIds));
  }, [viewMode, scrapedAssets.length]);

  const effectiveExpandedIds = useMemo(() => {
    if (searchQuery.trim()) {
      return new Set(dirMap.allFolderIds);
    }
    return expandedIds;
  }, [searchQuery, dirMap.allFolderIds, expandedIds]);

  const selectedNode = useMemo(
    () => findDirMapNodeById(dirMap.root, selectedNodeId) || dirMap.root,
    [dirMap.root, selectedNodeId],
  );

  const breadcrumbTrail = useMemo(
    () => getDirMapBreadcrumb(dirMap.root, selectedNode.id),
    [dirMap.root, selectedNode.id],
  );

  const asciiTree = useMemo(
    () => renderAsciiDirTree(dirMap.root, { includeMappingHints: true }),
    [dirMap.root],
  );

  const toggleFolder = (folderId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    setExpandedIds(new Set(dirMap.allFolderIds));
  };

  const handleExpandToDepth = (depth: number) => {
    setExpandedIds(new Set(collectFolderIdsUpToDepth(dirMap.root, depth)));
  };

  const handleCollapseAll = () => {
    setExpandedIds(new Set(['dir:root']));
  };

  const handleCopyAscii = async () => {
    try {
      await navigator.clipboard.writeText(asciiTree);
      setCopiedAscii(true);
      window.setTimeout(() => setCopiedAscii(false), 1800);
    } catch {
      setShowAscii(true);
    }
  };

  const handleExportReport = (format: 'json' | 'txt') => {
    const exportedAt = new Date().toISOString();
    const stamp = exportedAt.replace(/[:.]/g, '-').slice(0, 19);
    const meta = {
      viewMode,
      logFileName,
      zipOptions,
      searchQuery,
      exportedAt,
    };

    if (format === 'json') {
      const report = buildDirMapJsonReport(dirMap, meta);
      triggerClientFileDownload(
        JSON.stringify(report, null, 2),
        `prismqa-dirmap-${viewMode}-${stamp}.json`,
        'application/json;charset=utf-8',
      );
    } else {
      const reportText = buildDirMapTextReport(dirMap, meta);
      triggerClientFileDownload(
        reportText,
        `prismqa-dirmap-${viewMode}-${stamp}.txt`,
        'text/plain;charset=utf-8',
      );
    }

    setExportedKind(format);
    window.setTimeout(() => setExportedKind(null), 1800);
  };

  const buildSyntheticPreview = (node: DirMapNode): string | null => {
    if (node.id === 'file:manifest.json') {
      return JSON.stringify(
        {
          schemaVersion: 1,
          options: zipOptions,
          counts: {
            assets: zipOptions.includeAssets ? scrapedAssets.length : 0,
            networkPayloads: zipOptions.includeNetwork ? scrapedNetwork.length : 0,
            storageChanges: zipOptions.includeStorage ? storageChanges.length : 0,
            messagingRecords: zipOptions.includeMessaging ? messagingRecords.length : 0,
            scriptEvents: zipOptions.includeScripts ? scriptEventsCount : 0,
          },
          sampleAssets: scrapedAssets.slice(0, 6).map((a) => ({
            archivePath: a.archivePath,
            url: a.url,
            source: a.source,
            sizeBytes: a.sizeBytes,
          })),
        },
        null,
        2,
      );
    }
    if (node.id === 'file:README.txt') {
      return [
        'PrismQA Complete Scrape Archive',
        '',
        'Archive Contents:',
        '- manifest.json (complete index and SHA-256 digests)',
        `- assets/ (${scrapedAssets.length} scraped page assets & resources)`,
        `- data/network-payloads.json (${scrapedNetwork.length} HTTP records, auth headers redacted)`,
        `- data/storage-changes.json (${storageChanges.length} storage/cookie/worker events)`,
        `- data/messaging-records.json (${messagingRecords.length} WebSocket/messaging frames)`,
        `- data/script-events.json (${scriptEventsCount} script/WASM compilation events)`,
        `- logs/${logFileName}`,
      ].join('\n');
    }
    if (node.id === 'file:data/assets-index.json') {
      return JSON.stringify(
        scrapedAssets.slice(0, 8).map((a) => ({
          url: a.url,
          pageUrl: a.pageUrl,
          category: a.category,
          archivePath: a.archivePath,
          sizeBytes: a.sizeBytes,
          source: a.source,
        })),
        null,
        2,
      );
    }
    if (node.id === 'file:data/network-payloads.json') {
      return JSON.stringify(
        scrapedNetwork.slice(0, 6).map((n) => ({
          method: n.method,
          status: n.status,
          url: n.url,
          sizeBytes: n.sizeBytes,
        })),
        null,
        2,
      );
    }
    if (node.id === 'file:data/storage-changes.json') {
      return JSON.stringify(
        storageChanges.slice(0, 8).map((s) => ({
          storageType: s.storageType,
          operation: s.operation,
          key: s.key,
          url: s.url,
        })),
        null,
        2,
      );
    }
    if (node.id === 'file:data/messaging-records.json') {
      return JSON.stringify(
        messagingRecords.slice(0, 6).map((m) => ({
          transport: m.transport,
          direction: m.direction,
          url: m.url,
          payload: m.payload.slice(0, 120),
        })),
        null,
        2,
      );
    }
    if (node.kind === 'bundle-log') {
      return logFileContent
        ? logFileContent.slice(-1500)
        : 'External log file is currently empty or not loaded yet.';
    }
    return null;
  };

  /**
   * Renders a collapsible visual tree node with crisp geometric parent-child branch guides:
   * - Ancestor trunk lines (`│`) when an ancestor has trailing siblings
   * - Horizontal branch tick (`├` / `└`) linking the parent vertical rail to each child row
   */
  const renderVisualTreeNode = (
    node: DirMapNode,
    depth: number,
    ancestorContinues: boolean[],
    isLastChild: boolean,
  ) => {
    const isFolder = node.kind === 'folder';
    const isExpanded = isFolder && effectiveExpandedIds.has(node.id);
    const isSelected = selectedNode.id === node.id;
    const directChildCount = node.children?.length || 0;

    return (
      <div
        key={node.id}
        role="treeitem"
        aria-expanded={isFolder ? isExpanded : undefined}
        aria-selected={isSelected}
      >
        <div
          className={`group flex items-stretch justify-between gap-2 pr-3 text-xs border-b border-slate-100 dark:border-slate-800/50 transition-colors ${
            isSelected
              ? 'bg-[var(--accent)]/12 text-[var(--ink)]'
              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-[var(--ink)]'
          } ${!node.includedInZip ? 'opacity-55' : ''}`}
        >
          <div className="flex items-stretch min-w-0 flex-1 pl-2">
            {/* Geometric visual branch connectors for depth >= 1 */}
            {depth > 0 && (
              <div className="flex items-stretch shrink-0" aria-hidden="true">
                {ancestorContinues.map((hasMoreSiblings, idx) => (
                  <span key={idx} className="relative w-4 shrink-0">
                    {hasMoreSiblings && (
                      <span className="absolute left-1.5 top-0 bottom-0 w-px bg-slate-300 dark:bg-slate-700" />
                    )}
                  </span>
                ))}
                <span className="relative w-4 shrink-0">
                  {/* Vertical half-rail for last child, full-rail for middle sibling */}
                  <span
                    className={`absolute left-1.5 top-0 w-px bg-slate-300 dark:bg-slate-700 ${
                      isLastChild ? 'h-1/2' : 'bottom-0'
                    }`}
                  />
                  {/* Horizontal branch arm into child node */}
                  <span className="absolute left-1.5 top-1/2 w-2.5 h-px bg-slate-300 dark:bg-slate-700" />
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5 min-w-0 flex-1 py-1.5">
              {isFolder ? (
                <button
                  type="button"
                  aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.name}`}
                  aria-expanded={isExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFolder(node.id);
                  }}
                  className="p-0.5 rounded-[2px] text-[var(--ink-muted)] hover:text-[var(--ink)] shrink-0"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                data-testid={`dirmap-node-${node.path || 'root'}`}
                onClick={() => {
                  setSelectedNodeId(node.id);
                  if (isFolder && !isExpanded) {
                    toggleFolder(node.id);
                  }
                }}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
              >
                {renderNodeIcon(node, isExpanded)}

                <span
                  className={`font-mono truncate ${
                    isFolder ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {isFolder && node.relationRole !== 'parent-page' && !node.name.endsWith('/')
                    ? `${node.name}/`
                    : node.name}
                </span>

                {node.relationRole === 'parent-page' && (
                  <span className="hidden sm:inline text-[11px] text-sky-600 dark:text-sky-400 shrink-0">
                    · Parent Page
                  </span>
                )}

                {!isFolder && node.asset && viewMode !== 'archive' && (
                  <span className="hidden xl:inline font-mono text-[11px] text-[var(--ink-muted)] truncate">
                    → {node.asset.archivePath}
                  </span>
                )}

                {!isFolder && node.asset && viewMode === 'archive' && (
                  <span className="hidden xl:inline text-[11px] text-[var(--ink-muted)] truncate">
                    · {ASSET_SOURCE_DISPLAY[node.asset.source]}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 py-1.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            {!node.includedInZip && (
              <span className="text-amber-600 dark:text-amber-400">excluded</span>
            )}
            {isFolder ? (
              <span>
                {directChildCount > 0 && viewMode === 'parent-child' && node.relationRole === 'parent-page'
                  ? `${directChildCount} groups · `
                  : ''}
                {node.fileCount} {node.fileCount === 1 ? 'file' : 'files'} · {formatDirMapBytes(node.sizeBytes)}
              </span>
            ) : (
              <span>{formatDirMapBytes(node.sizeBytes)}</span>
            )}
          </div>
        </div>

        {isFolder && isExpanded && node.children && node.children.length > 0 && (
          <div role="group">
            {node.children.map((child, idx) => {
              const childIsLast = idx === node.children!.length - 1;
              const nextAncestors = depth === 0 ? [] : [...ancestorContinues, !isLastChild];
              return renderVisualTreeNode(child, depth + 1, nextAncestors, childIsLast);
            })}
          </div>
        )}
      </div>
    );
  };

  const syntheticPreview =
    selectedNode.kind !== 'folder' && !selectedNode.asset
      ? buildSyntheticPreview(selectedNode)
      : null;

  const sourceEntries = selectedNode.sourceBreakdown
    ? Object.entries(selectedNode.sourceBreakdown).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div data-testid="scrape-dirmap-panel" className="divide-y divide-[var(--border)]">
      {/* Primary Toolbar: View Modes + Export JSON / Text Tree Reports */}
      <div className="p-3 bg-[var(--surface-deep)]/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Directory map grouping mode"
            className="inline-flex items-center border border-[var(--border-strong)] rounded-[2px] bg-[var(--surface)] p-0.5"
          >
            <button
              type="button"
              data-testid="dirmap-mode-archive"
              onClick={() => setViewMode('archive')}
              className={`px-2.5 py-1 rounded-[2px] text-xs font-semibold whitespace-nowrap transition-colors ${
                viewMode === 'archive'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Archive (ZIP)
            </button>
            <button
              type="button"
              data-testid="dirmap-mode-parent-child"
              onClick={() => setViewMode('parent-child')}
              className={`px-2.5 py-1 rounded-[2px] text-xs font-semibold whitespace-nowrap transition-colors ${
                viewMode === 'parent-child'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Parent-Child
            </button>
            <button
              type="button"
              data-testid="dirmap-mode-by-page"
              onClick={() => setViewMode('by-page')}
              className={`px-2.5 py-1 rounded-[2px] text-xs font-semibold whitespace-nowrap transition-colors ${
                viewMode === 'by-page'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              By Origin
            </button>
          </div>

          <div className="text-xs text-[var(--ink-muted)] font-mono tabular-nums flex flex-wrap items-center gap-1.5">
            <span>{dirMap.includedFiles} included</span>
            <span aria-hidden="true">·</span>
            <span>{dirMap.totalFolders} folders</span>
            <span aria-hidden="true">·</span>
            <span>{formatDirMapBytes(dirMap.includedBytes)}</span>
            {dirMap.excludedFiles > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-600 dark:text-amber-400">
                  {dirMap.excludedFiles} excluded by ZIP options
                </span>
              </>
            )}
          </div>
        </div>

        {/* Report Exports (JSON & Text Tree) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="dirmap-export-json"
            onClick={() => handleExportReport('json')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--ink)] whitespace-nowrap"
          >
            {exportedKind === 'json' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <FileJson className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            )}
            <span>{exportedKind === 'json' ? 'Exported JSON' : 'Export JSON'}</span>
          </button>
          <button
            type="button"
            data-testid="dirmap-export-txt"
            onClick={() => handleExportReport('txt')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--ink)] whitespace-nowrap"
          >
            {exportedKind === 'txt' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            )}
            <span>{exportedKind === 'txt' ? 'Exported Text' : 'Export Text Tree'}</span>
          </button>
          <button
            type="button"
            data-testid="dirmap-copy-ascii"
            onClick={() => void handleCopyAscii()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
          >
            {copiedAscii ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy Tree</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Secondary Tree Navigation Bar: Filter + Depth / Collapse Controls + ASCII Toggle */}
      <div className="px-3 py-2 bg-[var(--surface-deep)]/20 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            data-testid="dirmap-search-input"
            aria-label="Filter directory map paths"
            placeholder="Filter path, parent page, URL, MIME..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[var(--ink-muted)] mr-0.5">Tree Depth:</span>
          <button
            type="button"
            data-testid="dirmap-depth-1"
            onClick={() => handleExpandToDepth(1)}
            className="px-2 py-1 rounded-[2px] border border-[var(--border)] bg-[var(--surface)] text-[11px] font-mono text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap"
          >
            L1
          </button>
          <button
            type="button"
            data-testid="dirmap-depth-2"
            onClick={() => handleExpandToDepth(2)}
            className="px-2 py-1 rounded-[2px] border border-[var(--border)] bg-[var(--surface)] text-[11px] font-mono text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap"
          >
            L2
          </button>
          <button
            type="button"
            data-testid="dirmap-expand-all"
            onClick={handleExpandAll}
            className="px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap"
          >
            Expand All
          </button>
          <button
            type="button"
            data-testid="dirmap-collapse-all"
            onClick={handleCollapseAll}
            className="px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--surface)] text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] whitespace-nowrap"
          >
            Collapse All
          </button>
          <button
            type="button"
            data-testid="dirmap-toggle-ascii"
            onClick={() => setShowAscii((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border text-xs font-medium whitespace-nowrap transition-colors ${
              showAscii
                ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--ink)]'
                : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>ASCII Preview</span>
          </button>
        </div>
      </div>

      {/* Empty Assets Prompt */}
      {scrapedAssets.length === 0 && !searchQuery.trim() && (
        <div className="px-4 py-2.5 bg-[var(--surface-deep)]/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[var(--ink-muted)]">
            No page assets captured yet — the tree below shows your core bundle layout. Scrape the active page to populate parent-child resources.
          </span>
          <button
            type="button"
            disabled={busyAssets}
            onClick={() => void onScrapeAssets()}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--accent-ink)] text-xs font-semibold whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busyAssets ? 'Scraping...' : 'Scrape Page Assets'}</span>
          </button>
        </div>
      )}

      {/* Optional Full ASCII Directory Tree Preview */}
      {showAscii && (
        <div className="p-4 bg-slate-950 text-slate-200 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-semibold text-slate-200">
              Text Tree Preview (
              {viewMode === 'archive'
                ? 'ZIP Archive Layout'
                : viewMode === 'parent-child'
                  ? 'Parent-Child Dependency Tree'
                  : 'By Source Page & Origin'}
              )
            </span>
            <span className="font-mono tabular-nums">
              {dirMap.totalFiles} entries · {formatDirMapBytes(dirMap.totalBytes)}
            </span>
          </div>
          <pre
            data-testid="dirmap-ascii-output"
            className="font-mono text-xs overflow-auto max-h-80 leading-relaxed whitespace-pre"
          >
            {asciiTree}
          </pre>
        </div>
      )}

      {/* Split Explorer: Left Collapsible Visual Tree + Right Mapping & Parent-Child Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
        <div
          role="tree"
          aria-label="Scraped resources collapsible visual tree"
          data-testid="dirmap-tree"
          className="lg:col-span-7 max-h-[32rem] overflow-auto bg-white dark:bg-slate-900"
        >
          {dirMap.root.children && dirMap.root.children.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-[var(--ink-muted)] space-y-2">
              <FolderTree className="w-6 h-6 mx-auto opacity-50" aria-hidden="true" />
              <p>No directories or scraped files match &ldquo;{searchQuery}&rdquo;.</p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="px-3 py-1 rounded-[2px] border border-[var(--border-strong)] text-[var(--ink)] font-medium"
              >
                Reset Filter
              </button>
            </div>
          ) : (
            renderVisualTreeNode(dirMap.root, 0, [], true)
          )}
        </div>

        {/* Detail / Combination & Parent-Child Inspector */}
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
                      onClick={() => {
                        setSelectedNodeId(crumb.id);
                        setExpandedIds((prev) => new Set(prev).add(crumb.id));
                      }}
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
                    setSelectedNodeId('dir:root');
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
                    onClick={() => {
                      setSelectedNodeId(child.id);
                      if (child.kind === 'folder') {
                        setExpandedIds((prev) => new Set(prev).add(child.id));
                      }
                    }}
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
      </div>
    </div>
  );
};
