import type { Express } from 'express';
import { normalizeWorkspaceSnapshot } from '../../src/shared/defaults';
import { validateUpstreamProxy } from '../../src/shared/rules';
import { clampCpuThrottleRate, normalizeNetworkThrottlePreset } from '../../src/shared/throttling';
import type { BrowserProfile, CookieItem, ThrottlingConfig } from '../../src/shared/types';
import { asyncRoute, type WorkbenchContext } from '../context';

export function registerBrowserRoutes(app: Express, ctx: WorkbenchContext): void {
  const {
    vault,
    chromium,
    scrapeLogger,
    extensionStore,
    loadTester,
    fuzzRunner,
    networkBuffer,
    consoleBuffer,
    wsFramesBuffer,
    wsConnectionsMap,
    getActiveSnapshot,
    getActiveProfile,
    getPlugins,
    getStatePayload,
    broadcastWs,
  } = ctx;

  // State & Vault Routes
  app.get('/api/state', (_req, res) => {
    res.json({
      ...getStatePayload(),
      networkLogs: networkBuffer.slice(0, 120),
      consoleLogs: consoleBuffer.slice(0, 120),
      scrapedNetwork: scrapeLogger.scrapedNetwork.slice(0, 120),
      storageChanges: scrapeLogger.storageChanges.slice(0, 120),
      messagingRecords: scrapeLogger.messagingRecords.slice(0, 120),
      scriptEvents: scrapeLogger.scriptEvents.slice(0, 120),
      scrapedAssets: scrapeLogger.scrapedAssets.slice(0, 150),
      wsFrames: wsFramesBuffer.slice(0, 150),
      wsConnections: Array.from(wsConnectionsMap.values()),
      activeLoadTest: loadTester.getLatestSummary(),
      activeFuzzRun: fuzzRunner.getLatestSummary(),
    });
  });

  app.post('/api/vault/set-passphrase', (req, res) => {
    try {
      const summary = vault.setPassphrase(String(req.body?.passphrase || ''));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to set passphrase' });
    }
  });

  app.post('/api/vault/lock', (_req, res) => {
    try {
      const summary = vault.lock();
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary, workspace: null });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to lock vault' });
    }
  });

  app.post(
    '/api/vault/unlock',
    asyncRoute(async (req, res) => {
      try {
        const summary = vault.unlock(String(req.body?.passphrase || ''));
        const snap = getActiveSnapshot();
        extensionStore.syncAll(snap.extensions || []);
        await chromium.updateRuntimePolicies({
          scrapeConfig: snap.scrapeConfig,
          scriptMonitorConfig: snap.scriptMonitorConfig,
          interceptorConfig: snap.interceptorConfig,
          oauthTokens: snap.oauthTokens,
          mockRules: snap.mockRules,
          proxyHeaderRules: snap.proxyHeaderRules,
          extensions: snap.extensions,
        });
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ vault: summary, workspace: snap });
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid passphrase' });
      }
    }),
  );

  app.post(
    '/api/vault/reset',
    asyncRoute(async (_req, res) => {
      const summary = vault.resetToDefault();
      const snap = getActiveSnapshot();
      extensionStore.syncAll(snap.extensions || []);
      await chromium.updateRuntimePolicies({
        scrapeConfig: snap.scrapeConfig,
        scriptMonitorConfig: snap.scriptMonitorConfig,
        interceptorConfig: snap.interceptorConfig,
        oauthTokens: snap.oauthTokens,
        mockRules: snap.mockRules,
        proxyHeaderRules: snap.proxyHeaderRules,
        extensions: snap.extensions,
      });
      await chromium.applyProfileSettings(getActiveProfile(), snap.plugins);
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary, workspace: snap });
    }),
  );

  // Browser Control & Multi-Tab Routes
  app.post(
    '/api/browser/navigate',
    asyncRoute(async (req, res) => {
      try {
        const target = await chromium.navigate(String(req.body?.url || ''));
        res.json({ url: target, browser: chromium.getStatus() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Navigation failed' });
      }
    }),
  );

  app.post(
    '/api/browser/action',
    asyncRoute(async (req, res) => {
      try {
        const action = String(req.body?.action || '');
        if (action === 'reload') await chromium.reload();
        else if (action === 'back') await chromium.goBack();
        else if (action === 'forward') await chromium.goForward();
        else if (action === 'restart')
          await chromium.launch(getActiveProfile(), getPlugins(), chromium.getStatus().currentUrl || '/sandbox/shop');
        else if (action === 'resume-challenge') chromium.resumeChallenge();
        else if (action === 'stop-automation') chromium.stopAutomation();
        res.json({ browser: chromium.getStatus() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Action failed' });
      }
    }),
  );

  app.post(
    '/api/browser/macro-recording',
    asyncRoute(async (req, res) => {
      await chromium.setMacroRecording(Boolean(req.body?.enabled));
      res.json({ browser: chromium.getStatus() });
    }),
  );

  app.post(
    '/api/browser/throttling',
    asyncRoute(async (req, res) => {
      try {
        const throttling: ThrottlingConfig = {
          cpuRate: clampCpuThrottleRate(req.body?.cpuRate),
          networkPreset: normalizeNetworkThrottlePreset(req.body?.networkPreset),
        };
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          return {
            ...base,
            profiles: base.profiles.map((p) =>
              p.id === base.activeProfileId
                ? {
                    ...p,
                    throttling,
                    offlineMode: throttling.networkPreset === 'offline',
                    updatedAt: new Date().toISOString(),
                  }
                : p,
            ),
          };
        });
        await chromium.setThrottling(throttling);
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace, browser: chromium.getStatus(), throttling });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update throttling' });
      }
    }),
  );

  app.post(
    '/api/tabs',
    asyncRoute(async (req, res) => {
      try {
        const url = typeof req.body?.url === 'string' && req.body.url.trim() ? req.body.url : '/sandbox/shop';
        await chromium.createTab(url);
        res.json({ browser: chromium.getStatus() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to open tab' });
      }
    }),
  );

  app.post(
    '/api/tabs/:id/activate',
    asyncRoute(async (req, res) => {
      try {
        const tabId = req.params.id || '';
        await chromium.activateTab(tabId);
        res.json({ browser: chromium.getStatus() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to switch tab' });
      }
    }),
  );

  app.delete(
    '/api/tabs/:id',
    asyncRoute(async (req, res) => {
      try {
        const tabId = req.params.id || '';
        await chromium.closeTab(tabId);
        res.json({ browser: chromium.getStatus() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to close tab' });
      }
    }),
  );

  // Cookie Management Routes (Live Chromium CDP)
  app.get(
    '/api/cookies',
    asyncRoute(async (_req, res) => {
      try {
        const cookies = await chromium.getCookies();
        res.json({ cookies });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load cookies' });
      }
    }),
  );

  app.post(
    '/api/cookies',
    asyncRoute(async (req, res) => {
      try {
        const cookie = req.body as CookieItem;
        if (!cookie?.name) {
          res.status(400).json({ error: 'Cookie name is required' });
          return;
        }
        await chromium.setCookie(cookie);
        const cookies = await chromium.getCookies();
        res.json({ cookies });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to set cookie' });
      }
    }),
  );

  app.delete(
    '/api/cookies',
    asyncRoute(async (req, res) => {
      try {
        const name = String(req.query.name || '');
        const domain = String(req.query.domain || '');
        const pathVal = String(req.query.path || '/');
        if (req.query.all === 'true') {
          await chromium.clearAllCookies();
        } else {
          await chromium.deleteCookie(name, domain, pathVal);
        }
        const cookies = await chromium.getCookies();
        res.json({ cookies });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete cookie' });
      }
    }),
  );

  // Profile Management & Session Persistence
  app.post(
    '/api/profiles/activate',
    asyncRoute(async (req, res) => {
      try {
        const profileId = String(req.body?.profileId || '');
        const nextWorkspace = vault.updateSnapshot((ws) => {
          if (!ws.profiles.some((p) => p.id === profileId)) {
            throw new Error('Profile not found');
          }
          return { ...normalizeWorkspaceSnapshot(ws), activeProfileId: profileId };
        });
        const active = nextWorkspace.profiles.find((p) => p.id === profileId)!;
        await chromium.launch(active, nextWorkspace.plugins, chromium.getStatus().currentUrl || '/sandbox/shop');
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace, browser: chromium.getStatus() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to activate profile' });
      }
    }),
  );

  app.post(
    '/api/profiles',
    asyncRoute(async (req, res) => {
      try {
        const incoming = req.body as BrowserProfile;
        if (!incoming?.id || !incoming?.name) {
          res.status(400).json({ error: 'Profile id and name are required' });
          return;
        }
        const upstreamCheck = validateUpstreamProxy(incoming.upstreamProxy);
        if (!upstreamCheck.valid) {
          res.status(400).json({ error: upstreamCheck.error });
          return;
        }

        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          const exists = base.profiles.some((p) => p.id === incoming.id);
          const updated: BrowserProfile = { ...incoming, updatedAt: new Date().toISOString() };
          return {
            ...base,
            profiles: exists
              ? base.profiles.map((p) => (p.id === incoming.id ? updated : p))
              : [...base.profiles, updated],
          };
        });

        if (nextWorkspace.activeProfileId === incoming.id) {
          await chromium.applyProfileSettings(incoming, nextWorkspace.plugins);
        }
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save profile' });
      }
    }),
  );

  app.delete(
    '/api/profiles/:id',
    asyncRoute(async (req, res) => {
      try {
        const id = req.params.id;
        const wasActive = getActiveSnapshot().activeProfileId === id;
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          if (base.profiles.length <= 1) {
            throw new Error('At least one profile must remain.');
          }
          const filtered = base.profiles.filter((p) => p.id !== id);
          const nextActiveId =
            base.activeProfileId === id ? filtered[0]?.id || base.activeProfileId : base.activeProfileId;
          return {
            ...base,
            activeProfileId: nextActiveId,
            profiles: filtered,
          };
        });
        if (wasActive) {
          const fallback =
            nextWorkspace.profiles.find((p) => p.id === nextWorkspace.activeProfileId) || nextWorkspace.profiles[0];
          if (fallback) {
            await chromium.launch(fallback, nextWorkspace.plugins, chromium.getStatus().currentUrl || '/sandbox/shop');
          }
        }
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace, browser: chromium.getStatus() });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete profile' });
      }
    }),
  );

  app.post(
    '/api/profiles/:id/save-session',
    asyncRoute(async (req, res) => {
      try {
        const snapshot = await chromium.captureSessionSnapshot();
        const nextWorkspace = vault.updateSnapshot((ws) => ({
          ...normalizeWorkspaceSnapshot(ws),
          profiles: ws.profiles.map((p) =>
            p.id === req.params.id ? { ...p, savedSession: snapshot, updatedAt: new Date().toISOString() } : p,
          ),
        }));
        res.json({ workspace: nextWorkspace, savedSession: snapshot });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save session' });
      }
    }),
  );

  app.post(
    '/api/profiles/:id/restore-session',
    asyncRoute(async (req, res) => {
      try {
        const profile = getActiveSnapshot().profiles.find((p) => p.id === req.params.id);
        if (!profile?.savedSession) {
          res.status(404).json({ error: 'No saved session found for this profile.' });
          return;
        }
        await chromium.restoreSessionSnapshot(profile.savedSession);
        if (profile.savedSession.url && profile.savedSession.url.startsWith('http')) {
          await chromium.navigate(profile.savedSession.url);
        }
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to restore session' });
      }
    }),
  );
}
