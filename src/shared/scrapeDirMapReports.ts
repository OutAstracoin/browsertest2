import { sanitizeLogFileName } from './rules';
import {
  ASSET_SOURCE_DISPLAY,
  formatDirMapBytes,
  type DirMapJsonReport,
  type DirMapJsonReportNode,
  type DirMapNode,
  type DirMapViewMode,
  type ScrapeDirMapResult,
} from './scrapeDirMapTypes';
import type {
  MessagingRecord,
  ScrapeZipExportOptions,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  StorageChangeRecord,
} from './types';

export interface DirMapReportMeta {
  viewMode: DirMapViewMode;
  logFileName: string;
  zipOptions: ScrapeZipExportOptions;
  searchQuery?: string;
  exportedAt?: string;
}

export interface SyntheticBundlePreviewInput {
  scrapedAssets: ScrapedAssetRecord[];
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  scriptEventsCount: number;
  logFileName: string;
  logFileContent?: string;
  zipOptions: ScrapeZipExportOptions;
}

export function renderAsciiDirTree(
  root: DirMapNode,
  options?: { includeMappingHints?: boolean; onlyIncluded?: boolean },
): string {
  const includeHints = options?.includeMappingHints !== false;
  const onlyIncluded = options?.onlyIncluded === true;
  const lines: string[] = [];

  lines.push(`${root.name} (${root.fileCount} files · ${formatDirMapBytes(root.sizeBytes)})`);

  const walk = (children: DirMapNode[], prefix: string) => {
    const visible = onlyIncluded ? children.filter((c) => c.includedInZip) : children;
    visible.forEach((child, idx) => {
      const isLast = idx === visible.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');

      if (child.kind === 'folder') {
        const suffix = `(${child.fileCount} ${child.fileCount === 1 ? 'file' : 'files'} · ${formatDirMapBytes(child.sizeBytes)})`;
        const exclNote = !child.includedInZip ? ' [excluded from ZIP]' : '';
        lines.push(`${prefix}${connector}${child.name}/ ${suffix}${exclNote}`);
        if (child.children && child.children.length > 0) {
          walk(child.children, nextPrefix);
        }
      } else {
        const sizeLabel = formatDirMapBytes(child.sizeBytes);
        const exclNote = !child.includedInZip ? ' [excluded]' : '';
        let hint = '';
        if (includeHints) {
          if (child.asset && child.mappingHint) {
            const src = ASSET_SOURCE_DISPLAY[child.asset.source];
            hint = child.mappingHint.startsWith('→')
              ? `  ${child.mappingHint} [${src}]`
              : `  ← ${child.mappingHint} [${src}]`;
          } else if (typeof child.recordCount === 'number') {
            hint = `  [${child.recordCount} ${child.recordCount === 1 ? 'record' : 'records'}]`;
          }
        }
        lines.push(`${prefix}${connector}${child.name} (${sizeLabel})${exclNote}${hint}`);
      }
    });
  };

  if (root.children && root.children.length > 0) {
    walk(root.children, '');
  }

  return lines.join('\n');
}

function serializeNodeForJsonReport(node: DirMapNode): DirMapJsonReportNode {
  const out: DirMapJsonReportNode = {
    id: node.id,
    name: node.name,
    path: node.path,
    kind: node.kind,
    ...(node.relationRole ? { relationRole: node.relationRole } : {}),
    sizeBytes: node.sizeBytes,
    fileCount: node.fileCount,
    includedInZip: node.includedInZip,
    excludedCount: node.excludedCount,
    ...(node.description ? { description: node.description } : {}),
    ...(node.combineRule ? { combineRule: node.combineRule } : {}),
    ...(typeof node.recordCount === 'number' ? { recordCount: node.recordCount } : {}),
    ...(node.sourceBreakdown && Object.keys(node.sourceBreakdown).length > 0
      ? { sourceBreakdown: { ...node.sourceBreakdown } }
      : {}),
  };

  if (node.asset) {
    out.mapping = {
      originatingPage: node.asset.pageUrl || '',
      sourceUrl: node.asset.url,
      archivePath: node.asset.archivePath,
      category: node.asset.category,
      mimeType: node.asset.mimeType,
      source: node.asset.source,
      sha256: node.asset.sha256,
      timestamp: node.asset.timestamp,
    };
  }

  if (node.children && node.children.length > 0) {
    out.children = node.children.map(serializeNodeForJsonReport);
  }

  return out;
}

