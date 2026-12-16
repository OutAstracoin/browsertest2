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
import { asyncRoute, HttpError, type WorkbenchContext } from '../context';
import { generateAutomatedTestSuite } from '../gemini';
import { decryptJsonPayload } from '../vault';
import { upsertItemById } from '../workspaceService';

export function registerAutomationRoutes(app: Express, ctx: WorkbenchContext): void {
  const {
    vault,
    workspaceService,
    chromium,
    recorder,
    loadTester,
    fuzzRunner,
    networkBuffer,
    getActiveSnapshot,
    getActiveProfile,
    getStatePayload,
    syncAllRuntimePolicies,
    broadcastWs,
  } = ctx;

  // Automation Suites & Execution
  app.post(
    '/api/suites',
    asyncRoute((req, res) => {
      const incoming = req.body as AutomationSuite;
      if (!incoming?.id || !incoming?.name) {
        throw new HttpError(400, 'Automation suite id and name are required');
      }
      const updated: AutomationSuite = { ...incoming, updatedAt: new Date().toISOString() };
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        suites: upsertItemById(base.suites, updated, 'append'),
      }));
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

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
    }, 500),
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
      const config = req.body as LoadTestConfig;
      const run = await loadTester.start(config, getActiveProfile());
      res.json({ run });
    }, 400),
  );

  app.post('/api/load-test/stop', (_req, res) => {
    const run = loadTester.stop();
    res.json({ run });
  });

  app.post(
    '/api/load-test/suites',
    asyncRoute((req, res) => {
      const incoming = req.body as LoadTestSuite;
      if (!incoming?.id || !incoming?.name || !incoming?.config) {
        throw new HttpError(400, 'Load test suite id, name, and config are required');
      }
      const updated: LoadTestSuite = { ...incoming, updatedAt: new Date().toISOString() };
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        loadTestSuites: upsertItemById(base.loadTestSuites, updated, 'append'),
      }));
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.delete(
    '/api/load-test/suites/:id',
    asyncRoute((req, res) => {
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        loadTestSuites: (base.loadTestSuites || []).filter((s) => s.id !== req.params.id),
      }));
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.post(
    '/api/load-test/history/clear',
    asyncRoute((_req, res) => {
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        loadTestHistory: [],
      }));
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // API Input Fuzzer Routes
  app.get('/api/fuzz/state', (_req, res) => {
    res.json({
      activeRun: fuzzRunner.getLatestSummary(),
    });
  });

  app.post(
    '/api/fuzz/start',
    asyncRoute(async (req, res) => {
      const config = req.body as FuzzRunConfig;
      const run = await fuzzRunner.start(config, getActiveProfile());
      res.json({ run });
    }, 400),
  );

  app.post('/api/fuzz/stop', (_req, res) => {
    const run = fuzzRunner.stop();
    res.json({ run });
  });

  // AI Automated Test Case Generation (@google/genai)
  app.post(
    '/api/tests/generate',
    asyncRoute(async (req, res) => {
      const { goal, targetUrl, recordedSteps } = (req.body || {}) as {
        goal?: string;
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
    }, 500),
  );

  // Plugins System
  app.post(
    '/api/plugins',
    asyncRoute(async (req, res) => {
      const plugin = req.body as PluginDefinition;
      if (!plugin?.id || !plugin?.name) {
        throw new HttpError(400, 'Plugin id and name are required');
      }
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        plugins: upsertItemById(base.plugins, plugin, 'append'),
      }));
      await chromium.applyProfileSettings(getActiveProfile(), nextWorkspace.plugins);
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.delete(
    '/api/plugins/:id',
    asyncRoute(async (req, res) => {
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        plugins: base.plugins.filter((p) => p.id !== req.params.id || p.builtIn),
      }));
      await chromium.applyProfileSettings(getActiveProfile(), nextWorkspace.plugins);
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // Session Video Recordings
  app.post(
    '/api/recordings/start',
    asyncRoute(async (_req, res) => {
      await chromium.captureSingleFrameFallback();
      const profile = getActiveProfile();
      const started = recorder.start({
        profileId: profile.id,
        profileName: profile.name,
        targetUrl: chromium.getStatus().currentUrl || '/sandbox/shop',
        initialFrameBase64: chromium.getLastFrame(),
      });
      res.json({ recordingId: started.id });
    }, 400),
  );

  app.post(
    '/api/recordings/stop',
    asyncRoute(async (_req, res) => {
      const meta = await recorder.stop();
      if (!meta) {
        throw new HttpError(400, 'No active recording to stop.');
      }
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        recordings: [meta, ...base.recordings].slice(0, 20),
      }));
      res.json({ workspace: nextWorkspace, recording: meta });
    }, 500),
  );

  app.get('/api/recordings/:id/video', (req, res) => {
    const videoPath = recorder.getVideoPath(req.params.id);
    if (!videoPath) {
      res.status(404).json({ error: 'Recording video file not found.' });
      return;
    }
    res.sendFile(videoPath, { headers: { 'Content-Type': 'video/webm', 'X-Content-Type-Options': 'nosniff' } });
  });

  app.post(
    '/api/recordings',
    asyncRoute((req, res) => {
      const rec = req.body as SessionRecordingMeta;
      if (!rec?.id) {
        throw new HttpError(400, 'Recording metadata id is required');
      }
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        recordings: [rec, ...base.recordings].slice(0, 20),
      }));
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.delete(
    '/api/recordings/:id',
    asyncRoute((req, res) => {
      recorder.deleteVideoFile(req.params.id);
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        recordings: base.recordings.filter((r) => r.id !== req.params.id),
      }));
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // Export & Import
  app.get(
    '/api/export/har',
    asyncRoute(async (req, res) => {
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
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(JSON.stringify(har, null, 2));
    }, 500),
  );

  app.post(
    '/api/export',
    asyncRoute((req, res) => {
      const passphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : undefined;
      const bundle = vault.exportBundle(passphrase);
      res.json(bundle);
    }, 400),
  );

  app.post(
    '/api/import',
    asyncRoute(async (req, res) => {
      const { bundle, passphrase } = (req.body || {}) as { bundle: unknown; passphrase?: string };
      const check = validateWorkspaceImport(bundle);
      if (!check.valid) {
        throw new HttpError(400, check.error || 'Invalid import bundle');
      }

      let importedSnapshot: WorkspaceSnapshot | undefined = check.snapshot;
      if (check.encryptedBundle?.ciphertext) {
        if (!passphrase) {
          throw new HttpError(400, 'Passphrase is required to decrypt this bundle.');
        }
        const decrypted = decryptJsonPayload<unknown>(check.encryptedBundle.ciphertext, passphrase.trim());
        const decoded = validateWorkspaceImport(decrypted);
        if (!decoded.snapshot) throw new HttpError(400, decoded.error || 'Invalid encrypted workspace payload.');
        importedSnapshot = decoded.snapshot;
      }

      if (!importedSnapshot) {
        throw new HttpError(400, 'No workspace payload found in import bundle.');
      }

      const normalizedImport = normalizeWorkspaceSnapshot(importedSnapshot);
      const nextWorkspace = workspaceService.mutate(() => normalizedImport);
      ctx.disconnectProxyClients();
      await syncAllRuntimePolicies(nextWorkspace);
      await chromium.launch(getActiveProfile(), nextWorkspace.plugins, '/sandbox/shop');
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );
}
