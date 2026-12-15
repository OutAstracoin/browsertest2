import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDefaultScrapeConfig } from '../src/shared/defaults';
import { ScrapeLogger } from './scraper';
import { buildZipArchive, computeCrc32, parseZipEntries } from './zipBuilder';

test('computeCrc32 matches standard IEEE 802.3 test vector', () => {
  // Standard check value for ASCII "123456789" is 0xCBF43926
  assert.equal(computeCrc32(Buffer.from('123456789', 'ascii')), 0xcbf43926);
});

test('buildZipArchive creates valid PKZIP archive with DEFLATE text, STORE binary, deduplication, and ZIP-slip neutralization', () => {
  const repetitiveText = 'PrismQA scraped HTML document payload line.\n'.repeat(40);
  const pngLikeBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);

  const zipBuf = buildZipArchive([
    { path: 'manifest.json', data: repetitiveText },
    { path: 'assets/images/logo.png', data: pngLikeBytes },
    { path: '../../etc/passwd', data: 'neutralized-traversal' },
    { path: 'manifest.json', data: '{"duplicate":true}' },
  ]);

  // Verify PKZIP magic bytes
  assert.equal(zipBuf.readUInt32LE(0), 0x04034b50);

  const parsed = parseZipEntries(zipBuf);
  assert.equal(parsed.length, 4);

  const byPath = new Map(parsed.map((e) => [e.path, e]));

  const manifest = byPath.get('manifest.json');
  assert.ok(manifest);
  assert.equal(manifest.compressionMethod, 8); // DEFLATE used on compressible text
  assert.equal(manifest.content.toString('utf8'), repetitiveText);

  const png = byPath.get('assets/images/logo.png');
  assert.ok(png);
  assert.equal(png.compressionMethod, 0); // STORE used for PNG
  assert.deepEqual(png.content, pngLikeBytes);

  const traversal = byPath.get('etc/passwd');
  assert.ok(traversal, 'Traversal path should be stripped of ../ prefixes');
  assert.equal(traversal.content.toString('utf8'), 'neutralized-traversal');

  const duplicate = byPath.get('manifest-2.json');
  assert.ok(duplicate, 'Duplicate path should be deterministically renamed');
  assert.equal(duplicate.content.toString('utf8'), '{"duplicate":true}');
});

