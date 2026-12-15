import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { redactAuthorizationHeaders } from '../src/shared/oauth';
import { formatExternalScrapeLogLine, sanitizeLogFileName } from '../src/shared/rules';
import {
  buildSafeAssetArchivePath,
  classifyAssetCategory,
  isSafeRasterPreviewMime,
  isTextMimeType,
  normalizeMimeType,
  normalizeScrapeConfig,
  resolveMaxAssetSizeBytes,
  shouldCaptureAsset,
} from '../src/shared/scrapeAssets';
import type {
  MessagingRecord,
  ScrapeConfig,
  ScrapeZipExportOptions,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  ScriptCompilationEvent,
  StorageChangeRecord,
} from '../src/shared/types';
import { buildZipArchive, type ZipInputEntry } from './zipBuilder';

const MAX_SCRAPED_ASSETS = 200;
const BASE_TOTAL_ASSET_BYTES = 64 * 1024 * 1024; // 64 MB default memory budget
const HARD_TOTAL_ASSET_BYTES = 512 * 1024 * 1024; // 512 MB hard ceiling when user sets large custom MB limits
const MAX_LOG_FILE_ZIP_BYTES = 10 * 1024 * 1024; // 10 MB cap when embedding external log in ZIP

export interface RawScrapedAssetInput {
  url: string;
  pageUrl: string;
  mimeType: string;
  cdpResourceType?: string;
  data: Buffer;
  source: ScrapedAssetRecord['source'];
  status?: number;
  suggestedName?: string;
}

export class ScrapeLogger {
  private scrapesDir: string;
  public scrapedNetwork: ScrapedNetworkRecord[] = [];
  public storageChanges: StorageChangeRecord[] = [];
  public messagingRecords: MessagingRecord[] = [];
  public scriptEvents: ScriptCompilationEvent[] = [];
  public scrapedAssets: ScrapedAssetRecord[] = [];
  private assetBuffers = new Map<string, Buffer>();
  private assetDedupeIndex = new Map<string, string>();
  private totalAssetBytes = 0;

  constructor(baseDir?: string) {
    this.scrapesDir = path.resolve(baseDir || path.join(process.cwd(), 'data', 'scrapes'));
    fs.mkdirSync(this.scrapesDir, { recursive: true });
  }

  public getSafeLogPath(fileName: string): string {
    const safeName = sanitizeLogFileName(fileName);
    const resolved = path.resolve(this.scrapesDir, safeName);
    if (!resolved.startsWith(this.scrapesDir + path.sep)) {
      throw new Error('Invalid scrape log filename path');
    }
    return resolved;
  }

  public appendToExternalFile(
    fileName: string,
    entry: {
      timestamp: string;
      category: string;
      url: string;
      summary: string;
      detail?: string;
    },
  ): void {
    try {
      const targetPath = this.getSafeLogPath(fileName);
      const line = formatExternalScrapeLogLine(entry);
      fs.appendFileSync(targetPath, `${line}\n`, 'utf8');
    } catch {
      // Non-fatal file write failure
    }
  }

  public readExternalLogTail(fileName: string, maxBytes = 65536): { fileName: string; filePath: string; content: string; sizeBytes: number } {
    const targetPath = this.getSafeLogPath(fileName);
    const safeName = path.basename(targetPath);
    if (!fs.existsSync(targetPath)) {
      return {
        fileName: safeName,
        filePath: targetPath,
        content: '',
        sizeBytes: 0,
      };
    }
    const stat = fs.statSync(targetPath);
    const sizeBytes = stat.size;
    if (sizeBytes === 0) {
      return { fileName: safeName, filePath: targetPath, content: '', sizeBytes: 0 };
    }
    const readLen = Math.min(sizeBytes, maxBytes);
    const startOffset = Math.max(0, sizeBytes - readLen);
    const fd = fs.openSync(targetPath, 'r');
    try {
      const buf = Buffer.alloc(readLen);
      fs.readSync(fd, buf, 0, readLen, startOffset);
      return {
        fileName: safeName,
        filePath: targetPath,
        content: buf.toString('utf8'),
        sizeBytes,
      };
    } finally {
      fs.closeSync(fd);
    }
  }

