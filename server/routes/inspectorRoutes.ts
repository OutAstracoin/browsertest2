import type { Express, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultTlsFingerprint, normalizeWorkspaceSnapshot } from '../../src/shared/defaults';
import { normalizeInterceptorConfig } from '../../src/shared/interceptor';
import { clampMockDelayMs, clampMockStatusCode, validateMockRulePattern } from '../../src/shared/mockRules';
import { validateProxyHeaderRule } from '../../src/shared/proxyHeaders';
import { shouldScrapeUrl } from '../../src/shared/rules';
import { normalizeScrapeConfig } from '../../src/shared/scrapeAssets';
import {
  buildDirMapJsonReport,
  buildDirMapTextReport,
  buildScrapeDirectoryMap,
  type DirMapViewMode,
} from '../../src/shared/scrapeDirMap';
import { sanitizeCertificatePins } from '../../src/shared/tls';
import type {
  ChromiumExtension,
  InterceptorResolution,
  MockRule,
  OAuthTokenEntry,
  ProxyHeaderRule,
  ProxyHeaderScope,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScrapeZipExportOptions,
  ScriptMonitorConfig,
  StorageChangeRecord,
  TlsFingerprintConfig,
} from '../../src/shared/types';
import { asyncRoute, type WorkbenchContext } from '../context';
import { testUpstreamProxyConnectivity } from '../proxy';
import { runLiveTlsFingerprintProbe } from '../tlsProbe';

