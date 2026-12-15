import { shouldScrapeUrl } from './rules';
import type { ScrapeConfig, ScrapedAssetCategory } from './types';

export const ALL_ASSET_CATEGORIES: ScrapedAssetCategory[] = [
  'document',
  'stylesheet',
  'script',
  'image',
  'font',
  'media',
  'data',
  'other',
];

export const MIN_ASSET_SIZE_KB = 16;
export const DEFAULT_MAX_ASSET_SIZE_KB = 2048;
export const HARD_MAX_ASSET_SIZE_MB = 1024;
export const HARD_MAX_ASSET_SIZE_KB = HARD_MAX_ASSET_SIZE_MB * 1024;

const CATEGORY_FOLDER_MAP: Record<ScrapedAssetCategory, string> = {
  document: 'documents',
  stylesheet: 'stylesheets',
  script: 'scripts',
  image: 'images',
  font: 'fonts',
  media: 'media',
  data: 'data',
  other: 'other',
};

const MIME_EXT_MAP: Record<string, string> = {
  'text/html': '.html',
  'application/xhtml+xml': '.xhtml',
  'text/css': '.css',
  'text/javascript': '.js',
  'application/javascript': '.js',
  'application/x-javascript': '.js',
  'application/ecmascript': '.js',
  'application/json': '.json',
  'application/ld+json': '.json',
  'application/manifest+json': '.webmanifest',
  'application/xml': '.xml',
  'text/xml': '.xml',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'image/avif': '.avif',
  'font/woff2': '.woff2',
  'font/woff': '.woff',
  'font/ttf': '.ttf',
  'font/otf': '.otf',
  'application/font-woff2': '.woff2',
  'application/font-woff': '.woff',
  'application/vnd.ms-fontobject': '.eot',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'application/wasm': '.wasm',
  'application/pdf': '.pdf',
};

export function parseMaxAssetSizeMbToKb(
  rawMb: string | number,
): { valid: boolean; kb?: number; mb?: number; error?: string } {
  const num = typeof rawMb === 'number' ? rawMb : Number(String(rawMb ?? '').trim());
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, error: 'Enter a positive number in MB (e.g. 0.5, 5, 25, or 100).' };
  }
  if (num > HARD_MAX_ASSET_SIZE_MB) {
    return {
      valid: false,
      error: `Max per asset cannot exceed ${HARD_MAX_ASSET_SIZE_MB} MB.`,
    };
  }
  const kb = Math.round(num * 1024);
  if (kb < MIN_ASSET_SIZE_KB) {
    return {
      valid: false,
      error: `Minimum allowed size is ${(MIN_ASSET_SIZE_KB / 1024).toFixed(2)} MB (${MIN_ASSET_SIZE_KB} KB).`,
    };
  }
  return { valid: true, kb, mb: kb / 1024 };
}

export function formatMaxAssetSizeMb(kb?: number): string {
  const safeKb =
    typeof kb === 'number' && Number.isFinite(kb)
      ? Math.max(MIN_ASSET_SIZE_KB, Math.min(HARD_MAX_ASSET_SIZE_KB, Math.round(kb)))
      : DEFAULT_MAX_ASSET_SIZE_KB;
  const mb = safeKb / 1024;
  return Number.isInteger(mb) ? String(mb) : String(Number(mb.toFixed(2)));
}

export function resolveMaxAssetSizeBytes(config?: Partial<ScrapeConfig> | null): number {
  const normalized = normalizeScrapeConfig(config);
  return (normalized.maxAssetSizeKb || DEFAULT_MAX_ASSET_SIZE_KB) * 1024;
}

