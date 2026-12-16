import type { Express, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { shouldScrapeUrl } from '../../src/shared/rules';
import { normalizeScrapeConfig } from '../../src/shared/scrapeAssets';
import {
  buildDirMapJsonReport,
  buildDirMapTextReport,
  buildScrapeDirectoryMap,
  type DirMapViewMode,
} from '../../src/shared/scrapeDirMap';
import type { ScrapeConfig, ScrapeZipExportOptions, StorageChangeRecord } from '../../src/shared/types';
import { asyncRoute, HttpError, type WorkbenchContext } from '../context';
import { normalizeScrapeZipOptions, parseScrapeZipOptionsFromQuery } from '../workspaceService';

export function registerScrapeRoutes(app: Express, ctx: WorkbenchContext): void {
  const { workspaceService, chromium, scrapeLogger, getActiveProfile, getScrapeConfig, getStatePayload, broadcastWs } = ctx;

  app.get('/api/scrape/state', (_req, res) => {
    const cfg = normalizeScrapeConfig(getScrapeConfig());
    res.json({
      scrapeConfig: cfg,
      scrapedNetwork: scrapeLogger.scrapedNetwork.slice(0, 150),
      storageChanges: scrapeLogger.storageChanges.slice(0, 150),
      messagingRecords: scrapeLogger.messagingRecords.slice(0, 150),
      scrapedAssets: scrapeLogger.scrapedAssets.slice(0, 150),
      assetStats: scrapeLogger.getAssetStats(),
      logFile: scrapeLogger.readExternalLogTail(cfg.logFileName),
    });
  });

  app.post(
    '/api/scrape/config',
    asyncRoute(async (req, res) => {
      const cfg = normalizeScrapeConfig(req.body as Partial<ScrapeConfig>);
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        scrapeConfig: cfg,
      }));
      await chromium.updateRuntimePolicies({ scrapeConfig: cfg });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.post(
    '/api/scrape/assets',
    asyncRoute(async (_req, res) => {
      const cfg = normalizeScrapeConfig(getScrapeConfig());
      const manualCfg: ScrapeConfig = { ...cfg, enabled: true, captureAssets: true };
      const { pageUrl, assets } = await chromium.collectPageAssetsAndResources();
      let capturedCount = 0;
      let skippedCount = 0;
      for (const item of assets) {
        const recorded = scrapeLogger.recordScrapedAsset(item, manualCfg);
        if (recorded) {
          capturedCount += 1;
          broadcastWs({ type: 'scrape-asset', payload: recorded });
        } else {
          skippedCount += 1;
        }
      }
      res.json({
        pageUrl,
        capturedCount,
        skippedCount,
        scrapedAssets: scrapeLogger.scrapedAssets.slice(0, 150),
        assetStats: scrapeLogger.getAssetStats(),
        logFile: scrapeLogger.readExternalLogTail(cfg.logFileName),
      });
    }, 500),
  );

  app.get('/api/scrape/assets/:id/download', (req, res) => {
    const payload = scrapeLogger.getAssetPayload(String(req.params.id || ''));
    if (!payload) {
      res.status(404).json({ error: 'Scraped asset not found in buffer' });
      return;
    }
    const safeFileName = payload.record.fileName.replace(/["\r\n\\]/g, '_');
    // Force download & nosniff so untrusted scraped HTML/SVG/JS never executes in the workbench origin
    const safeContentType = /html|svg|javascript|xml/i.test(payload.record.mimeType)
      ? 'application/octet-stream'
      : payload.record.mimeType;
    res.setHeader('Content-Type', safeContentType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(payload.data);
  });

  app.delete('/api/scrape/assets/:id', (req, res) => {
    const deleted = scrapeLogger.deleteAsset(String(req.params.id || ''));
    if (!deleted) {
      res.status(404).json({ error: 'Scraped asset not found' });
      return;
    }
    res.json({
      ok: true,
      scrapedAssets: scrapeLogger.scrapedAssets.slice(0, 150),
      assetStats: scrapeLogger.getAssetStats(),
    });
  });

  const sendZipBundle = (options: ScrapeZipExportOptions, res: Response) => {
    const cfg = normalizeScrapeConfig(getScrapeConfig());
    const bundle = scrapeLogger.buildScrapeZipBundle(options, cfg, {
      activeProfileName: getActiveProfile().name,
      currentUrl: chromium.getStatus().currentUrl,
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${bundle.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Prism-Zip-Entries', String(bundle.entryCount));
    res.send(bundle.buffer);
  };

  app.post(
    '/api/scrape/export-zip',
    asyncRoute((req, res) => {
      sendZipBundle(normalizeScrapeZipOptions(req.body as Partial<ScrapeZipExportOptions>), res);
    }, 500),
  );

  app.get(
    '/api/scrape/export-zip',
    asyncRoute((req, res) => {
      sendZipBundle(parseScrapeZipOptionsFromQuery(req.query as Record<string, unknown>), res);
    }, 500),
  );

  app.get(
    '/api/scrape/dirmap/export',
    asyncRoute((req, res) => {
      const cfg = normalizeScrapeConfig(getScrapeConfig());
      const rawFormat = String(req.query.format || 'json').trim().toLowerCase();
      const format = rawFormat === 'txt' || rawFormat === 'text' ? 'txt' : 'json';
      const rawMode = String(req.query.mode || 'archive').trim().toLowerCase();
      const viewMode: DirMapViewMode =
        rawMode === 'parent-child' || rawMode === 'by-page' ? rawMode : 'archive';
      const searchQuery = typeof req.query.search === 'string' ? req.query.search.slice(0, 200) : '';
      const zipOptions = parseScrapeZipOptionsFromQuery(req.query as Record<string, unknown>);

      const logMeta = scrapeLogger.readExternalLogTail(cfg.logFileName, 1024);
      const dirMap = buildScrapeDirectoryMap({
        scrapedAssets: scrapeLogger.scrapedAssets,
        scrapedNetwork: scrapeLogger.scrapedNetwork,
        storageChanges: scrapeLogger.storageChanges,
        messagingRecords: scrapeLogger.messagingRecords,
        scriptEventsCount: scrapeLogger.scriptEvents.length,
        logFileName: cfg.logFileName,
        logFileSizeBytes: logMeta.sizeBytes,
        zipOptions,
        viewMode,
        searchQuery,
      });

      const exportedAt = new Date().toISOString();
      const stamp = exportedAt.replace(/[:.]/g, '-').slice(0, 19);
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (format === 'txt') {
        const textReport = buildDirMapTextReport(dirMap, {
          viewMode,
          logFileName: cfg.logFileName,
          zipOptions,
          searchQuery,
          exportedAt,
        });
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="prismqa-dirmap-${viewMode}-${stamp}.txt"`,
        );
        res.send(textReport);
      } else {
        const jsonReport = buildDirMapJsonReport(dirMap, {
          viewMode,
          logFileName: cfg.logFileName,
          zipOptions,
          searchQuery,
          exportedAt,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="prismqa-dirmap-${viewMode}-${stamp}.json"`,
        );
        res.send(JSON.stringify(jsonReport, null, 2));
      }
    }, 500),
  );

  app.post(
    '/api/scrape/snapshot',
    asyncRoute(async (_req, res) => {
      const cfg = getScrapeConfig();
      const snapshot = await chromium.collectStorageSnapshot();
      const ts = new Date().toISOString();

      if (cfg.enabled && shouldScrapeUrl(snapshot.url, cfg)) {
        const pushSnap = (
          storageType: StorageChangeRecord['storageType'],
          key: string,
          val: string,
        ) => {
          const rec: StorageChangeRecord = {
            id: `snap-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            timestamp: ts,
            storageType,
            operation: 'snapshot',
            url: snapshot.url,
            key,
            newValue: val,
          };
          scrapeLogger.recordStorageChange(rec, cfg.writeExternalFile, cfg.logFileName);
          broadcastWs({ type: 'scrape-storage', payload: rec });
        };

        for (const [k, v] of Object.entries(snapshot.localStorage)) pushSnap('localStorage', k, v);
        for (const [k, v] of Object.entries(snapshot.sessionStorage)) pushSnap('sessionStorage', k, v);
        for (const c of snapshot.cookies) pushSnap('cookie', c.name, `${c.value} (${c.domain}${c.path})`);
        for (const db of snapshot.indexedDB) pushSnap('indexedDB', db, 'IndexedDB active');
        for (const cacheName of snapshot.cacheStorage) pushSnap('cacheStorage', cacheName, 'CacheStorage active');
        for (const sw of snapshot.serviceWorkers) pushSnap('serviceWorker', sw, 'ServiceWorker registered');
      }

      res.json({
        snapshot,
        logFile: scrapeLogger.readExternalLogTail(cfg.logFileName),
      });
    }, 500),
  );

  app.get(
    '/api/scrape/log-file',
    asyncRoute((_req, res) => {
      const cfg = getScrapeConfig();
      res.json(scrapeLogger.readExternalLogTail(cfg.logFileName));
    }, 400),
  );

  app.get(
    '/api/scrape/log-file/download',
    asyncRoute((_req, res) => {
      const cfg = getScrapeConfig();
      const targetPath = scrapeLogger.getSafeLogPath(cfg.logFileName);
      const safeName = path.basename(targetPath);
      if (!fs.existsSync(targetPath)) {
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.type('text/plain').send('');
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.download(targetPath, safeName);
    }, 400),
  );

  app.post('/api/scrape/clear', (req, res) => {
    const rawTarget = String(req.body?.target || 'all');
    const allowedTargets = new Set(['network', 'storage', 'messaging', 'scripts', 'assets', 'all']);
    if (!allowedTargets.has(rawTarget)) {
      throw new HttpError(400, 'Unsupported scrape clear target');
    }
    const target = rawTarget as 'network' | 'storage' | 'messaging' | 'scripts' | 'assets' | 'all';
    const clearFile = Boolean(req.body?.clearFile);
    scrapeLogger.clearMemory(target);
    if (clearFile) {
      scrapeLogger.clearExternalFile(getScrapeConfig().logFileName);
    }
    res.json({ ok: true, logFile: scrapeLogger.readExternalLogTail(getScrapeConfig().logFileName) });
  });
}
