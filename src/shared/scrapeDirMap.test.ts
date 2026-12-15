import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirMapJsonReport,
  buildDirMapTextReport,
  buildScrapeDirectoryMap,
  collectFolderIdsUpToDepth,
  findDirMapNodeById,
  getDirMapBreadcrumb,
  renderAsciiDirTree,
} from './scrapeDirMap';
import type { ScrapedAssetRecord, ScrapeZipExportOptions } from './types';

const DEFAULT_ZIP_OPTIONS: ScrapeZipExportOptions = {
  includeAssets: true,
  includeNetwork: true,
  includeStorage: true,
  includeMessaging: true,
  includeScripts: true,
  includeLogFile: true,
};

const SAMPLE_ASSETS: ScrapedAssetRecord[] = [
  {
    id: 'ast-1',
    timestamp: '2026-12-14T20:00:00.000Z',
    url: 'http://127.0.0.1:3000/sandbox/shop.html',
    pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
    category: 'document',
    mimeType: 'text/html',
    fileName: 'shop.html',
    archivePath: 'assets/documents/127.0.0.1/shop.html',
    sizeBytes: 4200,
    sha256: 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666aaaa1111bbbb2222',
    source: 'cdp-network',
    isBinary: false,
    previewText: '<!doctype html><html><body>Shop</body></html>',
  },
  {
    id: 'ast-2',
    timestamp: '2026-12-14T20:00:01.000Z',
    url: 'inline:script-1',
    pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
    category: 'script',
    mimeType: 'application/javascript',
    fileName: 'inline-script-1.js',
    archivePath: 'assets/scripts/inline/inline-script-1.js',
    sizeBytes: 850,
    sha256: '1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff',
    source: 'dom-inline',
    isBinary: false,
    previewText: 'console.log("init");',
  },
  {
    id: 'ast-3',
    timestamp: '2026-12-14T20:00:02.000Z',
    url: 'http://127.0.0.1:3000/api/catalog.json',
    pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
    category: 'data',
    mimeType: 'application/json',
    fileName: 'catalog.json',
    archivePath: 'assets/data/127.0.0.1/catalog.json',
    sizeBytes: 1500,
    sha256: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
    source: 'cdp-network',
    isBinary: false,
    previewText: '{"items":[1,2,3]}',
  },
];

test('buildScrapeDirectoryMap (archive mode) builds full ZIP folder hierarchy with accurate counts', () => {
  const result = buildScrapeDirectoryMap({
    scrapedAssets: SAMPLE_ASSETS,
    scrapedNetwork: [],
    storageChanges: [],
    messagingRecords: [],
    scriptEventsCount: 2,
    logFileName: 'session-scrape-log.txt',
    logFileSizeBytes: 1024,
    zipOptions: DEFAULT_ZIP_OPTIONS,
    viewMode: 'archive',
  });

  assert.equal(result.totalFiles, 11);
  assert.equal(result.includedFiles, 11);
  assert.equal(result.excludedFiles, 0);

  const assetsFolder = findDirMapNodeById(result.root, 'dir:assets');
  assert.ok(assetsFolder);
  assert.equal(assetsFolder.fileCount, 3);
  assert.equal(assetsFolder.sizeBytes, 4200 + 850 + 1500);
  assert.deepEqual(assetsFolder.sourceBreakdown, {
    'Live Network': 2,
    'Inline DOM': 1,
  });

  const breadcrumb = getDirMapBreadcrumb(result.root, 'file:ast-1');
  assert.deepEqual(
    breadcrumb.map((n) => n.name),
    ['prismqa-scrape-bundle/', 'assets', 'documents', '127.0.0.1', 'shop.html'],
  );

  const depth1 = collectFolderIdsUpToDepth(result.root, 1);
  assert.ok(depth1.includes('dir:root'));
  assert.ok(depth1.includes('dir:assets'));
  assert.ok(!depth1.includes('dir:assets/documents'));
});

test('buildScrapeDirectoryMap (parent-child mode) nests child resource groups under parent pages', () => {
  const result = buildScrapeDirectoryMap({
    scrapedAssets: SAMPLE_ASSETS,
    scrapedNetwork: [],
    storageChanges: [],
    messagingRecords: [],
    scriptEventsCount: 1,
    logFileName: 'session-scrape-log.txt',
    logFileSizeBytes: 512,
    zipOptions: DEFAULT_ZIP_OPTIONS,
    viewMode: 'parent-child',
  });

  assert.equal(result.totalFiles, 11);
  const parentPage = result.root.children?.find((c) => c.relationRole === 'parent-page');
  assert.ok(parentPage);
  assert.equal(parentPage.name, '127.0.0.1:3000/sandbox/shop');
  assert.equal(parentPage.fileCount, 3);

  const childGroupNames = (parentPage.children || []).map((c) => c.name);
  assert.ok(childGroupNames.includes('Documents & Snapshots'));
  assert.ok(childGroupNames.includes('Scripts & WASM'));
  assert.ok(childGroupNames.includes('Data, JSON & XHR'));
});