export function normalizeScrapeConfig(raw?: Partial<ScrapeConfig> | null): ScrapeConfig {
  const validCategories = Array.isArray(raw?.assetCategories)
    ? raw.assetCategories.filter((c): c is ScrapedAssetCategory => ALL_ASSET_CATEGORIES.includes(c))
    : [...ALL_ASSET_CATEGORIES];

  const rawMaxKb = typeof raw?.maxAssetSizeKb === 'number' && Number.isFinite(raw.maxAssetSizeKb)
    ? Math.round(raw.maxAssetSizeKb)
    : DEFAULT_MAX_ASSET_SIZE_KB;
  const maxAssetSizeKb = Math.max(MIN_ASSET_SIZE_KB, Math.min(HARD_MAX_ASSET_SIZE_KB, rawMaxKb));

  return {
    enabled: raw?.enabled !== false,
    captureNetworkPayloads: raw?.captureNetworkPayloads !== false,
    captureStorageChanges: raw?.captureStorageChanges !== false,
    captureMessaging: raw?.captureMessaging !== false,
    captureAssets: raw?.captureAssets !== false,
    assetCategories: validCategories.length > 0 ? Array.from(new Set(validCategories)) : [...ALL_ASSET_CATEGORIES],
    maxAssetSizeKb,
    writeExternalFile: raw?.writeExternalFile !== false,
    logFileName:
      typeof raw?.logFileName === 'string' && raw.logFileName.trim()
        ? raw.logFileName.trim()
        : 'session-scrape-log.txt',
    excludedUrlRules: Array.isArray(raw?.excludedUrlRules) ? raw.excludedUrlRules : [],
  };
}

