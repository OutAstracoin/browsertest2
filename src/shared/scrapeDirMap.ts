import { sanitizeLogFileName } from './rules';
import type {
  MessagingRecord,
  ScrapeZipExportOptions,
  ScrapedAssetCategory,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  StorageChangeRecord,
} from './types';

export type DirMapViewMode = 'archive' | 'parent-child' | 'by-page';

export type DirMapNodeKind =
  | 'folder'
  | 'asset'
  | 'bundle-meta'
  | 'bundle-dataset'
  | 'bundle-log';

export type DirMapRelationRole =
  | 'root'
  | 'parent-page'
  | 'resource-group'
  | 'child-resource'
  | 'bundle-index'
  | 'telemetry';

export interface DirMapNode {
  id: string;
  name: string;
  path: string;
  kind: DirMapNodeKind;
  sizeBytes: number;
  fileCount: number;
  includedInZip: boolean;
  excludedCount: number;
  children?: DirMapNode[];
  description?: string;
  recordCount?: number;
  asset?: ScrapedAssetRecord;
  sourceBreakdown?: Record<string, number>;
  mappingHint?: string;
  combineRule?: string;
  relationRole?: DirMapRelationRole;
  parentPageUrl?: string;
}

export interface ScrapeDirMapInput {
  scrapedAssets: ScrapedAssetRecord[];
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  scriptEventsCount: number;
  logFileName: string;
  logFileSizeBytes?: number;
  zipOptions: ScrapeZipExportOptions;
  viewMode: DirMapViewMode;
  searchQuery?: string;
}

export interface ScrapeDirMapResult {
  root: DirMapNode;
  totalFiles: number;
  includedFiles: number;
  excludedFiles: number;
  totalFolders: number;
  totalBytes: number;
  includedBytes: number;
  allFolderIds: string[];
}

export interface DirMapJsonReportNode {
  id: string;
  name: string;
  path: string;
  kind: DirMapNodeKind;
  relationRole?: DirMapRelationRole;
  sizeBytes: number;
  fileCount: number;
  includedInZip: boolean;
  excludedCount: number;
  description?: string;
  combineRule?: string;
  recordCount?: number;
  sourceBreakdown?: Record<string, number>;
  mapping?: {
    originatingPage: string;
    sourceUrl: string;
    archivePath: string;
    category: ScrapedAssetCategory;
    mimeType: string;
    source: ScrapedAssetRecord['source'];
    sha256: string;
    timestamp: string;
  };
  children?: DirMapJsonReportNode[];
}

export interface DirMapJsonReport {
  schemaVersion: 1;
  reportType: 'prismqa-scrape-directory-map';
  exportedAt: string;
  viewMode: DirMapViewMode;
  logFileName: string;
  searchFilter: string | null;
  summary: {
    totalFiles: number;
    includedFiles: number;
    excludedFiles: number;
    totalFolders: number;
    totalBytes: number;
    includedBytes: number;
  };
  zipOptions: ScrapeZipExportOptions;
  tree: DirMapJsonReportNode;
}

const utf8Encoder = new TextEncoder();

function utf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).length;
}

export function formatDirMapBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ASSET_SOURCE_DISPLAY: Record<ScrapedAssetRecord['source'], string> = {
  'cdp-network': 'Live Network',
  'cdp-resource-tree': 'Resource Tree',
  'dom-snapshot': 'DOM Snapshot',
  'dom-inline': 'Inline DOM',
};

const PARENT_CHILD_GROUP_LABELS: Record<ScrapedAssetCategory, string> = {
  document: 'Documents & Snapshots',
  stylesheet: 'Stylesheets (CSS)',
  script: 'Scripts & WASM',
  data: 'Data, JSON & XHR',
  image: 'Images & SVGs',
  font: 'Fonts',
  media: 'Audio & Video',
  other: 'Other Child Assets',
};