test('buildScrapeDirectoryMap reflects excluded zipOptions in real time', () => {
  const result = buildScrapeDirectoryMap({
    scrapedAssets: SAMPLE_ASSETS,
    scrapedNetwork: [],
    storageChanges: [],
    messagingRecords: [],
    scriptEventsCount: 0,
    logFileName: 'session-scrape-log.txt',
    logFileSizeBytes: 512,
    zipOptions: {
      ...DEFAULT_ZIP_OPTIONS,
      includeAssets: false,
      includeNetwork: false,
    },
    viewMode: 'archive',
  });

  assert.equal(result.excludedFiles, 5);
  assert.equal(result.includedFiles, 6);

  const assetsFolder = findDirMapNodeById(result.root, 'dir:assets');
  assert.ok(assetsFolder);
  assert.equal(assetsFolder.includedInZip, false);
  assert.equal(assetsFolder.excludedCount, 3);
});

test('buildScrapeDirectoryMap (by-page mode) groups resources by originating page, source bucket, and keeps file-count parity', () => {
  const assetsWithInitialDoc: ScrapedAssetRecord[] = [
    { ...SAMPLE_ASSETS[0], pageUrl: 'about:blank' },
    SAMPLE_ASSETS[1],
    SAMPLE_ASSETS[2],
  ];
  const archiveRes = buildScrapeDirectoryMap({
    scrapedAssets: assetsWithInitialDoc,
    scrapedNetwork: [],
    storageChanges: [],
    messagingRecords: [],
    scriptEventsCount: 0,
    logFileName: 'session-scrape-log.txt',
    logFileSizeBytes: 512,
    zipOptions: DEFAULT_ZIP_OPTIONS,
    viewMode: 'archive',
  });
  const byPageRes = buildScrapeDirectoryMap({
    scrapedAssets: assetsWithInitialDoc,
    scrapedNetwork: [],
    storageChanges: [],
    messagingRecords: [],
    scriptEventsCount: 0,
    logFileName: 'session-scrape-log.txt',
    logFileSizeBytes: 512,
    zipOptions: DEFAULT_ZIP_OPTIONS,
    viewMode: 'by-page',
  });

  assert.equal(byPageRes.totalFiles, archiveRes.totalFiles);
  assert.equal(findDirMapNodeById(byPageRes.root, 'dir:unassigned-page'), null);
  assert.ok(findDirMapNodeById(byPageRes.root, 'dir:127.0.0.1:3000/sandbox/shop.html'));

  const inlineBucket = findDirMapNodeById(byPageRes.root, 'dir:127.0.0.1:3000/sandbox/shop/inline-dom');
  assert.ok(inlineBucket);
  assert.equal(inlineBucket.fileCount, 1);
  assert.equal(inlineBucket.children?.[0]?.mappingHint, '→ assets/scripts/inline/inline-script-1.js');
});

test('buildScrapeDirectoryMap filters tree cleanly by searchQuery', () => {
  const result = buildScrapeDirectoryMap({
    scrapedAssets: SAMPLE_ASSETS,
    scrapedNetwork: [],
    storageChanges: [],
    messagingRecords: [],
    scriptEventsCount: 0,
    logFileName: 'session-scrape-log.txt',
    zipOptions: DEFAULT_ZIP_OPTIONS,
    viewMode: 'archive',
    searchQuery: 'catalog.json',
  });

  assert.equal(result.totalFiles, 1);
  assert.ok(findDirMapNodeById(result.root, 'file:ast-3'));
  assert.equal(findDirMapNodeById(result.root, 'file:ast-1'), null);
});

test('renderAsciiDirTree, buildDirMapJsonReport, and buildDirMapTextReport export valid structured reports', () => {
  const result = buildScrapeDirectoryMap({
    scrapedAssets: SAMPLE_ASSETS,
    scrapedNetwork: [],
    storageChanges: [],
    messagingRecords: [],
    scriptEventsCount: 1,
    logFileName: 'session-scrape-log.txt',
    logFileSizeBytes: 256,
    zipOptions: DEFAULT_ZIP_OPTIONS,
    viewMode: 'parent-child',
  });

  const ascii = renderAsciiDirTree(result.root);
  assert.ok(ascii.includes('resource-dependency-tree/'));
  assert.ok(ascii.includes('shop.html'));

  const jsonReport = buildDirMapJsonReport(result, {
    viewMode: 'parent-child',
    logFileName: 'session-scrape-log.txt',
    zipOptions: DEFAULT_ZIP_OPTIONS,
    exportedAt: '2026-12-14T23:00:00.000Z',
  });
  assert.equal(jsonReport.schemaVersion, 1);
  assert.equal(jsonReport.reportType, 'prismqa-scrape-directory-map');
  assert.equal(jsonReport.summary.totalFiles, 11);
  assert.ok(Array.isArray(jsonReport.tree.children));

  const textReport = buildDirMapTextReport(result, {
    viewMode: 'parent-child',
    logFileName: 'session-scrape-log.txt',
    zipOptions: DEFAULT_ZIP_OPTIONS,
    exportedAt: '2026-12-14T23:00:00.000Z',
  });
  assert.ok(textReport.includes('PrismQA Scraped Resources Directory Map Report'));
  assert.ok(textReport.includes('Resource Combination Mappings'));
  assert.ok(textReport.includes('assets/documents/127.0.0.1/shop.html'));
  assert.ok(textReport.includes('Source URL : http://127.0.0.1:3000/api/catalog.json'));
});