export function registerInspectorRoutes(app: Express, ctx: WorkbenchContext): void {
  const {
    vault,
    chromium,
    scrapeLogger,
    extensionStore,
    networkBuffer,
    consoleBuffer,
    wsFramesBuffer,
    wsConnectionsMap,
    getActiveProfile,
    getScrapeConfig,
    getProxyHeaderRules,
    getExtensions,
    getStatePayload,
    broadcastWs,
  } = ctx;

  // Scraping, Storage, Assets & External Text File Log Routes
  app.get('/api/scrape/state', (_req, res) => {
    const cfg = normalizeScrapeConfig(getScrapeConfig());
    const logFile = scrapeLogger.readExternalLogTail(cfg.logFileName);
    res.json({
      scrapeConfig: cfg,
      scrapedNetwork: scrapeLogger.scrapedNetwork.slice(0, 150),
      storageChanges: scrapeLogger.storageChanges.slice(0, 150),
      messagingRecords: scrapeLogger.messagingRecords.slice(0, 150),
      scrapedAssets: scrapeLogger.scrapedAssets.slice(0, 150),
      assetStats: scrapeLogger.getAssetStats(),
      logFile,
    });
  });

  app.post(
    '/api/scrape/config',
    asyncRoute(async (req, res) => {
      try {
        const cfg = normalizeScrapeConfig(req.body as Partial<ScrapeConfig>);
        const nextWorkspace = vault.updateSnapshot((ws) => ({
          ...normalizeWorkspaceSnapshot(ws),
          scrapeConfig: cfg,
        }));
        await chromium.updateRuntimePolicies({ scrapeConfig: cfg });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update scrape configuration' });
      }
    }),
  );

  app.post(
    '/api/scrape/assets',
    asyncRoute(async (_req, res) => {
      try {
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
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to scrape page assets' });
      }
    }),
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

  const handleZipExport = (rawOpts: Partial<ScrapeZipExportOptions> | undefined, res: Response) => {
    const cfg = normalizeScrapeConfig(getScrapeConfig());
    const options: ScrapeZipExportOptions = {
      includeAssets: rawOpts?.includeAssets !== false,
      includeNetwork: rawOpts?.includeNetwork !== false,
      includeStorage: rawOpts?.includeStorage !== false,
      includeMessaging: rawOpts?.includeMessaging !== false,
      includeScripts: rawOpts?.includeScripts !== false,
      includeLogFile: rawOpts?.includeLogFile !== false,
    };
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

  app.post('/api/scrape/export-zip', (req, res) => {
    try {
      handleZipExport(req.body as Partial<ScrapeZipExportOptions>, res);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build scrape ZIP archive' });
    }
  });

  app.get('/api/scrape/export-zip', (req, res) => {
    try {
      const q = req.query;
      const parseFlag = (v: unknown) => v !== '0' && v !== 'false';
      handleZipExport(
        {
          includeAssets: parseFlag(q.assets),
          includeNetwork: parseFlag(q.network),
          includeStorage: parseFlag(q.storage),
          includeMessaging: parseFlag(q.messaging),
          includeScripts: parseFlag(q.scripts),
          includeLogFile: parseFlag(q.logFile),
        },
        res,
      );
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build scrape ZIP archive' });
    }
  });

  app.get('/api/scrape/dirmap/export', (req, res) => {
    try {
      const cfg = normalizeScrapeConfig(getScrapeConfig());
      const rawFormat = String(req.query.format || 'json').trim().toLowerCase();
      const format = rawFormat === 'txt' || rawFormat === 'text' ? 'txt' : 'json';
      const rawMode = String(req.query.mode || 'archive').trim().toLowerCase();
      const viewMode: DirMapViewMode =
        rawMode === 'parent-child' || rawMode === 'by-page' ? rawMode : 'archive';
      const searchQuery = typeof req.query.search === 'string' ? req.query.search.slice(0, 200) : '';
      const parseFlag = (v: unknown) => v !== '0' && v !== 'false';
      const zipOptions: ScrapeZipExportOptions = {
        includeAssets: parseFlag(req.query.assets),
        includeNetwork: parseFlag(req.query.network),
        includeStorage: parseFlag(req.query.storage),
        includeMessaging: parseFlag(req.query.messaging),
        includeScripts: parseFlag(req.query.scripts),
        includeLogFile: parseFlag(req.query.logFile),
      };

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
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export directory map report' });
    }
  });

  app.post(
    '/api/scrape/snapshot',
    asyncRoute(async (_req, res) => {
      try {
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

          for (const [k, v] of Object.entries(snapshot.localStorage)) {
            pushSnap('localStorage', k, v);
          }
          for (const [k, v] of Object.entries(snapshot.sessionStorage)) {
            pushSnap('sessionStorage', k, v);
          }
          for (const c of snapshot.cookies) {
            pushSnap('cookie', c.name, `${c.value} (${c.domain}${c.path})`);
          }
          for (const db of snapshot.indexedDB) {
            pushSnap('indexedDB', db, 'IndexedDB active');
          }
          for (const cacheName of snapshot.cacheStorage) {
            pushSnap('cacheStorage', cacheName, 'CacheStorage active');
          }
          for (const sw of snapshot.serviceWorkers) {
            pushSnap('serviceWorker', sw, 'ServiceWorker registered');
          }
        }

        res.json({
          snapshot,
          logFile: scrapeLogger.readExternalLogTail(cfg.logFileName),
        });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to collect storage snapshot' });
      }
    }),
  );

  app.get('/api/scrape/log-file', (_req, res) => {
    try {
      const cfg = getScrapeConfig();
      res.json(scrapeLogger.readExternalLogTail(cfg.logFileName));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to read scrape log file' });
    }
  });

  app.get('/api/scrape/log-file/download', (_req, res) => {
    try {
      const cfg = getScrapeConfig();
      const targetPath = scrapeLogger.getSafeLogPath(cfg.logFileName);
      const safeName = path.basename(targetPath);
      if (!fs.existsSync(targetPath)) {
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.type('text/plain').send('');
        return;
      }
      res.download(targetPath, safeName);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Download failed' });
    }
  });

  app.post('/api/scrape/clear', (req, res) => {
    const target = String(req.body?.target || 'all') as 'network' | 'storage' | 'messaging' | 'scripts' | 'assets' | 'all';
    const clearFile = Boolean(req.body?.clearFile);
    scrapeLogger.clearMemory(target);
    if (clearFile) {
      scrapeLogger.clearExternalFile(getScrapeConfig().logFileName);
    }
    res.json({ ok: true, logFile: scrapeLogger.readExternalLogTail(getScrapeConfig().logFileName) });
  });

  // Script Generation / Compilation / Build Guard Routes
  app.post(
    '/api/scripts/config',
    asyncRoute(async (req, res) => {
      try {
        const cfg = req.body as ScriptMonitorConfig;
        const nextWorkspace = vault.updateSnapshot((ws) => ({
          ...normalizeWorkspaceSnapshot(ws),
          scriptMonitorConfig: cfg,
        }));
        await chromium.updateRuntimePolicies({ scriptMonitorConfig: cfg });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save script guard config' });
      }
    }),
  );

  // Request Interceptor Routes (default disabled)
  app.post(
    '/api/interceptor/config',
    asyncRoute(async (req, res) => {
      try {
        const body = (req.body || {}) as Partial<RequestInterceptorConfig>;
        const cfg = normalizeInterceptorConfig(body);
        const nextWorkspace = vault.updateSnapshot((ws) => ({
          ...normalizeWorkspaceSnapshot(ws),
          interceptorConfig: cfg,
        }));
        await chromium.updateRuntimePolicies({ interceptorConfig: cfg });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace, pendingIntercepts: chromium.getPendingIntercepts() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update interceptor config' });
      }
    }),
  );

  app.post(
    '/api/interceptor/resolve/:requestId',
    asyncRoute(async (req, res) => {
      try {
        const body = (req.body || {}) as Partial<InterceptorResolution>;
        const result = await chromium.resolveIntercept(req.params.requestId, body);
        if (!result.ok) {
          res.status(result.status).json({ error: result.error || 'Failed to resolve intercepted request' });
          return;
        }
        res.json({ ok: true, pendingIntercepts: chromium.getPendingIntercepts() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to resolve intercepted request' });
      }
    }),
  );

  app.post(
    '/api/interceptor/forward-all',
    asyncRoute(async (_req, res) => {
      try {
        const forwarded = await chromium.forwardAllIntercepts();
        res.json({ ok: true, forwarded, pendingIntercepts: chromium.getPendingIntercepts() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to forward queued requests' });
      }
    }),
  );

  app.post(
    '/api/interceptor/drop-all',
    asyncRoute(async (_req, res) => {
      try {
        const dropped = await chromium.dropAllIntercepts();
        res.json({ ok: true, dropped, pendingIntercepts: chromium.getPendingIntercepts() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to drop queued requests' });
      }
    }),
  );

  // OAuth Token Vault Routes (Encrypted inside VaultSnapshot)
  app.post(
    '/api/oauth-tokens',
    asyncRoute(async (req, res) => {
      try {
        const body = (req.body || {}) as Partial<OAuthTokenEntry>;
        if (!body.name?.trim() || !body.accessToken?.trim()) {
          res.status(400).json({ error: 'Token name and access token value are required' });
          return;
        }
        const now = new Date().toISOString();
        const entry: OAuthTokenEntry = {
          id: body.id && body.id.trim() ? body.id.trim() : `oauth-${Date.now()}`,
          name: body.name.trim(),
          accessToken: body.accessToken.trim(),
          tokenType: (body.tokenType || 'Bearer').trim() || 'Bearer',
          headerName: (body.headerName || 'Authorization').trim() || 'Authorization',
          urlPattern: (body.urlPattern || '*').trim() || '*',
          scope: body.scope?.trim() || undefined,
          expiresAt: body.expiresAt?.trim() || undefined,
          enabled: body.enabled !== false,
          createdAt: body.createdAt || now,
          updatedAt: now,
        };
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          const list = base.oauthTokens || [];
          const exists = list.some((t) => t.id === entry.id);
          return {
            ...base,
            oauthTokens: exists ? list.map((t) => (t.id === entry.id ? entry : t)) : [entry, ...list],
          };
        });
        await chromium.updateRuntimePolicies({ oauthTokens: nextWorkspace.oauthTokens });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace, token: entry });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save OAuth token' });
      }
    }),
  );

  app.delete(
    '/api/oauth-tokens/:id',
    asyncRoute(async (req, res) => {
      try {
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          return {
            ...base,
            oauthTokens: (base.oauthTokens || []).filter((t) => t.id !== req.params.id),
          };
        });
        await chromium.updateRuntimePolicies({ oauthTokens: nextWorkspace.oauthTokens });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete OAuth token' });
      }
    }),
  );

  // Mock Rules Editor Routes (Proxy + CDP Response Overrides)
  app.post(
    '/api/mock-rules',
    asyncRoute(async (req, res) => {
      try {
        const body = (req.body || {}) as Partial<MockRule>;
        if (!body.name?.trim()) {
          res.status(400).json({ error: 'Mock rule name is required' });
          return;
        }
        const matchType = body.matchType === 'wildcard' || body.matchType === 'regex' ? body.matchType : 'contains';
        const patternCheck = validateMockRulePattern(matchType, body.urlPattern || '');
        if (!patternCheck.valid) {
          res.status(400).json({ error: patternCheck.error || 'Invalid URL pattern' });
          return;
        }

        const rawMethod = String(body.method || 'ALL').toUpperCase();
        const validMethods = new Set(['ALL', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
        const method = (validMethods.has(rawMethod) ? rawMethod : 'ALL') as MockRule['method'];

        const sanitizedHeaders: Record<string, string> = {};
        if (body.responseHeaders && typeof body.responseHeaders === 'object') {
          for (const [k, v] of Object.entries(body.responseHeaders)) {
            if (k.trim()) sanitizedHeaders[k.trim()] = String(v ?? '');
          }
        }

        const rule: MockRule = {
          id: body.id && body.id.trim() ? body.id.trim() : `mock-${Date.now()}`,
          name: body.name.trim(),
          enabled: body.enabled !== false,
          method,
          matchType,
          urlPattern: (body.urlPattern || '').trim(),
          statusCode: clampMockStatusCode(body.statusCode),
          responseHeaders: sanitizedHeaders,
          responseBody: typeof body.responseBody === 'string' ? body.responseBody : '',
          delayMs: clampMockDelayMs(body.delayMs),
          updatedAt: new Date().toISOString(),
        };

        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          const list = base.mockRules || [];
          const exists = list.some((r) => r.id === rule.id);
          return {
            ...base,
            mockRules: exists ? list.map((r) => (r.id === rule.id ? rule : r)) : [rule, ...list],
          };
        });
        await chromium.updateRuntimePolicies({ mockRules: nextWorkspace.mockRules });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace, rule });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save mock rule' });
      }
    }),
  );

  app.delete(
    '/api/mock-rules/:id',
    asyncRoute(async (req, res) => {
      try {
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          return {
            ...base,
            mockRules: (base.mockRules || []).filter((r) => r.id !== req.params.id),
          };
        });
        await chromium.updateRuntimePolicies({ mockRules: nextWorkspace.mockRules });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete mock rule' });
      }
    }),
  );

  // Persistent Proxy Header Injection Routes
  app.get('/api/proxy-headers', (_req, res) => {
    res.json({ proxyHeaderRules: getProxyHeaderRules() });
  });

  app.post(
    '/api/proxy-headers',
    asyncRoute(async (req, res) => {
      try {
        const body = req.body as Partial<ProxyHeaderRule>;
        const scope: ProxyHeaderScope = body.scope === 'domain' ? 'domain' : 'all';
        const validation = validateProxyHeaderRule({
          name: body.name,
          value: body.value,
          scope,
          domainPattern: body.domainPattern,
        });
        if (!validation.valid) {
          res.status(400).json({ error: validation.error || 'Invalid proxy header rule' });
          return;
        }

        const rule: ProxyHeaderRule = {
          id:
            typeof body.id === 'string' && body.id.trim()
              ? body.id.trim()
              : `phdr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: (body.name || '').trim(),
          value: typeof body.value === 'string' ? body.value : '',
          scope,
          domainPattern: scope === 'domain' ? validation.normalizedDomainPattern : '',
          enabled: body.enabled !== false,
          overwrite: body.overwrite !== false,
          note: typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 160) : undefined,
          updatedAt: new Date().toISOString(),
        };

        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          const list = base.proxyHeaderRules || [];
          const exists = list.some((item) => item.id === rule.id);
          return {
            ...base,
            proxyHeaderRules: exists ? list.map((item) => (item.id === rule.id ? rule : item)) : [rule, ...list],
          };
        });

        await chromium.updateRuntimePolicies({ proxyHeaderRules: nextWorkspace.proxyHeaderRules });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace, rule });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save proxy header rule' });
      }
    }),
  );

  app.delete(
    '/api/proxy-headers/:id',
    asyncRoute(async (req, res) => {
      try {
        const targetId = String(req.params.id || '');
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          return {
            ...base,
            proxyHeaderRules: (base.proxyHeaderRules || []).filter((item) => item.id !== targetId),
          };
        });
        await chromium.updateRuntimePolicies({ proxyHeaderRules: nextWorkspace.proxyHeaderRules });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete proxy header rule' });
      }
    }),
  );

  app.post(
    '/api/proxy-headers/bulk',
    asyncRoute(async (req, res) => {
      try {
        const action = String(req.body?.action || '');
        if (!['enable-all', 'disable-all', 'clear'].includes(action)) {
          res.status(400).json({ error: 'Unsupported bulk action' });
          return;
        }
        const now = new Date().toISOString();
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          const list = base.proxyHeaderRules || [];
          const updated =
            action === 'clear'
              ? []
              : list.map((item) => ({ ...item, enabled: action === 'enable-all', updatedAt: now }));
          return {
            ...base,
            proxyHeaderRules: updated,
          };
        });
        await chromium.updateRuntimePolicies({ proxyHeaderRules: nextWorkspace.proxyHeaderRules });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update proxy header rules' });
      }
    }),
  );

  // WebSocket Frame Inspector Routes
  app.post('/api/ws-frames/clear', (_req, res) => {
    wsFramesBuffer.length = 0;
    for (const [id, conn] of wsConnectionsMap.entries()) {
      if (conn.status === 'closed') wsConnectionsMap.delete(id);
      else wsConnectionsMap.set(id, { ...conn, frameCount: 0 });
    }
    res.json({ ok: true, wsConnections: Array.from(wsConnectionsMap.values()) });
  });

  // Live TLS ClientHello / Cipher Probe
  app.post(
    '/api/privacy/tls-probe',
    asyncRoute(async (req, res) => {
      try {
        const incoming = req.body as Partial<TlsFingerprintConfig> | undefined;
        const activeTls = getActiveProfile().tlsFingerprint || createDefaultTlsFingerprint();
        const targetConfig: TlsFingerprintConfig =
          incoming && typeof incoming === 'object' && Object.keys(incoming).length > 0
            ? {
                enabled: incoming.enabled ?? activeTls.enabled,
                preset: incoming.preset || activeTls.preset,
                minVersion: incoming.minVersion === 'TLSv1.3' ? 'TLSv1.3' : 'TLSv1.2',
                maxVersion: incoming.maxVersion === 'TLSv1.2' ? 'TLSv1.2' : 'TLSv1.3',
                ciphers: typeof incoming.ciphers === 'string' ? incoming.ciphers : activeTls.ciphers,
                ecdhCurve: typeof incoming.ecdhCurve === 'string' ? incoming.ecdhCurve : activeTls.ecdhCurve,
                sigalgs: typeof incoming.sigalgs === 'string' ? incoming.sigalgs : activeTls.sigalgs,
                alpnProtocols: Array.isArray(incoming.alpnProtocols) ? incoming.alpnProtocols : activeTls.alpnProtocols,
                certificatePins: Array.isArray(incoming.certificatePins)
                  ? sanitizeCertificatePins(incoming.certificatePins)
                  : sanitizeCertificatePins(activeTls.certificatePins),
              }
            : {
                ...activeTls,
                certificatePins: sanitizeCertificatePins(activeTls.certificatePins),
              };
        const result = await runLiveTlsFingerprintProbe(targetConfig);
        res.json(result);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'TLS probe failed' });
      }
    }),
  );

  // Chromium Extensions Manager Routes
  app.post(
    '/api/extensions',
    asyncRoute(async (req, res) => {
      try {
        const ext = req.body as ChromiumExtension;
        if (!ext?.id || !ext?.name) {
          res.status(400).json({ error: 'Extension id and name are required' });
          return;
        }
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          const list = base.extensions || [];
          const exists = list.some((e) => e.id === ext.id);
          return {
            ...base,
            extensions: exists ? list.map((e) => (e.id === ext.id ? ext : e)) : [...list, ext],
          };
        });
        extensionStore.writeExtensionPackage(ext);
        await chromium.updateRuntimePolicies({ extensions: nextWorkspace.extensions });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save extension' });
      }
    }),
  );

  app.delete(
    '/api/extensions/:id',
    asyncRoute(async (req, res) => {
      try {
        const existing = getExtensions().find((e) => e.id === req.params.id);
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          return {
            ...base,
            extensions: (base.extensions || []).filter((e) => e.id !== req.params.id || e.builtIn),
          };
        });
        if (existing && !existing.builtIn) {
          extensionStore.removeExtensionPackage(existing);
        }
        await chromium.updateRuntimePolicies({ extensions: nextWorkspace.extensions });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete extension' });
      }
    }),
  );

  // Upstream Proxy Connectivity Test & Network Clear
  app.post(
    '/api/proxy/test',
    asyncRoute(async (req, res) => {
      const result = await testUpstreamProxyConnectivity(req.body);
      res.json(result);
    }),
  );

  app.post('/api/logs/clear', (req, res) => {
    const target = String(req.body?.target || 'all');
    if (target === 'network' || target === 'all') networkBuffer.length = 0;
    if (target === 'console' || target === 'all') consoleBuffer.length = 0;
    res.json({ ok: true });
  });
}