interface MutableFolderNode {
  id: string;
  name: string;
  path: string;
  description?: string;
  combineRule?: string;
  relationRole?: DirMapRelationRole;
  parentPageUrl?: string;
  folders: Map<string, MutableFolderNode>;
  files: DirMapNode[];
}

function createMutableFolder(
  id: string,
  name: string,
  path: string,
  description?: string,
  combineRule?: string,
  relationRole?: DirMapRelationRole,
  parentPageUrl?: string,
): MutableFolderNode {
  return {
    id,
    name,
    path,
    description,
    combineRule,
    relationRole,
    parentPageUrl,
    folders: new Map(),
    files: [],
  };
}

function getOrCreateFolderPath(
  root: MutableFolderNode,
  segments: string[],
  folderMeta?: Map<
    string,
    {
      description?: string;
      combineRule?: string;
      relationRole?: DirMapRelationRole;
      parentPageUrl?: string;
    }
  >,
): MutableFolderNode {
  let current = root;
  const walked: string[] = [];
  for (const seg of segments) {
    const cleanSeg = seg.trim();
    if (!cleanSeg) continue;
    walked.push(cleanSeg);
    const relPath = walked.join('/');
    let next = current.folders.get(cleanSeg);
    if (!next) {
      const meta = folderMeta?.get(relPath);
      next = createMutableFolder(
        `dir:${relPath}`,
        cleanSeg,
        relPath,
        meta?.description,
        meta?.combineRule,
        meta?.relationRole,
        meta?.parentPageUrl,
      );
      current.folders.set(cleanSeg, next);
    }
    current = next;
  }
  return current;
}

function parsePageGroupingSegments(pageUrl: string): string[] {
  const raw = (pageUrl || '').trim();
  if (!raw || raw === 'about:blank') return ['unassigned-page'];
  try {
    const parsed = new URL(raw);
    const host = parsed.host || parsed.hostname || 'local';
    const pathPart = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (!pathPart) return [host, '(root)'];
    return [host, ...pathPart.split('/').filter(Boolean).slice(0, 3)];
  } catch {
    return ['other-pages'];
  }
}

function normalizePageKey(rawUrl: string): { label: string; canonicalUrl: string } {
  const clean = (rawUrl || '').trim();
  if (!clean || clean === 'about:blank') {
    return { label: 'Unassigned Page', canonicalUrl: '' };
  }
  try {
    const parsed = new URL(clean);
    const normalizedPath = parsed.pathname.replace(/\/+$/, '') || '/';
    return {
      label: `${parsed.host}${normalizedPath}`,
      canonicalUrl: `${parsed.origin}${normalizedPath}`,
    };
  } catch {
    return { label: clean.slice(0, 64), canonicalUrl: clean };
  }
}

function parseOriginBucket(url: string): string {
  const raw = (url || '').trim();
  if (raw.startsWith('data:')) return 'data-uri';
  if (raw.startsWith('inline:')) return 'inline-dom';
  try {
    const parsed = new URL(raw);
    return parsed.host || parsed.hostname || 'unknown-origin';
  } catch {
    return 'other-origin';
  }
}

function matchesQuery(node: DirMapNode, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  if (node.name.toLowerCase().includes(q)) return true;
  if (node.path.toLowerCase().includes(q)) return true;
  if (node.description && node.description.toLowerCase().includes(q)) return true;
  if (node.mappingHint && node.mappingHint.toLowerCase().includes(q)) return true;
  if (node.asset) {
    if (node.asset.url.toLowerCase().includes(q)) return true;
    if (node.asset.pageUrl.toLowerCase().includes(q)) return true;
    if (node.asset.archivePath.toLowerCase().includes(q)) return true;
    if (node.asset.mimeType.toLowerCase().includes(q)) return true;
    if (node.asset.category.toLowerCase().includes(q)) return true;
  }
  return false;
}

