import type { Express } from 'express';
import { createDefaultLoadTestSuites, normalizeWorkspaceSnapshot } from '../../src/shared/defaults';
import { buildHarArchive } from '../../src/shared/har';
import { parseAutomationScript, validateWorkspaceImport } from '../../src/shared/rules';
import type {
  AutomationSuite,
  FuzzRunConfig,
  LoadTestConfig,
  LoadTestSuite,
  PluginDefinition,
  SessionRecordingMeta,
  WorkspaceSnapshot,
} from '../../src/shared/types';
import { asyncRoute, type WorkbenchContext } from '../context';
import { generateAutomatedTestSuite } from '../gemini';
import { decryptJsonPayload } from '../vault';

export function registerAutomationRoutes(app: Express, ctx: WorkbenchContext): void {
  const {
    vault,
    chromium,
    extensionStore,
    recorder,
    loadTester,
    fuzzRunner,
    networkBuffer,
    getActiveSnapshot,
    getActiveProfile,
    getStatePayload,
    broadcastWs,
  } = ctx;

  // Automation Suites & Execution
  app.post('/api/suites', (req, res) => {
    try {
      const incoming = req.body as AutomationSuite;
      const nextWorkspace = vault.updateSnapshot((ws) => {
        const base = normalizeWorkspaceSnapshot(ws);
        const exists = base.suites.some((s) => s.id === incoming.id);
        const updated = { ...incoming, updatedAt: new Date().toISOString() };
        return {
          ...base,
          suites: exists
            ? base.suites.map((s) => (s.id === incoming.id ? updated : s))
            : [...base.suites, updated],
        };
      });
      res.json({ workspace: nextWorkspace });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save suite' });
    }
  });

  app.post(
    '/api/suites/run',
    asyncRoute(async (req, res) => {
      const { steps, scriptCode } = (req.body || {}) as {
        steps?: AutomationSuite['steps'];
        scriptCode?: string;
      };
      const effectiveSteps = Array.isArray(steps) && steps.length > 0 ? steps : parseAutomationScript(scriptCode || '');
      const result = await chromium.runAutomationSteps(effectiveSteps);
      res.json(result);
    }),
  );

  // Automated HTTP Load Testing Suite Routes
  app.get('/api/load-test/state', (_req, res) => {
    const snap = getActiveSnapshot();
    res.json({
      activeRun: loadTester.getLatestSummary(),
      suites: snap.loadTestSuites || createDefaultLoadTestSuites(),
      history: snap.loadTestHistory || [],
    });
  });

  app.post(
    '/api/load-test/start',
    asyncRoute(async (req, res) => {
      try {
        const config = req.body as LoadTestConfig;
        const run = await loadTester.start(config, getActiveProfile());
        res.json({ run });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start load test' });
      }
    }),
  );

  app.post('/api/load-test/stop', (_req, res) => {
    const run = loadTester.stop();
    res.json({ run });
  });

  app.post('/api/load-test/suites', (req, res) => {
    try {
      const incoming = req.body as LoadTestSuite;
      if (!incoming?.id || !incoming?.name || !incoming?.config) {
        res.status(400).json({ error: 'Load test suite id, name, and config are required' });
        return;
      }
      const nextWorkspace = vault.updateSnapshot((ws) => {
        const base = normalizeWorkspaceSnapshot(ws);
        const list = base.loadTestSuites || [];
        const exists = list.some((s) => s.id === incoming.id);
        const updated: LoadTestSuite = { ...incoming, updatedAt: new Date().toISOString() };
        return {
          ...base,
          loadTestSuites: exists ? list.map((s) => (s.id === incoming.id ? updated : s)) : [...list, updated],
        };
      });
      res.json({ workspace: nextWorkspace });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save load test suite' });
    }
  });

  app.delete('/api/load-test/suites/:id', (req, res) => {
    try {
      const nextWorkspace = vault.updateSnapshot((ws) => {
        const base = normalizeWorkspaceSnapshot(ws);
        return {
          ...base,
          loadTestSuites: (base.loadTestSuites || []).filter((s) => s.id !== req.params.id),
        };
      });
      res.json({ workspace: nextWorkspace });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete load test suite' });
    }
  });

  app.post('/api/load-test/history/clear', (_req, res) => {
    try {
      const nextWorkspace = vault.updateSnapshot((ws) => ({
        ...normalizeWorkspaceSnapshot(ws),
        loadTestHistory: [],
      }));
      res.json({ workspace: nextWorkspace });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to clear load test history' });
    }
  });

  // API Input Fuzzer Routes
  app.get('/api/fuzz/state', (_req, res) => {
    res.json({
      activeRun: fuzzRunner.getLatestSummary(),
    });
  });

  app.post(
    '/api/fuzz/start',
    asyncRoute(async (req, res) => {
      try {
        const config = req.body as FuzzRunConfig;
        const run = await fuzzRunner.start(config, getActiveProfile());
        res.json({ run });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start API fuzz run' });
      }
    }),
  );

  app.post('/api/fuzz/stop', (_req, res) => {
    const run = fuzzRunner.stop();
    res.json({ run });
  });

  // AI Automated Test Case Generation (@google/genai)
  app.post(
    '/api/tests/generate',
    asyncRoute(async (req, res) => {
      try {
        const { goal, targetUrl, recordedSteps } = req.body as {
          goal: string;
          targetUrl?: string;
          recordedSteps?: AutomationSuite['steps'];
        };
        const result = await generateAutomatedTestSuite({
          goal: goal || 'Verify end-to-end flow and assertions',
          targetUrl: targetUrl || chromium.getStatus().currentUrl || '/sandbox/shop',
          recordedSteps: recordedSteps || [],
          recentNetwork: networkBuffer.slice(0, 20),
          profile: getActiveProfile(),
        });
        res.json(result);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'AI test generation failed' });
      }
    }),
  );

  // Plugins System
  app.post(
    '/api/plugins',
    asyncRoute(async (req, res) => {
      try {
        const plugin = req.body as PluginDefinition;
        if (!plugin?.id || !plugin?.name) {
          res.status(400).json({ error: 'Plugin id and name are required' });
          return;
        }
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          const exists = base.plugins.some((p) => p.id === plugin.id);
          return {
            ...base,
            plugins: exists ? base.plugins.map((p) => (p.id === plugin.id ? plugin : p)) : [...base.plugins, plugin],
          };
        });
        await chromium.applyProfileSettings(getActiveProfile(), nextWorkspace.plugins);
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save plugin' });
      }
    }),
  );

  app.delete(
    '/api/plugins/:id',
    asyncRoute(async (req, res) => {
      try {
        const nextWorkspace = vault.updateSnapshot((ws) => {
          const base = normalizeWorkspaceSnapshot(ws);
          return {
            ...base,
            plugins: base.plugins.filter((p) => p.id !== req.params.id || p.builtIn),
          };
        });
        await chromium.applyProfileSettings(getActiveProfile(), nextWorkspace.plugins);
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove plugin' });
      }
    }),
  );

  // Session Video Recordings
  app.post(
    '/api/recordings/start',
    asyncRoute(async (_req, res) => {
      try {
        await chromium.captureSingleFrameFallback();
        const profile = getActiveProfile();
        const started = recorder.start({
          profileId: profile.id,
          profileName: profile.name,
          targetUrl: chromium.getStatus().currentUrl || '/sandbox/shop',
          initialFrameBase64: chromium.getLastFrame(),
        });
        res.json({ recordingId: started.id });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start recording' });
      }
    }),
  );

  app.post(
    '/api/recordings/stop',
    asyncRoute(async (_req, res) => {
      try {
        const meta = await recorder.stop();
        if (!meta) {
          res.status(400).json({ error: 'No active recording to stop.' });
          return;
        }
        const nextWorkspace = vault.updateSnapshot((ws) => ({
          ...normalizeWorkspaceSnapshot(ws),
          recordings: [meta, ...ws.recordings].slice(0, 20),
        }));
        res.json({ workspace: nextWorkspace, recording: meta });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to finalize recording' });
      }
    }),
  );

  app.get('/api/recordings/:id/video', (req, res) => {
    const videoPath = recorder.getVideoPath(req.params.id);
    if (!videoPath) {
      res.status(404).json({ error: 'Recording video file not found.' });
      return;
    }
    res.sendFile(videoPath, { headers: { 'Content-Type': 'video/webm' } });
  });

  app.post('/api/recordings', (req, res) => {
    try {
      const rec = req.body as SessionRecordingMeta;
      const nextWorkspace = vault.updateSnapshot((ws) => ({
        ...normalizeWorkspaceSnapshot(ws),
        recordings: [rec, ...ws.recordings].slice(0, 20),
      }));
      res.json({ workspace: nextWorkspace });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to store recording' });
    }
  });

  app.delete('/api/recordings/:id', (req, res) => {
    try {
      recorder.deleteVideoFile(req.params.id);
      const nextWorkspace = vault.updateSnapshot((ws) => ({
        ...normalizeWorkspaceSnapshot(ws),
        recordings: ws.recordings.filter((r) => r.id !== req.params.id),
      }));
      res.json({ workspace: nextWorkspace });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete recording' });
    }
  });

  // Export & Import
  app.get(
    '/api/export/har',
    asyncRoute(async (req, res) => {
      try {
        const includeSessions = req.query.sessions !== '0';
        const snap = getActiveSnapshot();
        const liveCookies = await chromium.getCookies().catch(() => []);
        const har = buildHarArchive({
          networkLogs: networkBuffer,
          activeProfile: getActiveProfile(),
          profiles: snap.profiles,
          liveCookies,
          currentUrl: chromium.getStatus().currentUrl,
          includeSavedSessions: includeSessions,
        });
        res.setHeader('Content-Type', 'application/har+json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="prismqa-session.har"');
        res.send(JSON.stringify(har, null, 2));
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'HAR export failed' });
      }
    }),
  );

  app.post('/api/export', (req, res) => {
    try {
      const passphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : undefined;
      const bundle = vault.exportBundle(passphrase);
      res.json(bundle);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Export failed' });
    }
  });

  app.post(
    '/api/import',
    asyncRoute(async (req, res) => {
      try {
        const { bundle, passphrase } = req.body as { bundle: unknown; passphrase?: string };
        const check = validateWorkspaceImport(bundle);
        if (!check.valid) {
          res.status(400).json({ error: check.error });
          return;
        }

        let importedSnapshot: WorkspaceSnapshot | undefined = check.snapshot;
        if (check.encryptedBundle?.ciphertext) {
          if (!passphrase) {
            res.status(400).json({ error: 'Passphrase is required to decrypt this bundle.' });
            return;
          }
          importedSnapshot = decryptJsonPayload<WorkspaceSnapshot>(
            check.encryptedBundle.ciphertext,
            passphrase,
          );
        }

        if (!importedSnapshot) {
          res.status(400).json({ error: 'No workspace payload found in import bundle.' });
          return;
        }

        const normalizedImport = normalizeWorkspaceSnapshot(importedSnapshot);
        const nextWorkspace = vault.updateSnapshot(() => normalizedImport);
        extensionStore.syncAll(nextWorkspace.extensions || []);
        await chromium.updateRuntimePolicies({
          scrapeConfig: nextWorkspace.scrapeConfig,
          scriptMonitorConfig: nextWorkspace.scriptMonitorConfig,
          interceptorConfig: nextWorkspace.interceptorConfig,
          oauthTokens: nextWorkspace.oauthTokens,
          mockRules: nextWorkspace.mockRules,
          extensions: nextWorkspace.extensions,
        });
        await chromium.launch(getActiveProfile(), nextWorkspace.plugins, '/sandbox/shop');
        broadcastWs({ type: 'state-sync', payload: getStatePayload() });
        res.json({ workspace: nextWorkspace });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Import failed' });
      }
    }),
  );
}