export function normalizeMimeType(mimeType?: string): string {
  return (mimeType || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
}

export function isTextMimeType(mimeType: string): boolean {
  const clean = normalizeMimeType(mimeType);
  if (clean.startsWith('text/')) return true;
  if (clean === 'image/svg+xml') return true;
  return (
    clean.includes('javascript') ||
    clean.includes('json') ||
    clean.includes('xml') ||
    clean.includes('ecmascript') ||
    clean.includes('webmanifest') ||
    clean === 'application/x-www-form-urlencoded'
  );
}

export function isSafeRasterPreviewMime(mimeType: string): boolean {
  const clean = normalizeMimeType(mimeType);
  return clean === 'image/png' || clean === 'image/jpeg' || clean === 'image/webp' || clean === 'image/gif';
}

export function classifyAssetCategory(
  mimeType: string,
  url: string,
  cdpResourceType?: string,
): ScrapedAssetCategory {
  const mime = normalizeMimeType(mimeType);
  const cdp = (cdpResourceType || '').toLowerCase();
  const cleanUrl = (url || '').split('?')[0].split('#')[0].toLowerCase();

  if (mime === 'text/html' || mime === 'application/xhtml+xml' || cdp === 'document') return 'document';
  if (mime === 'text/css' || cdp === 'stylesheet' || cleanUrl.endsWith('.css')) return 'stylesheet';
  if (
    mime.includes('javascript') ||
    mime.includes('ecmascript') ||
    mime === 'application/wasm' ||
    cdp === 'script' ||
    /\.(m?js|cjs|ts|tsx|jsx|wasm)$/.test(cleanUrl)
  ) {
    return 'script';
  }
  if (
    mime.startsWith('image/') ||
    cdp === 'image' ||
    /\.(png|jpe?g|webp|gif|svg|ico|avif|bmp)$/.test(cleanUrl)
  ) {
    return 'image';
  }
  if (
    mime.startsWith('font/') ||
    mime.includes('font-') ||
    cdp === 'font' ||
    /\.(woff2?|ttf|otf|eot)$/.test(cleanUrl)
  ) {
    return 'font';
  }
  if (
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    cdp === 'media' ||
    /\.(mp4|webm|ogg|mp3|wav|m4a|m3u8)$/.test(cleanUrl)
  ) {
    return 'media';
  }
  if (
    mime.includes('json') ||
    mime.includes('xml') ||
    mime === 'text/csv' ||
    cdp === 'xhr' ||
    cdp === 'fetch' ||
    cdp === 'manifest' ||
    /\.(json|xml|csv|webmanifest|txt)$/.test(cleanUrl)
  ) {
    return 'data';
  }
  return 'other';
}

export function inferAssetExtension(
  mimeType: string,
  url: string,
  category: ScrapedAssetCategory,
): string {
  const mime = normalizeMimeType(mimeType);
  if (MIME_EXT_MAP[mime]) return MIME_EXT_MAP[mime];

  const cleanUrl = (url || '').split('?')[0].split('#')[0];
  const lastSeg = cleanUrl.split('/').pop() || '';
  const match = lastSeg.match(/(\.[a-zA-Z0-9]{1,8})$/);
  if (match) return match[1].toLowerCase();

  switch (category) {
    case 'document':
      return '.html';
    case 'stylesheet':
      return '.css';
    case 'script':
      return '.js';
    case 'image':
      return '.png';
    case 'font':
      return '.woff2';
    case 'media':
      return '.bin';
    case 'data':
      return '.json';
    default:
      return '.bin';
  }
}

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = (raw || '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .replace(/_{2,}/g, '_')
    .slice(0, 64);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

export function sanitizeZipEntryPath(rawPath: string): string {
  const normalized = (rawPath || '')
    .replace(/\\/g, '/')
    .replace(/\0/g, '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .map((seg) => sanitizeSegment(seg, 'item'));
  const joined = normalized.join('/');
  return joined ? joined.slice(0, 180) : 'item.bin';
}

export function buildSafeAssetArchivePath(
  url: string,
  category: ScrapedAssetCategory,
  mimeType: string,
  existingPaths: Set<string>,
  suggestedName?: string,
): { fileName: string; archivePath: string } {
  const folder = CATEGORY_FOLDER_MAP[category] || 'other';
  const ext = inferAssetExtension(mimeType, url, category);

  let hostSegment = 'inline';
  let baseName = suggestedName ? sanitizeSegment(suggestedName, 'resource') : 'resource';

  if (!suggestedName) {
    if (url.startsWith('data:')) {
      hostSegment = 'data-uri';
      baseName = `embedded${ext}`;
    } else {
      try {
        const parsed = new URL(url);
        hostSegment = sanitizeSegment(parsed.hostname.replace(/:/g, '_'), 'host');
        const pathParts = parsed.pathname.split('/').filter(Boolean);
        const lastPart = pathParts[pathParts.length - 1] || (category === 'document' ? 'index' : 'resource');
        baseName = sanitizeSegment(lastPart, 'resource');
      } catch {
        hostSegment = 'resource';
        baseName = 'asset';
      }
    }
  }

  if (!/\.[a-zA-Z0-9]{1,10}$/.test(baseName)) {
    baseName = `${baseName}${ext}`;
  }

  const baseArchive = sanitizeZipEntryPath(`assets/${folder}/${hostSegment}/${baseName}`);
  let candidate = baseArchive;
  let counter = 2;
  const dotIdx = baseArchive.lastIndexOf('.');
  const stem = dotIdx > baseArchive.lastIndexOf('/') ? baseArchive.slice(0, dotIdx) : baseArchive;
  const suffix = dotIdx > baseArchive.lastIndexOf('/') ? baseArchive.slice(dotIdx) : '';

  while (existingPaths.has(candidate)) {
    candidate = `${stem}-${counter}${suffix}`;
    counter += 1;
  }

  const finalFileName = candidate.split('/').pop() || baseName;
  return { fileName: finalFileName, archivePath: candidate };
}

export function shouldCaptureAsset(
  url: string,
  category: ScrapedAssetCategory,
  sizeBytes: number,
  config: ScrapeConfig,
): boolean {
  const normalized = normalizeScrapeConfig(config);
  if (!normalized.enabled || !normalized.captureAssets) return false;
  if (sizeBytes < 0 || sizeBytes > (normalized.maxAssetSizeKb || DEFAULT_MAX_ASSET_SIZE_KB) * 1024) {
    return false;
  }
  if (normalized.assetCategories && !normalized.assetCategories.includes(category)) {
    return false;
  }
  if (!url.startsWith('data:') && !url.startsWith('inline:') && !shouldScrapeUrl(url, normalized)) {
    return false;
  }
  return true;
}
