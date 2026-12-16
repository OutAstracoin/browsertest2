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