function finalizeFolder(
  mutable: MutableFolderNode,
  query: string,
  folderIdsCollector: string[],
  isRoot = false,
): DirMapNode | null {
  const folderChildren: DirMapNode[] = [];
  const sortedFolderNames = Array.from(mutable.folders.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
  for (const name of sortedFolderNames) {
    const childMutable = mutable.folders.get(name)!;
    const finalizedChild = finalizeFolder(childMutable, query, folderIdsCollector, false);
    if (finalizedChild) {
      folderChildren.push(finalizedChild);
    }
  }

  const matchedFiles = mutable.files
    .filter((f) => matchesQuery(f, query))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const children = [...folderChildren, ...matchedFiles];
  const selfMatched = query
    ? mutable.name.toLowerCase().includes(query.toLowerCase()) ||
      mutable.path.toLowerCase().includes(query.toLowerCase())
    : false;

  if (!isRoot && query && children.length === 0 && !selfMatched) {
    return null;
  }

  let totalBytes = 0;
  let fileCount = 0;
  let excludedCount = 0;
  let anyIncluded = false;
  const sourceBreakdown: Record<string, number> = {};

  const mergeSource = (label: string, count: number) => {
    sourceBreakdown[label] = (sourceBreakdown[label] || 0) + count;
  };

  for (const child of children) {
    totalBytes += child.sizeBytes;
    fileCount += child.fileCount;
    excludedCount += child.excludedCount;
    if (child.includedInZip) anyIncluded = true;

    if (child.kind === 'folder' && child.sourceBreakdown) {
      for (const [k, v] of Object.entries(child.sourceBreakdown)) {
        mergeSource(k, v);
      }
    } else if (child.kind === 'asset' && child.asset) {
      mergeSource(ASSET_SOURCE_DISPLAY[child.asset.source], 1);
    } else if (child.kind === 'bundle-meta') {
      mergeSource('Bundle Metadata', 1);
    } else if (child.kind === 'bundle-dataset') {
      mergeSource('JSON Dataset', 1);
    } else if (child.kind === 'bundle-log') {
      mergeSource('Session Log', 1);
    }
  }

  folderIdsCollector.push(mutable.id);

  return {
    id: mutable.id,
    name: mutable.name,
    path: mutable.path,
    kind: 'folder',
    sizeBytes: totalBytes,
    fileCount,
    includedInZip: children.length === 0 ? true : anyIncluded,
    excludedCount,
    children,
    description: mutable.description,
    combineRule: mutable.combineRule,
    sourceBreakdown,
    relationRole: mutable.relationRole,
    parentPageUrl: mutable.parentPageUrl,
  };
}

function estimateJsonDatasetBytes(items: unknown[], fallbackPerItem = 220): number {
  if (!Array.isArray(items) || items.length === 0) return 2;
  if (items.length <= 200) {
    try {
      return utf8ByteLength(JSON.stringify(items, null, 2));
    } catch {
      return items.length * fallbackPerItem;
    }
  }
  return items.length * fallbackPerItem;
}

export function buildScrapeDirectoryMap(input: ScrapeDirMapInput): ScrapeDirMapResult {
  const {
    scrapedAssets,
    scrapedNetwork,
    storageChanges,
    messagingRecords,
    scriptEventsCount,
    logFileName,
    logFileSizeBytes = 0,
    zipOptions,
    viewMode,
    searchQuery = '',
  } = input;

  const cleanQuery = searchQuery.trim();
  const safeLogName = sanitizeLogFileName(logFileName || 'session-scrape-log.txt');

  const manifestSummaryBytes = 320 + scrapedAssets.length * 240;
  const readmeBytes = 520;

  const assetsIndexBytes = estimateJsonDatasetBytes(
    scrapedAssets.map((a) => ({
      id: a.id,
      url: a.url,
      category: a.category,
      archivePath: a.archivePath,
      sizeBytes: a.sizeBytes,
      sha256: a.sha256,
    })),
  );
  const networkBytes = estimateJsonDatasetBytes(scrapedNetwork);
  const storageBytes = estimateJsonDatasetBytes(storageChanges);
  const messagingBytes = estimateJsonDatasetBytes(messagingRecords);
  const scriptsBytes = scriptEventsCount > 0 ? scriptEventsCount * 260 : 2;

  const rootName =
    viewMode === 'archive'
      ? 'prismqa-scrape-bundle/'
      : viewMode === 'parent-child'
        ? 'resource-dependency-tree/'
        : 'scraped-pages-and-origins/';

  const rootDescription =
    viewMode === 'archive'
      ? 'Exact hierarchical layout combined into the downloadable ZIP archive.'
      : viewMode === 'parent-child'
        ? 'Parent-child relationship tree linking each scraped page to its child documents, stylesheets, scripts, data payloads, media, and telemetry.'
        : 'Logical origin map showing how each visited page and resource host combines into archive paths.';

  const rootCombineRule =
    viewMode === 'archive'
      ? 'Combines manifest metadata, deduplicated page assets under assets/<category>/<host>/, structured JSON datasets under data/, and the session log under logs/.'
      : viewMode === 'parent-child'
        ? 'Establishes each visited page as a parent container with its child resource types nested underneath, plus root bundle metadata and telemetry datasets.'
        : 'Groups captured assets and telemetry by source page URL and origin host, mapping each entry to its destination path inside the ZIP bundle.';

  const mutableRoot = createMutableFolder(
    'dir:root',
    rootName,
    '',
    rootDescription,
    rootCombineRule,
    'root',
  );

  const appendSharedBundleNodes = (parentRoot: MutableFolderNode) => {
    const indexFolder = getOrCreateFolderPath(parentRoot, ['bundle-index']);
    indexFolder.description = 'Root archive index files generated across all scraped pages.';
    indexFolder.combineRule = 'Summarizes all combined pages, asset SHA-256 digests, and ZIP inclusion options.';
    indexFolder.relationRole = 'bundle-index';
    indexFolder.files.push(
      {
        id: 'file:manifest.json',
        name: 'manifest.json',
        path: 'manifest.json',
        kind: 'bundle-meta',
        relationRole: 'bundle-index',
        sizeBytes: manifestSummaryBytes,
        fileCount: 1,
        includedInZip: true,
        excludedCount: 0,
        recordCount: scrapedAssets.length,
        description: 'Complete bundle manifest & SHA-256 asset index.',
        mappingHint: '→ manifest.json',
        combineRule: 'Always generated at archive root linking every asset back to its source page & URL.',
      },
      {
        id: 'file:README.txt',
        name: 'README.txt',
        path: 'README.txt',
        kind: 'bundle-meta',
        relationRole: 'bundle-index',
        sizeBytes: readmeBytes,
        fileCount: 1,
        includedInZip: true,
        excludedCount: 0,
        description: 'Human-readable archive layout summary.',
        mappingHint: '→ README.txt',
        combineRule: 'Always generated at archive root documenting the combined folder structure.',
      },
      {
        id: 'file:data/assets-index.json',
        name: 'assets-index.json',
        path: 'data/assets-index.json',
        kind: 'bundle-dataset',
        relationRole: 'bundle-index',
        sizeBytes: assetsIndexBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeAssets,
        excludedCount: zipOptions.includeAssets ? 0 : 1,
        recordCount: scrapedAssets.length,
        description: `${scrapedAssets.length} asset metadata records`,
        mappingHint: '→ data/assets-index.json',
        combineRule: 'Combines metadata for all captured assets into data/assets-index.json when Assets are included.',
      },
    );

    const telemetryFolder = getOrCreateFolderPath(parentRoot, ['session-telemetry']);
    telemetryFolder.description = 'Cross-page telemetry buffers combined into data/ and logs/ inside the ZIP.';
    telemetryFolder.combineRule = 'Collects HTTP payloads, storage mutations, WebSocket/messaging frames, script compilations, and chronological logs.';
    telemetryFolder.relationRole = 'telemetry';
    telemetryFolder.files.push(
      {
        id: 'file:data/network-payloads.json',
        name: 'network-payloads.json',
        path: 'data/network-payloads.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: networkBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeNetwork,
        excludedCount: zipOptions.includeNetwork ? 0 : 1,
        recordCount: scrapedNetwork.length,
        description: `${scrapedNetwork.length} HTTP payload records`,
        mappingHint: '→ data/network-payloads.json',
        combineRule: 'Combined from all scraped HTTP exchanges into data/network-payloads.json.',
      },
      {
        id: 'file:data/storage-changes.json',
        name: 'storage-changes.json',
        path: 'data/storage-changes.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: storageBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeStorage,
        excludedCount: zipOptions.includeStorage ? 0 : 1,
        recordCount: storageChanges.length,
        description: `${storageChanges.length} storage & worker records`,
        mappingHint: '→ data/storage-changes.json',
        combineRule: 'Combined from cookies, localStorage, sessionStorage, IDB, CacheStorage & SW into data/storage-changes.json.',
      },
      {
        id: 'file:data/messaging-records.json',
        name: 'messaging-records.json',
        path: 'data/messaging-records.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: messagingBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeMessaging,
        excludedCount: zipOptions.includeMessaging ? 0 : 1,
        recordCount: messagingRecords.length,
        description: `${messagingRecords.length} messaging frames`,
        mappingHint: '→ data/messaging-records.json',
        combineRule: 'Combined from WebSocket & cross-context messages into data/messaging-records.json.',
      },
      {
        id: 'file:data/script-events.json',
        name: 'script-events.json',
        path: 'data/script-events.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: scriptsBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeScripts,
        excludedCount: zipOptions.includeScripts ? 0 : 1,
        recordCount: scriptEventsCount,
        description: `${scriptEventsCount} script compilation events`,
        mappingHint: '→ data/script-events.json',
        combineRule: 'Combined from script & WASM compilation events into data/script-events.json.',
      },
      {
        id: `file:logs/${safeLogName}`,
        name: safeLogName,
        path: `logs/${safeLogName}`,
        kind: 'bundle-log',
        relationRole: 'telemetry',
        sizeBytes: logFileSizeBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeLogFile,
        excludedCount: zipOptions.includeLogFile ? 0 : 1,
        description: 'External chronological scrape log',
        mappingHint: `→ logs/${safeLogName}`,
        combineRule: `Copied from data/scrapes/${safeLogName} into logs/${safeLogName}.`,
      },
    );
  };

  if (viewMode === 'archive') {
    const folderMeta = new Map<
      string,
      { description?: string; combineRule?: string; relationRole?: DirMapRelationRole }
    >([
      [
        'assets',
        {
          description: 'Captured page resources deduplicated by URL + SHA-256.',
          combineRule:
            'Sorted into category subfolders (documents, stylesheets, scripts, images, fonts, media, data, other) and origin host buckets.',
          relationRole: 'resource-group',
        },
      ],
      [
        'data',
        {
          description: 'Structured JSON datasets exported alongside raw assets.',
          combineRule: 'Each telemetry buffer is serialized to a dedicated JSON file with Authorization headers redacted.',
          relationRole: 'telemetry',
        },
      ],
      [
        'logs',
        {
          description: 'Chronological append-only scrape activity log.',
          combineRule: 'Copied from data/scrapes/<logFileName> when Session .txt Log is enabled.',
          relationRole: 'telemetry',
        },
      ],
    ]);

    mutableRoot.files.push(
      {
        id: 'file:manifest.json',
        name: 'manifest.json',
        path: 'manifest.json',
        kind: 'bundle-meta',
        relationRole: 'bundle-index',
        sizeBytes: manifestSummaryBytes,
        fileCount: 1,
        includedInZip: true,
        excludedCount: 0,
        description: 'Complete bundle manifest, export options, counts, and SHA-256 index of all included assets.',
        recordCount: scrapedAssets.length,
        combineRule:
          'Always generated at archive root to link every asset file back to its source URL, page URL, and SHA-256 digest.',
      },
      {
        id: 'file:README.txt',
        name: 'README.txt',
        path: 'README.txt',
        kind: 'bundle-meta',
        relationRole: 'bundle-index',
        sizeBytes: readmeBytes,
        fileCount: 1,
        includedInZip: true,
        excludedCount: 0,
        description: 'Human-readable summary of archive timestamp, active profile, URL, and folder structure.',
        combineRule: 'Always generated at archive root to document how the archive directories are organized.',
      },
    );

    for (const asset of scrapedAssets) {
      const segments = asset.archivePath.split('/').filter(Boolean);
      const fileName = segments.pop() || asset.fileName;
      const parentFolder = getOrCreateFolderPath(
        mutableRoot,
        segments.length > 0 ? segments : ['assets', asset.category],
        folderMeta,
      );
      parentFolder.files.push({
        id: `file:${asset.id}`,
        name: fileName,
        path: asset.archivePath,
        kind: 'asset',
        relationRole: 'child-resource',
        parentPageUrl: asset.pageUrl,
        sizeBytes: asset.sizeBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeAssets,
        excludedCount: zipOptions.includeAssets ? 0 : 1,
        asset,
        description: `${asset.mimeType} · captured via ${ASSET_SOURCE_DISPLAY[asset.source]}`,
        mappingHint: asset.url,
        combineRule: `Mapped from ${asset.url} into ${asset.archivePath} (${ASSET_SOURCE_DISPLAY[asset.source]}).`,
      });
    }

    const dataFolder = getOrCreateFolderPath(mutableRoot, ['data'], folderMeta);
    dataFolder.files.push(
      {
        id: 'file:data/assets-index.json',
        name: 'assets-index.json',
        path: 'data/assets-index.json',
        kind: 'bundle-dataset',
        relationRole: 'bundle-index',
        sizeBytes: assetsIndexBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeAssets,
        excludedCount: zipOptions.includeAssets ? 0 : 1,
        recordCount: scrapedAssets.length,
        description: `${scrapedAssets.length} scraped asset metadata entries with URL-to-archivePath mappings and SHA-256 digests.`,
        combineRule: 'Included whenever Assets are checked in ZIP Export options.',
      },
      {
        id: 'file:data/network-payloads.json',
        name: 'network-payloads.json',
        path: 'data/network-payloads.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: networkBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeNetwork,
        excludedCount: zipOptions.includeNetwork ? 0 : 1,
        recordCount: scrapedNetwork.length,
        description: `${scrapedNetwork.length} captured HTTP request/response payload records (Authorization headers redacted).`,
        combineRule: 'Combines buffered HTTP network payloads into one JSON array when HTTP is checked.',
      },
      {
        id: 'file:data/storage-changes.json',
        name: 'storage-changes.json',
        path: 'data/storage-changes.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: storageBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeStorage,
        excludedCount: zipOptions.includeStorage ? 0 : 1,
        recordCount: storageChanges.length,
        description: `${storageChanges.length} localStorage, sessionStorage, cookie, IndexedDB, CacheStorage & ServiceWorker records.`,
        combineRule: 'Combines live storage snapshots and mutation events when Storage is checked.',
      },
      {
        id: 'file:data/messaging-records.json',
        name: 'messaging-records.json',
        path: 'data/messaging-records.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: messagingBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeMessaging,
        excludedCount: zipOptions.includeMessaging ? 0 : 1,
        recordCount: messagingRecords.length,
        description: `${messagingRecords.length} WebSocket, postMessage, BroadcastChannel, and EventSource frames.`,
        combineRule: 'Combines captured messaging frames when Messaging is checked.',
      },
      {
        id: 'file:data/script-events.json',
        name: 'script-events.json',
        path: 'data/script-events.json',
        kind: 'bundle-dataset',
        relationRole: 'telemetry',
        sizeBytes: scriptsBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeScripts,
        excludedCount: zipOptions.includeScripts ? 0 : 1,
        recordCount: scriptEventsCount,
        description: `${scriptEventsCount} script, inline script, eval, and WebAssembly compilation events.`,
        combineRule: 'Combines script compilation telemetry when Scripts is checked.',
      },
    );

    const logsFolder = getOrCreateFolderPath(mutableRoot, ['logs'], folderMeta);
    logsFolder.files.push({
      id: `file:logs/${safeLogName}`,
      name: safeLogName,
      path: `logs/${safeLogName}`,
      kind: 'bundle-log',
      relationRole: 'telemetry',
      sizeBytes: logFileSizeBytes,
      fileCount: 1,
      includedInZip: zipOptions.includeLogFile,
      excludedCount: zipOptions.includeLogFile ? 0 : 1,
      description: 'Plain-text chronological log of scraped HTTP, storage, messaging, script, and asset events.',
      combineRule: 'Embedded from data/scrapes/ when Session .txt Log is checked.',
    });
  } else if (viewMode === 'parent-child') {
    // Parent-Child Resource Relationship Tree:
    // Each visited page is a collapsible Parent Page node; its child assets are grouped by resource dependency type.
    const folderMeta = new Map<
      string,
      {
        description?: string;
        combineRule?: string;
        relationRole?: DirMapRelationRole;
        parentPageUrl?: string;
      }
    >();

    for (const asset of scrapedAssets) {
      const effectivePageUrl =
        asset.pageUrl && asset.pageUrl !== 'about:blank' ? asset.pageUrl : asset.url;
      const { label: pageLabel, canonicalUrl } = normalizePageKey(effectivePageUrl);
      const groupLabel = PARENT_CHILD_GROUP_LABELS[asset.category] || 'Other Child Assets';

      folderMeta.set(pageLabel, {
        description: `Parent page (${canonicalUrl || effectivePageUrl}) owning all nested child resources below.`,
        combineRule: `All resources discovered on ${canonicalUrl || effectivePageUrl} are combined under assets/<category>/<host>/ in the ZIP archive.`,
        relationRole: 'parent-page',
        parentPageUrl: canonicalUrl || effectivePageUrl,
      });

      const groupRelPath = `${pageLabel}/${groupLabel}`;
      folderMeta.set(groupRelPath, {
        description: `${groupLabel} referenced or embedded by parent page ${pageLabel}.`,
        combineRule: `Child ${asset.category} resources captured via Live Network, Inline DOM, or DOM Snapshot.`,
        relationRole: 'resource-group',
        parentPageUrl: canonicalUrl || effectivePageUrl,
      });

      const groupFolder = getOrCreateFolderPath(
        mutableRoot,
        [pageLabel, groupLabel],
        folderMeta,
      );
      groupFolder.files.push({
        id: `file:${asset.id}`,
        name: asset.fileName,
        path: `${groupRelPath}/${asset.fileName}`,
        kind: 'asset',
        relationRole: 'child-resource',
        parentPageUrl: canonicalUrl || effectivePageUrl,
        sizeBytes: asset.sizeBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeAssets,
        excludedCount: zipOptions.includeAssets ? 0 : 1,
        asset,
        description: `Child ${asset.category} of ${pageLabel} · combined into ${asset.archivePath}`,
        mappingHint: `→ ${asset.archivePath}`,
        combineRule: `Parent page ${canonicalUrl || effectivePageUrl} loaded ${asset.url} (${ASSET_SOURCE_DISPLAY[asset.source]}) and combined it at ${asset.archivePath}.`,
      });
    }

    appendSharedBundleNodes(mutableRoot);
  } else {
    // By Source Page & Origin view: traces how resources from pages and hosts merge into archive paths
    for (const asset of scrapedAssets) {
      const effectivePageUrl =
        asset.pageUrl && asset.pageUrl !== 'about:blank' ? asset.pageUrl : asset.url;
      const pageSegments = parsePageGroupingSegments(effectivePageUrl);
      const originBucket =
        asset.source === 'dom-inline'
          ? 'inline-dom'
          : asset.source === 'dom-snapshot'
            ? 'dom-snapshot'
            : parseOriginBucket(asset.url);
      const parentFolder = getOrCreateFolderPath(mutableRoot, [
        ...pageSegments,
        originBucket,
      ]);
      parentFolder.files.push({
        id: `file:${asset.id}`,
        name: asset.fileName,
        path: `${[...pageSegments, originBucket, asset.fileName].join('/')}`,
        kind: 'asset',
        relationRole: 'child-resource',
        parentPageUrl: effectivePageUrl,
        sizeBytes: asset.sizeBytes,
        fileCount: 1,
        includedInZip: zipOptions.includeAssets,
        excludedCount: zipOptions.includeAssets ? 0 : 1,
        asset,
        description: `Combined into ${asset.archivePath}`,
        mappingHint: `→ ${asset.archivePath}`,
        combineRule: `Page ${effectivePageUrl || 'N/A'} captured ${asset.url} (${ASSET_SOURCE_DISPLAY[asset.source]}) and combined it at ${asset.archivePath}.`,
      });
    }

    appendSharedBundleNodes(mutableRoot);
  }

  const allFolderIds: string[] = [];
  const root = finalizeFolder(mutableRoot, cleanQuery, allFolderIds, true)!;

  let includedFiles = 0;
  let includedBytes = 0;

  const countIncluded = (node: DirMapNode) => {
    if (node.kind === 'folder') {
      for (const child of node.children || []) {
        countIncluded(child);
      }
      return;
    }
    if (node.includedInZip) {
      includedFiles += 1;
      includedBytes += node.sizeBytes;
    }
  };
  countIncluded(root);

  return {
    root,
    totalFiles: root.fileCount,
    includedFiles,
    excludedFiles: Math.max(0, root.fileCount - includedFiles),
    totalFolders: Math.max(0, allFolderIds.length - 1),
    totalBytes: root.sizeBytes,
    includedBytes,
    allFolderIds,
  };
}

export function findDirMapNodeById(root: DirMapNode, id: string | null): DirMapNode | null {
  if (!id) return null;
  if (root.id === id) return root;
  if (!root.children) return null;
  for (const child of root.children) {
    const found = findDirMapNodeById(child, id);
    if (found) return found;
  }
  return null;
}

export function getDirMapBreadcrumb(root: DirMapNode, targetId: string | null): DirMapNode[] {
  if (!targetId) return [root];
  const trail: DirMapNode[] = [];

  const dfs = (node: DirMapNode): boolean => {
    trail.push(node);
    if (node.id === targetId) return true;
    if (node.children) {
      for (const child of node.children) {
        if (dfs(child)) return true;
      }
    }
    trail.pop();
    return false;
  };

  return dfs(root) ? trail : [root];
}

export function collectFolderIdsUpToDepth(root: DirMapNode, maxDepth: number): string[] {
  const ids: string[] = [];
  const walk = (node: DirMapNode, depth: number) => {
    if (node.kind !== 'folder') return;
    if (depth <= maxDepth) {
      ids.push(node.id);
    }
    if (depth < maxDepth && node.children) {
      for (const child of node.children) {
        walk(child, depth + 1);
      }
    }
  };
  walk(root, 0);
  return ids;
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
  meta: {
    viewMode: DirMapViewMode;
    logFileName: string;
    zipOptions: ScrapeZipExportOptions;
    searchQuery?: string;
    exportedAt?: string;
  },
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
  meta: {
    viewMode: DirMapViewMode;
    logFileName: string;
    zipOptions: ScrapeZipExportOptions;
    searchQuery?: string;
    exportedAt?: string;
  },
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
