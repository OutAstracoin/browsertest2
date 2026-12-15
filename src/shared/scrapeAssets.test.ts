import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_ASSET_CATEGORIES,
  buildSafeAssetArchivePath,
  classifyAssetCategory,
  formatMaxAssetSizeMb,
  HARD_MAX_ASSET_SIZE_KB,
  inferAssetExtension,
  isSafeRasterPreviewMime,
  isTextMimeType,
  normalizeScrapeConfig,
  parseMaxAssetSizeMbToKb,
  resolveMaxAssetSizeBytes,
  sanitizeZipEntryPath,
  shouldCaptureAsset,
} from './scrapeAssets';
import type { ScrapeConfig } from './types';

test('classifyAssetCategory distinguishes documents, stylesheets, scripts, images, fonts, media, and data', () => {
  assert.equal(classifyAssetCategory('text/html; charset=utf-8', 'https://example.com/'), 'document');
  assert.equal(classifyAssetCategory('text/css', 'https://example.com/app.css'), 'stylesheet');
  assert.equal(classifyAssetCategory('application/javascript', 'https://example.com/bundle.js'), 'script');
  assert.equal(classifyAssetCategory('application/wasm', 'https://example.com/engine.wasm'), 'script');
  assert.equal(classifyAssetCategory('image/png', 'https://example.com/logo.png'), 'image');
  assert.equal(classifyAssetCategory('image/svg+xml', 'https://example.com/icon.svg'), 'image');
  assert.equal(classifyAssetCategory('font/woff2', 'https://example.com/inter.woff2'), 'font');
  assert.equal(classifyAssetCategory('video/mp4', 'https://example.com/demo.mp4'), 'media');
  assert.equal(classifyAssetCategory('application/json', 'https://example.com/api/items'), 'data');
  assert.equal(classifyAssetCategory('application/octet-stream', 'https://example.com/blob'), 'other');
});

test('isSafeRasterPreviewMime blocks SVG/HTML and permits safe raster formats only', () => {
  assert.equal(isSafeRasterPreviewMime('image/png'), true);
  assert.equal(isSafeRasterPreviewMime('image/jpeg'), true);
  assert.equal(isSafeRasterPreviewMime('image/webp'), true);
  assert.equal(isSafeRasterPreviewMime('image/gif'), true);
  assert.equal(isSafeRasterPreviewMime('image/svg+xml'), false);
  assert.equal(isSafeRasterPreviewMime('text/html'), false);

  assert.equal(isTextMimeType('image/svg+xml'), true);
  assert.equal(isTextMimeType('text/css; charset=utf-8'), true);
  assert.equal(isTextMimeType('application/json'), true);
  assert.equal(isTextMimeType('image/png'), false);
});

test('inferAssetExtension picks MIME extension or URL fallback', () => {
  assert.equal(inferAssetExtension('text/css; charset=utf-8', 'https://example.com/style', 'stylesheet'), '.css');
  assert.equal(inferAssetExtension('image/webp', 'https://example.com/photo', 'image'), '.webp');
  assert.equal(inferAssetExtension('application/octet-stream', 'https://example.com/data.parquet?v=1', 'other'), '.parquet');
  assert.equal(inferAssetExtension('application/octet-stream', 'https://example.com/raw', 'font'), '.woff2');
});

test('sanitizeZipEntryPath neutralizes ZIP-slip traversal, null bytes, and Windows separators', () => {
  assert.equal(sanitizeZipEntryPath('../../etc/passwd'), 'etc/passwd');
  assert.equal(sanitizeZipEntryPath('..\\..\\windows\\system32\\cmd.exe'), 'windows/system32/cmd.exe');
  assert.equal(sanitizeZipEntryPath('/leading/slash/file\0.txt'), 'leading/slash/file.txt');
  assert.equal(sanitizeZipEntryPath('../../../'), 'item.bin');
  assert.equal(sanitizeZipEntryPath('assets/images/example.com/logo.png'), 'assets/images/example.com/logo.png');
});