  public clearExternalFile(fileName: string): void {
    const targetPath = this.getSafeLogPath(fileName);
    if (fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, '', 'utf8');
    }
  }

  public recordScrapedNetwork(record: ScrapedNetworkRecord, writeFile: boolean, fileName: string): void {
    this.scrapedNetwork.unshift(record);
    if (this.scrapedNetwork.length > 250) this.scrapedNetwork.length = 250;
    if (writeFile) {
      this.appendToExternalFile(fileName, {
        timestamp: record.timestamp,
        category: `HTTP:${record.method}:${record.status ?? '-'}`,
        url: record.url,
        summary: `bytes=${record.sizeBytes}`,
        detail: record.bodySnippet,
      });
    }
  }

  public recordStorageChange(record: StorageChangeRecord, writeFile: boolean, fileName: string): void {
    this.storageChanges.unshift(record);
    if (this.storageChanges.length > 250) this.storageChanges.length = 250;
    if (writeFile) {
      this.appendToExternalFile(fileName, {
        timestamp: record.timestamp,
        category: `STORAGE:${record.storageType}:${record.operation}`,
        url: record.url,
        summary: `key=${record.key}`,
        detail: [
          record.oldValue ? `old=${record.oldValue}` : '',
          record.newValue ? `new=${record.newValue}` : '',
          record.detail || '',
        ]
          .filter(Boolean)
          .join(' '),
      });
    }
  }

  public recordMessaging(record: MessagingRecord, writeFile: boolean, fileName: string): void {
    this.messagingRecords.unshift(record);
    if (this.messagingRecords.length > 250) this.messagingRecords.length = 250;
    if (writeFile) {
      this.appendToExternalFile(fileName, {
        timestamp: record.timestamp,
        category: `MSG:${record.transport}:${record.direction}`,
        url: record.url,
        summary: record.opcode ? `opcode=${record.opcode}` : 'frame',
        detail: record.payload,
      });
    }
  }

  public recordScriptEvent(event: ScriptCompilationEvent, writeFile: boolean, fileName: string): void {
    this.scriptEvents.unshift(event);
    if (this.scriptEvents.length > 250) this.scriptEvents.length = 250;
    if (writeFile) {
      this.appendToExternalFile(fileName, {
        timestamp: event.timestamp,
        category: `SCRIPT:${event.kind}:${event.blocked ? 'BLOCKED' : 'OBSERVED'}`,
        url: event.url,
        summary: `${event.language} (${event.lengthBytes}B)${event.sourceMapUrl ? ` sourcemap=${event.sourceMapUrl}` : ''}`,
        detail: event.snippet,
      });
    }
  }

  public recordScrapedAsset(input: RawScrapedAssetInput, rawConfig: ScrapeConfig): ScrapedAssetRecord | null {
    const config = normalizeScrapeConfig(rawConfig);
    const mimeType = normalizeMimeType(input.mimeType);
    const category = classifyAssetCategory(mimeType, input.url, input.cdpResourceType);
    const data = input.data;

    if (!shouldCaptureAsset(input.url, category, data.length, config)) {
      return null;
    }

    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    const dedupeKey = `${input.url}::${sha256}`;
    const existingId = this.assetDedupeIndex.get(dedupeKey);
    if (existingId) {
      const existingIdx = this.scrapedAssets.findIndex((a) => a.id === existingId);
      if (existingIdx >= 0) {
        const existing = this.scrapedAssets[existingIdx];
        const refreshed: ScrapedAssetRecord = {
          ...existing,
          timestamp: new Date().toISOString(),
        };
        this.scrapedAssets.splice(existingIdx, 1);
        this.scrapedAssets.unshift(refreshed);
        return refreshed;
      }
      this.assetDedupeIndex.delete(dedupeKey);
    }

    // Evict oldest entries if count or dynamic total byte budget is exceeded
    const perAssetMaxBytes = resolveMaxAssetSizeBytes(config);
    const effectiveTotalBudget = Math.max(
      BASE_TOTAL_ASSET_BYTES,
      Math.min(HARD_TOTAL_ASSET_BYTES, perAssetMaxBytes * 4),
    );
    while (
      this.scrapedAssets.length > 0 &&
      (this.scrapedAssets.length >= MAX_SCRAPED_ASSETS || this.totalAssetBytes + data.length > effectiveTotalBudget)
    ) {
      const oldest = this.scrapedAssets.pop();
      if (oldest) {
        const oldBuf = this.assetBuffers.get(oldest.id);
        if (oldBuf) {
          this.totalAssetBytes = Math.max(0, this.totalAssetBytes - oldBuf.length);
          this.assetBuffers.delete(oldest.id);
        }
        this.assetDedupeIndex.delete(`${oldest.url}::${oldest.sha256}`);
      }
    }

    const existingPaths = new Set(this.scrapedAssets.map((a) => a.archivePath));
    const { fileName, archivePath } = buildSafeAssetArchivePath(
      input.url,
      category,
      mimeType,
      existingPaths,
      input.suggestedName,
    );
    const isBinary = !isTextMimeType(mimeType);
    const previewText = !isBinary ? data.toString('utf8').slice(0, 600) : undefined;
    const previewDataUrl =
      isSafeRasterPreviewMime(mimeType) && data.length > 0 && data.length <= 64 * 1024
        ? `data:${mimeType};base64,${data.toString('base64')}`
        : undefined;

    const record: ScrapedAssetRecord = {
      id: `ast-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      url: input.url,
      pageUrl: input.pageUrl,
      category,
      mimeType,
      fileName,
      archivePath,
      sizeBytes: data.length,
      sha256,
      source: input.source,
      isBinary,
      previewText,
      previewDataUrl,
      status: input.status,
    };

    this.scrapedAssets.unshift(record);
    this.assetBuffers.set(record.id, data);
    this.assetDedupeIndex.set(dedupeKey, record.id);
    this.totalAssetBytes += data.length;

    if (config.writeExternalFile) {
      this.appendToExternalFile(config.logFileName, {
        timestamp: record.timestamp,
        category: `ASSET:${record.category.toUpperCase()}:${record.source}`,
        url: record.url,
        summary: `path=${record.archivePath} mime=${record.mimeType} bytes=${record.sizeBytes}`,
      });
    }

    return record;
  }

  public getAssetPayload(id: string): { record: ScrapedAssetRecord; data: Buffer } | null {
    const record = this.scrapedAssets.find((a) => a.id === id);
    if (!record) return null;
    const data = this.assetBuffers.get(id);
    if (!data) return null;
    return { record, data };
  }

  public deleteAsset(id: string): boolean {
    const idx = this.scrapedAssets.findIndex((a) => a.id === id);
    if (idx < 0) return false;
    const [removed] = this.scrapedAssets.splice(idx, 1);
    const buf = this.assetBuffers.get(id);
    if (buf) {
      this.totalAssetBytes = Math.max(0, this.totalAssetBytes - buf.length);
      this.assetBuffers.delete(id);
    }
    this.assetDedupeIndex.delete(`${removed.url}::${removed.sha256}`);
    return true;
  }

  public getAssetStats(): { count: number; totalBytes: number; byCategory: Record<string, number> } {
    const byCategory: Record<string, number> = {};
    for (const asset of this.scrapedAssets) {
      byCategory[asset.category] = (byCategory[asset.category] || 0) + 1;
    }
    return {
      count: this.scrapedAssets.length,
      totalBytes: this.totalAssetBytes,
      byCategory,
    };
  }

  public buildScrapeZipBundle(
    options: ScrapeZipExportOptions,
    rawConfig: ScrapeConfig,
    extra?: { activeProfileName?: string; currentUrl?: string },
  ): { buffer: Buffer; fileName: string; entryCount: number; totalBytes: number } {
    const config = normalizeScrapeConfig(rawConfig);
    const exportedAt = new Date().toISOString();
    const entries: ZipInputEntry[] = [];

    const includedAssets = options.includeAssets ? [...this.scrapedAssets] : [];
    const includedNetwork = options.includeNetwork
      ? this.scrapedNetwork.map((item) => ({
          ...item,
          headers: redactAuthorizationHeaders(item.headers || {}),
        }))
      : [];
    const includedStorage = options.includeStorage ? [...this.storageChanges] : [];
    const includedMessaging = options.includeMessaging ? [...this.messagingRecords] : [];
    const includedScripts = options.includeScripts ? [...this.scriptEvents] : [];

    const manifest = {
      schemaVersion: 1,
      exportedAt,
      profileName: extra?.activeProfileName || 'Default',
      currentUrl: extra?.currentUrl || '',
      options,
      counts: {
        assets: includedAssets.length,
        networkPayloads: includedNetwork.length,
        storageChanges: includedStorage.length,
        messagingRecords: includedMessaging.length,
        scriptEvents: includedScripts.length,
      },
      assetsIndex: includedAssets.map((a) => ({
        id: a.id,
        url: a.url,
        pageUrl: a.pageUrl,
        category: a.category,
        mimeType: a.mimeType,
        archivePath: a.archivePath,
        sizeBytes: a.sizeBytes,
        sha256: a.sha256,
        source: a.source,
        timestamp: a.timestamp,
      })),
    };

    entries.push({
      path: 'manifest.json',
      data: JSON.stringify(manifest, null, 2),
    });

    entries.push({
      path: 'README.txt',
      data: [
        'PrismQA Complete Scrape Archive',
        `Exported At: ${exportedAt}`,
        `Profile: ${manifest.profileName}`,
        `Active URL: ${manifest.currentUrl || 'N/A'}`,
        '',
        'Archive Contents:',
        `- manifest.json (complete index and SHA-256 digests)`,
        `- assets/ (${includedAssets.length} scraped page assets & resources)`,
        `- data/network-payloads.json (${includedNetwork.length} HTTP records, auth headers redacted)`,
        `- data/storage-changes.json (${includedStorage.length} storage/cookie/worker events)`,
        `- data/messaging-records.json (${includedMessaging.length} WebSocket/messaging frames)`,
        `- data/script-events.json (${includedScripts.length} script/WASM compilation events)`,
        `- logs/ (external scrape log file when enabled)`,
      ].join('\n'),
    });

    if (options.includeAssets) {
      entries.push({
        path: 'data/assets-index.json',
        data: JSON.stringify(manifest.assetsIndex, null, 2),
      });
      for (const asset of includedAssets) {
        const buf = this.assetBuffers.get(asset.id);
        if (buf) {
          entries.push({
            path: asset.archivePath,
            data: buf,
            modifiedAt: new Date(asset.timestamp),
          });
        }
      }
    }

    if (options.includeNetwork) {
      entries.push({
        path: 'data/network-payloads.json',
        data: JSON.stringify(includedNetwork, null, 2),
      });
    }

    if (options.includeStorage) {
      entries.push({
        path: 'data/storage-changes.json',
        data: JSON.stringify(includedStorage, null, 2),
      });
    }

    if (options.includeMessaging) {
      entries.push({
        path: 'data/messaging-records.json',
        data: JSON.stringify(includedMessaging, null, 2),
      });
    }

    if (options.includeScripts) {
      entries.push({
        path: 'data/script-events.json',
        data: JSON.stringify(includedScripts, null, 2),
      });
    }

    if (options.includeLogFile) {
      const logTail = this.readExternalLogTail(config.logFileName, MAX_LOG_FILE_ZIP_BYTES);
      entries.push({
        path: `logs/${logTail.fileName}`,
        data: logTail.content,
      });
    }

    const buffer = buildZipArchive(entries);
    const stamp = exportedAt.replace(/[:.]/g, '-').slice(0, 19);
    return {
      buffer,
      fileName: `prismqa-scrape-bundle-${stamp}.zip`,
      entryCount: entries.length,
      totalBytes: buffer.length,
    };
  }

  public clearMemory(target: 'network' | 'storage' | 'messaging' | 'scripts' | 'assets' | 'all'): void {
    if (target === 'network' || target === 'all') this.scrapedNetwork.length = 0;
    if (target === 'storage' || target === 'all') this.storageChanges.length = 0;
    if (target === 'messaging' || target === 'all') this.messagingRecords.length = 0;
    if (target === 'scripts' || target === 'all') this.scriptEvents.length = 0;
    if (target === 'assets' || target === 'all') {
      this.scrapedAssets.length = 0;
      this.assetBuffers.clear();
      this.assetDedupeIndex.clear();
      this.totalAssetBytes = 0;
    }
  }
}

