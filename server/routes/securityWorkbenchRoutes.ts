import type { Express } from 'express';
import {
  networkLogToBCheckMessage,
  runBCheckAgainstMessages,
  validateBCheckScript,
  type BCheckHttpMessage,
} from '../../src/shared/bchecks';
import { normalizeProxyMitmConfig } from '../../src/shared/defaults';
import { MATCH_REPLACE_TARGETS, validateMatchReplaceRule } from '../../src/shared/matchReplace';
import type {
  BCheckScript,
  MatchReplaceRule,
  MatchReplaceTarget,
  ProjectDbAnnotation,
  ProxyMitmConfig,
} from '../../src/shared/types';
import { asyncRoute, HttpError, type WorkbenchContext } from '../context';
import { normalizeCertHostname } from '../tlsCa';
import { upsertItemById } from '../workspaceService';
import { applyBulkRuleAction, parseBulkRuleAction } from './routeHelpers';

const VALID_MR_TARGETS = new Set<MatchReplaceTarget>(MATCH_REPLACE_TARGETS.map((t) => t.value));

export function registerSecurityWorkbenchRoutes(app: Express, ctx: WorkbenchContext): void {
  const {
    workspaceService,
    ca,
    projectDb,
    proxyPort,
    networkBuffer,
    getMatchReplaceRules,
    getBCheckScripts,
    getProxyMitmConfig,
    getStatePayload,
    broadcastWs,
  } = ctx;

  // =========================================================================
  // Match & Replace Rules (Live Proxy Request & Response Rewriting)
  // =========================================================================
  app.get('/api/match-replace', (_req, res) => {
    res.json({ matchReplaceRules: getMatchReplaceRules() });
  });

  app.post(
    '/api/match-replace',
    asyncRoute(async (req, res) => {
      const body = (req.body || {}) as Partial<MatchReplaceRule>;
      const target: MatchReplaceTarget = VALID_MR_TARGETS.has(body.target as MatchReplaceTarget)
        ? (body.target as MatchReplaceTarget)
        : 'response-body';
      const candidate: MatchReplaceRule = {
        id:
          typeof body.id === 'string' && body.id.trim()
            ? body.id.trim()
            : `mr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: typeof body.name === 'string' ? body.name.trim() : '',
        enabled: body.enabled !== false,
        target,
        urlPattern: typeof body.urlPattern === 'string' ? body.urlPattern.trim() : '',
        match: typeof body.match === 'string' ? body.match : '',
        replace: typeof body.replace === 'string' ? body.replace : '',
        isRegex: Boolean(body.isRegex),
        caseSensitive: Boolean(body.caseSensitive),
        comment:
          typeof body.comment === 'string' && body.comment.trim()
            ? body.comment.trim().slice(0, 200)
            : undefined,
        updatedAt: new Date().toISOString(),
      };

      const validation = validateMatchReplaceRule(candidate);
      if (!validation.valid) {
        throw new HttpError(400, validation.error || 'Invalid Match & Replace rule.');
      }

      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        matchReplaceRules: upsertItemById(base.matchReplaceRules, candidate, 'prepend'),
      }));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, rule: candidate });
    }, 400),
  );

  app.delete(
    '/api/match-replace/:id',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id || '');
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        matchReplaceRules: (base.matchReplaceRules || []).filter((item) => item.id !== id),
      }));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.post(
    '/api/match-replace/bulk',
    asyncRoute(async (req, res) => {
      const action = parseBulkRuleAction(req.body?.action, 'Unsupported Match & Replace bulk action.');
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        matchReplaceRules: applyBulkRuleAction(base.matchReplaceRules, action),
      }));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // =========================================================================
  // BChecks Editor & Passive Security Check Runner
  // =========================================================================
  app.get('/api/bchecks', (_req, res) => {
    res.json({ bcheckScripts: getBCheckScripts() });
  });

  app.post(
    '/api/bchecks',
    asyncRoute(async (req, res) => {
      const body = (req.body || {}) as Partial<BCheckScript>;
      const scriptText = typeof body.script === 'string' ? body.script : '';
      if (!scriptText.trim()) {
        throw new HttpError(400, 'BCheck script content cannot be empty.');
      }
      const validation = validateBCheckScript(scriptText);
      const derivedName =
        (typeof body.name === 'string' && body.name.trim()) ||
        validation.parsed?.name ||
        'Untitled BCheck';

      const entry: BCheckScript = {
        id:
          typeof body.id === 'string' && body.id.trim()
            ? body.id.trim()
            : `bcheck-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: derivedName.slice(0, 120),
        enabled: body.enabled !== false,
        script: scriptText,
        updatedAt: new Date().toISOString(),
      };

      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        bcheckScripts: upsertItemById(base.bcheckScripts, entry, 'prepend'),
      }));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, script: entry, validation });
    }, 400),
  );

  app.delete(
    '/api/bchecks/:id',
    asyncRoute(async (req, res) => {
      const id = String(req.params.id || '');
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        bcheckScripts: (base.bcheckScripts || []).filter((item) => item.id !== id),
      }));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.post(
    '/api/bchecks/validate',
    asyncRoute(async (req, res) => {
      const script = typeof req.body?.script === 'string' ? req.body.script : '';
      res.json(validateBCheckScript(script));
    }, 400),
  );

  app.post(
    '/api/bchecks/run',
    asyncRoute(async (req, res) => {
      const script = typeof req.body?.script === 'string' ? req.body.script : '';
      if (!script.trim()) {
        throw new HttpError(400, 'BCheck script is required.');
      }

      const mode = req.body?.mode === 'fixture' ? 'fixture' : 'traffic';
      let messages: BCheckHttpMessage[] = [];

      if (mode === 'fixture' && req.body?.fixture && typeof req.body.fixture === 'object') {
        const fx = req.body.fixture as Partial<BCheckHttpMessage>;
        messages = [
          {
            id: 'fixture-1',
            method: String(fx.method || 'GET').toUpperCase(),
            url: String(fx.url || 'http://127.0.0.1:3000/sandbox/shop'),
            status: Number(fx.status || 200),
            requestHeaders:
              fx.requestHeaders && typeof fx.requestHeaders === 'object' ? fx.requestHeaders : {},
            responseHeaders:
              fx.responseHeaders && typeof fx.responseHeaders === 'object' ? fx.responseHeaders : {},
            requestBody: typeof fx.requestBody === 'string' ? fx.requestBody : '',
            responseBody: typeof fx.responseBody === 'string' ? fx.responseBody : '',
          },
        ];
      } else {
        const fromDb = projectDb.searchTransactions({ limit: 150 }).items;
        const sourceEntries = fromDb.length > 0 ? fromDb : networkBuffer.slice(0, 150);
        messages = sourceEntries.map(networkLogToBCheckMessage);
      }

      const result = runBCheckAgainstMessages(script, messages);
      res.json(result);
    }, 400),
  );

  // =========================================================================
  // Interception Proxy Data Plane: Local Root CA, Dynamic Leaf Certs & MITM Config
  // =========================================================================
  app.get('/api/proxy/ca-info', (_req, res) => {
    const meta = ca.getMetadata();
    res.json({
      ...meta,
      mitmConfig: getProxyMitmConfig(),
      proxyPort,
    });
  });

  app.get('/api/proxy/ca.pem', (_req, res) => {
    const pem = ca.getRootCaPem();
    res.setHeader('Content-Type', 'application/x-pem-file');
    res.setHeader('Content-Disposition', 'attachment; filename="prismqa-root-ca.pem"');
    res.send(pem);
  });

  app.post(
    '/api/proxy/mitm-config',
    asyncRoute(async (req, res) => {
      const nextCfg = normalizeProxyMitmConfig((req.body || {}) as Partial<ProxyMitmConfig>);
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        proxyMitmConfig: nextCfg,
      }));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({
        workspace: nextWorkspace,
        mitmConfig: nextCfg,
        caInfo: {
          ...ca.getMetadata(),
          mitmConfig: nextCfg,
          proxyPort,
        },
      });
    }, 400),
  );

  app.post(
    '/api/proxy/ca/probe-leaf',
    asyncRoute(async (req, res) => {
      const rawHostname = typeof req.body?.hostname === 'string' ? req.body.hostname : '';
      const validHost = normalizeCertHostname(rawHostname);
      if (!validHost) {
        throw new HttpError(400, 'Provide a valid DNS hostname or IP address (e.g., api.example.test).');
      }
      const leaf = ca.getLeafCertificate(validHost);
      res.json({
        hostname: leaf.hostname,
        fingerprintSha256: leaf.fingerprintSha256,
        validTo: leaf.validTo,
        issuedAt: leaf.issuedAt,
        cachedLeafHosts: ca.getMetadata().cachedLeafHosts,
      });
    }, 400),
  );

  // =========================================================================
  // Portable Single-File Project SQLite Database & FTS5 Indexing Engine
  // =========================================================================
  app.get('/api/project-db/stats', (_req, res) => {
    res.json(projectDb.getStats());
  });

  app.get(
    '/api/project-db/search',
    asyncRoute(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const method = typeof req.query.method === 'string' ? req.query.method : 'ALL';
      const statusGroup = typeof req.query.statusGroup === 'string' ? req.query.statusGroup : 'ALL';
      const host = typeof req.query.host === 'string' ? req.query.host : '';
      const protocol = typeof req.query.protocol === 'string' ? req.query.protocol : 'ALL';
      const annotatedOnly = req.query.annotatedOnly === '1' || req.query.annotatedOnly === 'true';
      const limit = Number(req.query.limit || 60);
      const offset = Number(req.query.offset || 0);

      const result = projectDb.searchTransactions({
        q,
        method,
        statusGroup,
        host,
        protocol,
        annotatedOnly,
        limit,
        offset,
      });
      res.json(result);
    }, 400),
  );

  app.get(
    '/api/project-db/sitemap',
    asyncRoute(async (req, res) => {
      const host = typeof req.query.host === 'string' ? req.query.host : '';
      res.json({ nodes: projectDb.getSiteMap(host) });
    }, 400),
  );

  app.get('/api/project-db/annotations', (_req, res) => {
    res.json({ annotations: projectDb.getAnnotations() });
  });

  app.post(
    '/api/project-db/annotations',
    asyncRoute(async (req, res) => {
      const body = (req.body || {}) as Partial<ProjectDbAnnotation>;
      const targetType =
        body.targetType === 'ws' || body.targetType === 'sitemap' ? body.targetType : 'http';
      const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
      const label = typeof body.label === 'string' ? body.label.trim() : '';
      if (!targetId || !label) {
        throw new HttpError(400, 'Annotation targetId and label are required.');
      }
      const annotation = projectDb.upsertAnnotation({
        targetType,
        targetId,
        label,
        color: body.color,
        note: typeof body.note === 'string' ? body.note : '',
      });
      res.json({ annotation, stats: projectDb.getStats() });
    }, 400),
  );

  app.delete(
    '/api/project-db/annotations/:id',
    asyncRoute(async (req, res) => {
      projectDb.deleteAnnotation(String(req.params.id || ''));
      res.json({ ok: true, stats: projectDb.getStats() });
    }, 400),
  );

  app.post(
    '/api/project-db/clear',
    asyncRoute(async (_req, res) => {
      projectDb.clearCapturedData();
      res.json({ ok: true, stats: projectDb.getStats() });
    }, 500),
  );

  app.get(
    '/api/project-db/download',
    asyncRoute(async (_req, res) => {
      const filePath = projectDb.preparePortableSnapshot();
      res.download(filePath, projectDb.dbFileName);
    }, 500),
  );
}