test('buildSafeAssetArchivePath structures paths cleanly and deduplicates collisions', () => {
  const seen = new Set<string>();
  const first = buildSafeAssetArchivePath('https://cdn.example.com/img/hero.png?w=800', 'image', 'image/png', seen);
  assert.equal(first.archivePath, 'assets/images/cdn.example.com/hero.png');
  assert.equal(first.fileName, 'hero.png');
  seen.add(first.archivePath);

  const second = buildSafeAssetArchivePath('https://cdn.example.com/other/hero.png', 'image', 'image/png', seen);
  assert.equal(second.archivePath, 'assets/images/cdn.example.com/hero-2.png');
  assert.equal(second.fileName, 'hero-2.png');
  seen.add(second.archivePath);

  const inline = buildSafeAssetArchivePath('data:image/png;base64,AAA=', 'image', 'image/png', seen);
  assert.equal(inline.archivePath, 'assets/images/data-uri/embedded.png');
});

test('normalizeScrapeConfig clamps maxAssetSizeKb up to 1024 MB and fills defaults', () => {
  const customLarge = normalizeScrapeConfig({
    enabled: true,
    maxAssetSizeKb: 25 * 1024, // 25 MB custom limit
    assetCategories: ['image', 'stylesheet'],
  });
  assert.equal(customLarge.maxAssetSizeKb, 25600);
  assert.equal(resolveMaxAssetSizeBytes(customLarge), 25 * 1024 * 1024);
  assert.deepEqual(customLarge.assetCategories, ['image', 'stylesheet']);
  assert.equal(customLarge.captureAssets, true);

  const clampedMax = normalizeScrapeConfig({
    enabled: true,
    maxAssetSizeKb: 99999999,
  });
  assert.equal(clampedMax.maxAssetSizeKb, HARD_MAX_ASSET_SIZE_KB);

  const fallback = normalizeScrapeConfig(undefined);
  assert.deepEqual(fallback.assetCategories, ALL_ASSET_CATEGORIES);
  assert.equal(fallback.maxAssetSizeKb, 2048);
});

test('parseMaxAssetSizeMbToKb and formatMaxAssetSizeMb handle integers, decimals, and invalid inputs', () => {
  assert.deepEqual(parseMaxAssetSizeMbToKb('15'), { valid: true, kb: 15360, mb: 15 });
  assert.deepEqual(parseMaxAssetSizeMbToKb('2.5'), { valid: true, kb: 2560, mb: 2.5 });
  assert.deepEqual(parseMaxAssetSizeMbToKb('0.5'), { valid: true, kb: 512, mb: 0.5 });
  assert.equal(parseMaxAssetSizeMbToKb('0').valid, false);
  assert.equal(parseMaxAssetSizeMbToKb('-10').valid, false);
  assert.equal(parseMaxAssetSizeMbToKb('2048').valid, false);
  assert.equal(parseMaxAssetSizeMbToKb('abc').valid, false);

  assert.equal(formatMaxAssetSizeMb(512), '0.5');
  assert.equal(formatMaxAssetSizeMb(2048), '2');
  assert.equal(formatMaxAssetSizeMb(2560), '2.5');
  assert.equal(formatMaxAssetSizeMb(15360), '15');
});

test('shouldCaptureAsset enforces master toggle, category filter, size cap, and URL exclusions', () => {
  const baseCfg: ScrapeConfig = normalizeScrapeConfig({
    enabled: true,
    captureAssets: true,
    assetCategories: ['document', 'image'],
    maxAssetSizeKb: 64,
    excludedUrlRules: [{ id: 'r1', pattern: '*.analytics.test', enabled: true }],
  });

  assert.equal(shouldCaptureAsset('https://app.test/logo.png', 'image', 4096, baseCfg), true);
  assert.equal(shouldCaptureAsset('https://app.test/app.js', 'script', 4096, baseCfg), false);
  assert.equal(shouldCaptureAsset('https://app.test/huge.png', 'image', 100 * 1024, baseCfg), false);
  assert.equal(shouldCaptureAsset('https://cdn.analytics.test/pixel.png', 'image', 512, baseCfg), false);
  assert.equal(shouldCaptureAsset('data:image/png;base64,abc', 'image', 512, baseCfg), true);
  assert.equal(
    shouldCaptureAsset('https://app.test/logo.png', 'image', 512, { ...baseCfg, captureAssets: false }),
    false,
  );
});
