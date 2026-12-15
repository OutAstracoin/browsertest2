import fs from 'node:fs';
import path from 'node:path';
import { formatExternalScrapeLogLine, sanitizeLogFileName } from '../src/shared/rules';
import type {
  MessagingRecord,
  ScrapedNetworkRecord,
  ScriptCompilationEvent,
  StorageChangeRecord,
} from '../src/shared/types';

export class ScrapeLogger {
  private scrapesDir: string;
  public scrapedNetwork: ScrapedNetworkRecord[] = [];
  public storageChanges: StorageChangeRecord[] = [];
  public messagingRecords: MessagingRecord[] = [];
  public scriptEvents: ScriptCompilationEvent[] = [];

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

  public clearMemory(target: 'network' | 'storage' | 'messaging' | 'scripts' | 'all'): void {
    if (target === 'network' || target === 'all') this.scrapedNetwork.length = 0;
    if (target === 'storage' || target === 'all') this.storageChanges.length = 0;
    if (target === 'messaging' || target === 'all') this.messagingRecords.length = 0;
    if (target === 'scripts' || target === 'all') this.scriptEvents.length = 0;
  }
}