export function buildDirMapJsonReport(
  result: ScrapeDirMapResult,
  meta: DirMapReportMeta,
): DirMapJsonReport {
  return {
    schemaVersion: 1,
    reportType: 'prismqa-scrape-directory-map',
    exportedAt: meta.exportedAt || new Date().toISOString(),
    viewMode: meta.viewMode,
    logFileName: sanitizeLogFileName(meta.logFileName || 'session-scrape-log.txt'),
    searchFilter: meta.searchQuery?.trim() ? meta.searchQuery.trim() : null,
    summary: {
      totalFiles: result.totalFiles,
      includedFiles: result.includedFiles,
      excludedFiles: result.excludedFiles,
      totalFolders: result.totalFolders,
      totalBytes: result.totalBytes,
      includedBytes: result.includedBytes,
    },
    zipOptions: { ...meta.zipOptions },
    tree: serializeNodeForJsonReport(result.root),
  };
}

export function buildDirMapTextReport(
  result: ScrapeDirMapResult,
  meta: DirMapReportMeta,
): string {
  const exportedAt = meta.exportedAt || new Date().toISOString();
  const modeLabel =
    meta.viewMode === 'archive'
      ? 'Archive Layout (ZIP)'
      : meta.viewMode === 'parent-child'
        ? 'Parent-Child Resource Dependency Tree'
        : 'By Source Page & Origin';

  const assetMappings: Array<{
    archivePath: string;
    url: string;
    pageUrl: string;
    source: string;
    size: string;
    sha256: string;
  }> = [];

  const collectAssets = (node: DirMapNode) => {
    if (node.asset) {
      assetMappings.push({
        archivePath: node.asset.archivePath,
        url: node.asset.url,
        pageUrl: node.asset.pageUrl || 'N/A',
        source: ASSET_SOURCE_DISPLAY[node.asset.source],
        size: formatDirMapBytes(node.asset.sizeBytes),
        sha256: node.asset.sha256.slice(0, 16),
      });
    }
    if (node.children) {
      for (const child of node.children) {
        collectAssets(child);
      }
    }
  };
  collectAssets(result.root);

  const lines: string[] = [
    'PrismQA Scraped Resources Directory Map Report',
    '==============================================',
    `Exported At : ${exportedAt}`,
    `View Mode   : ${modeLabel}`,
    `Total Files : ${result.totalFiles} (${result.includedFiles} included in ZIP, ${result.excludedFiles} excluded)`,
    `Total Size  : ${formatDirMapBytes(result.totalBytes)} (${formatDirMapBytes(result.includedBytes)} included)`,
    `Folders     : ${result.totalFolders}`,
  ];

  if (meta.searchQuery?.trim()) {
    lines.push(`Filter      : ${meta.searchQuery.trim()}`);
  }

  lines.push('', 'Directory Tree', '--------------', renderAsciiDirTree(result.root, { includeMappingHints: true }));

  if (assetMappings.length > 0) {
    lines.push('', 'Resource Combination Mappings', '-----------------------------');
    for (const item of assetMappings) {
      lines.push(
        `${item.archivePath} (${item.size}, ${item.source}, sha256:${item.sha256})`,
        `  Source URL : ${item.url}`,
        `  Parent Page: ${item.pageUrl}`,
      );
    }
  }

  return `${lines.join('\n')}\n`;
}

export function buildSyntheticBundlePreview(
  node: DirMapNode,
  input: SyntheticBundlePreviewInput,
): string | null {
  const {
    scrapedAssets,
    scrapedNetwork,
    storageChanges,
    messagingRecords,
    scriptEventsCount,
    logFileName,
    logFileContent,
    zipOptions,
  } = input;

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
}
