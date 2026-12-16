import type { Express } from 'express';
import { validateConsoleExpression } from '../../src/shared/consoleTerminal';
import { createDefaultTlsFingerprint } from '../../src/shared/defaults';
import { sanitizeCertificatePins } from '../../src/shared/tls';
import type { ChromiumExtension, ScriptMonitorConfig, TlsFingerprintConfig } from '../../src/shared/types';
import { asyncRoute, HttpError, type WorkbenchContext } from '../context';
import { runLiveTlsFingerprintProbe } from '../tlsProbe';
import { upsertItemById } from '../workspaceService';

export function registerInspectorRoutes(app: Express, ctx: WorkbenchContext): void {
  const {
    workspaceService,
    chromium,
    extensionStore,
    networkBuffer,
    consoleBuffer,
    wsFramesBuffer,
    wsConnectionsMap,
    getActiveProfile,
    getExtensions,
    getStatePayload,
    broadcastWs,
  } = ctx;

  // Script Generation / Compilation / Build Guard Routes
  app.post(
    '/api/scripts/config',
    asyncRoute(async (req, res) => {
      const cfg = req.body as ScriptMonitorConfig;
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        scriptMonitorConfig: cfg,
      }));
      await chromium.updateRuntimePolicies({ scriptMonitorConfig: cfg });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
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
    }, 500),
  );

  // Chromium Extensions Manager Routes
  app.post(
    '/api/extensions',
    asyncRoute(async (req, res) => {
      const ext = req.body as ChromiumExtension;
      if (!ext?.id || !ext?.name) {
        throw new HttpError(400, 'Extension id and name are required');
      }
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        extensions: upsertItemById(base.extensions, ext, 'append'),
      }));
      extensionStore.writeExtensionPackage(ext);
      await chromium.updateRuntimePolicies({ extensions: nextWorkspace.extensions });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.delete(
    '/api/extensions/:id',
    asyncRoute(async (req, res) => {
      const existing = getExtensions().find((e) => e.id === req.params.id);
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        extensions: (base.extensions || []).filter((e) => e.id !== req.params.id || e.builtIn),
      }));
      if (existing && !existing.builtIn) {
        extensionStore.removeExtensionPackage(existing);
      }
      await chromium.updateRuntimePolicies({ extensions: nextWorkspace.extensions });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // Interactive Chromium Console REPL Evaluation
  app.post(
    '/api/console/eval',
    asyncRoute(async (req, res) => {
      const checked = validateConsoleExpression(req.body?.expression, req.body?.timeoutMs);
      if (!checked.valid) {
        throw new HttpError(400, checked.error);
      }
      const awaitPromise = req.body?.awaitPromise !== false;
      const result = await chromium.evaluateConsoleExpression(checked.expression, {
        awaitPromise,
        timeoutMs: checked.timeoutMs,
      });
      res.json({ result });
    }, 400),
  );

  // Network & Console Buffer Clear
  app.post('/api/logs/clear', (req, res) => {
    const target = String(req.body?.target || 'all');
    if (target === 'network' || target === 'all') networkBuffer.length = 0;
    if (target === 'console' || target === 'all') consoleBuffer.length = 0;
    res.json({ ok: true });
  });
}
