import { redactAuthorizationHeaders } from '../src/shared/oauth';
import { normalizeScrapeConfig } from '../src/shared/scrapeAssets';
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

export const MAX_LOG_FILE_ZIP_BYTES = 10 * 1024 * 1024; // 10 MB cap when embedding external log in ZIP

export interface ScrapeZipBuildInput {
  scrapedAssets: ScrapedAssetRecord[];
  assetBuffers: Map<string, Buffer>;
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  scriptEvents: ScriptCompilationEvent[];
  options: ScrapeZipExportOptions;
  rawConfig: ScrapeConfig;
  activeProfileName?: string;
  currentUrl?: string;
  readExternalLogTail?: (
    fileName: string,
    maxBytes: number,
  ) => { fileName: string; content: string };
}

export function buildScrapeArchiveBundle(input: ScrapeZipBuildInput): {
  buffer: Buffer;
  fileName: string;
  entryCount: number;
  totalBytes: number;
} {
  const { options } = input;
  const config = normalizeScrapeConfig(input.rawConfig);
  const exportedAt = new Date().toISOString();
  const entries: ZipInputEntry[] = [];

  const includedAssets = options.includeAssets ? [...input.scrapedAssets] : [];
  const includedNetwork = options.includeNetwork
    ? input.scrapedNetwork.map((item) => ({
        ...item,
        headers: redactAuthorizationHeaders(item.headers || {}),
      }))
    : [];
  const includedStorage = options.includeStorage ? [...input.storageChanges] : [];
  const includedMessaging = options.includeMessaging ? [...input.messagingRecords] : [];
  const includedScripts = options.includeScripts ? [...input.scriptEvents] : [];

  const manifest = {
    schemaVersion: 1,
    exportedAt,
    profileName: input.activeProfileName || 'Default',
    currentUrl: input.currentUrl || '',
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
      const buf = input.assetBuffers.get(asset.id);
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

  if (options.includeLogFile && input.readExternalLogTail) {
    const logTail = input.readExternalLogTail(config.logFileName, MAX_LOG_FILE_ZIP_BYTES);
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