test('ScrapeLogger captures assets, deduplicates, blocks SVG raster preview, and exports complete redacted ZIP bundle', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-scrape-zip-'));
  try {
    const logger = new ScrapeLogger(tmpDir);
    const cfg = createDefaultScrapeConfig();

    // Record HTML document asset
    const htmlBuf = Buffer.from('<!doctype html><html><body><h1>Sandbox</h1></body></html>', 'utf8');
    const htmlRecord = logger.recordScrapedAsset(
      {
        url: 'http://127.0.0.1:3000/sandbox/shop',
        pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
        mimeType: 'text/html; charset=utf-8',
        data: htmlBuf,
        source: 'dom-snapshot',
        suggestedName: 'rendered-dom.html',
      },
      cfg,
    );
    assert.ok(htmlRecord);
    assert.equal(htmlRecord.category, 'document');
    assert.ok(htmlRecord.previewText?.includes('<h1>Sandbox</h1>'));
    assert.equal(htmlRecord.previewDataUrl, undefined);

    // Duplicate identical asset should refresh existing entry without doubling count
    const htmlDuplicate = logger.recordScrapedAsset(
      {
        url: 'http://127.0.0.1:3000/sandbox/shop',
        pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
        mimeType: 'text/html',
        data: htmlBuf,
        source: 'dom-snapshot',
      },
      cfg,
    );
    assert.equal(htmlDuplicate?.id, htmlRecord.id);
    assert.equal(logger.scrapedAssets.length, 1);

    // Record small PNG (gets safe raster previewDataUrl) and SVG (text preview only, NO previewDataUrl)
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const pngRecord = logger.recordScrapedAsset(
      {
        url: 'http://127.0.0.1:3000/static/badge.png',
        pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
        mimeType: 'image/png',
        data: pngBuf,
        source: 'cdp-network',
      },
      cfg,
    );
    assert.ok(pngRecord?.previewDataUrl?.startsWith('data:image/png;base64,'));

    const svgRecord = logger.recordScrapedAsset(
      {
        url: 'http://127.0.0.1:3000/static/icon.svg',
        pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
        mimeType: 'image/svg+xml',
        data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>', 'utf8'),
        source: 'dom-inline',
      },
      cfg,
    );
    assert.ok(svgRecord);
    assert.equal(svgRecord.previewDataUrl, undefined);
    assert.ok(svgRecord.previewText?.includes('<svg'));

    // Record a scraped network payload with a sensitive Authorization header to verify redaction
    logger.recordScrapedNetwork(
      {
        id: 'net-1',
        timestamp: new Date().toISOString(),
        direction: 'received',
        method: 'GET',
        url: 'http://127.0.0.1:3000/api/items',
        status: 200,
        headers: {
          authorization: 'Bearer super-secret-token-12345',
          accept: 'application/json',
        },
        bodySnippet: '{"items":[1,2,3]}',
        sizeBytes: 17,
      },
      true,
      cfg.logFileName,
    );

    logger.recordStorageChange(
      {
        id: 'st-1',
        timestamp: new Date().toISOString(),
        url: 'http://127.0.0.1:3000/sandbox/shop',
        storageType: 'localStorage',
        operation: 'set',
        key: 'theme',
        newValue: 'dark',
      },
      true,
      cfg.logFileName,
    );

    const bundle = logger.buildScrapeZipBundle(
      {
        includeAssets: true,
        includeNetwork: true,
        includeStorage: true,
        includeMessaging: true,
        includeScripts: true,
        includeLogFile: true,
      },
      cfg,
      { activeProfileName: 'Default QA', currentUrl: 'http://127.0.0.1:3000/sandbox/shop' },
    );

    assert.ok(bundle.buffer.length > 0);
    assert.ok(bundle.fileName.endsWith('.zip'));
    assert.ok(bundle.entryCount >= 8);

    const parsed = parseZipEntries(bundle.buffer);
    const byPath = new Map(parsed.map((e) => [e.path, e]));

    assert.ok(byPath.has('manifest.json'));
    assert.ok(byPath.has('README.txt'));
    assert.ok(byPath.has('data/assets-index.json'));
    assert.ok(byPath.has('data/network-payloads.json'));
    assert.ok(byPath.has('data/storage-changes.json'));
    assert.ok(byPath.has(`logs/${cfg.logFileName}`));
    assert.ok(byPath.has(htmlRecord.archivePath));
    assert.ok(byPath.has(pngRecord!.archivePath));
    assert.ok(byPath.has(svgRecord.archivePath));

    assert.equal(byPath.get(htmlRecord.archivePath)!.content.toString('utf8'), htmlBuf.toString('utf8'));
    assert.deepEqual(byPath.get(pngRecord!.archivePath)!.content, pngBuf);

    // Ensure sensitive bearer token was redacted in exported network payloads JSON
    const netJson = byPath.get('data/network-payloads.json')!.content.toString('utf8');
    const netRows = JSON.parse(netJson) as Array<{ headers: Record<string, string> }>;
    assert.equal(netJson.includes('super-secret-token-12345'), false);
    assert.ok(netRows[0].headers.authorization);
    assert.notEqual(netRows[0].headers.authorization, 'Bearer super-secret-token-12345');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ScrapeLogger respects custom maxAssetSizeKb limits above 5 MB for large assets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-scrape-large-'));
  try {
    const logger = new ScrapeLogger(tmpDir);
    const baseCfg = createDefaultScrapeConfig();
    const sixMbBuffer = Buffer.alloc(6 * 1024 * 1024, 0x41);

    // Rejected under default 2 MB limit
    const rejected = logger.recordScrapedAsset(
      {
        url: 'http://127.0.0.1:3000/media/clip.bin',
        pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
        mimeType: 'application/octet-stream',
        data: sixMbBuffer,
        source: 'cdp-network',
      },
      baseCfg,
    );
    assert.equal(rejected, null);
    assert.equal(logger.scrapedAssets.length, 0);

    // Captured cleanly when user configures custom 10 MB limit (10240 KB)
    const customCfg = { ...baseCfg, maxAssetSizeKb: 10 * 1024 };
    const captured = logger.recordScrapedAsset(
      {
        url: 'http://127.0.0.1:3000/media/clip.bin',
        pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
        mimeType: 'application/octet-stream',
        data: sixMbBuffer,
        source: 'cdp-network',
      },
      customCfg,
    );
    assert.ok(captured);
    assert.equal(captured.sizeBytes, 6 * 1024 * 1024);
    assert.equal(logger.scrapedAssets.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
