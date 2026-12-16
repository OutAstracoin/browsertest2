import type { Express } from 'express';
import { normalizeInterceptorConfig } from '../../src/shared/interceptor';
import { clampMockDelayMs, clampMockStatusCode, validateMockRulePattern } from '../../src/shared/mockRules';
import { oauthHeaderError } from '../../src/shared/oauth';
import { validateProxyHeaderRule } from '../../src/shared/proxyHeaders';
import type {
  InterceptorResolution,
  MockRule,
  OAuthTokenEntry,
  ProxyHeaderRule,
  ProxyHeaderScope,
  RequestInterceptorConfig,
} from '../../src/shared/types';
import { asyncRoute, HttpError, type WorkbenchContext } from '../context';
import { testUpstreamProxyConnectivity } from '../proxy';
import { checkProxyDiagnostics } from '../proxyDiagnostics';
import { upsertItemById } from '../workspaceService';

const VALID_MOCK_METHODS = new Set(['ALL', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

export function registerProxyPolicyRoutes(app: Express, ctx: WorkbenchContext): void {
  const { workspaceService, chromium, getProxyHeaderRules, getStatePayload, broadcastWs } = ctx;

  // Request Interceptor Routes (default disabled)
  app.post(
    '/api/interceptor/config',
    asyncRoute(async (req, res) => {
      const cfg = normalizeInterceptorConfig((req.body || {}) as Partial<RequestInterceptorConfig>);
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        interceptorConfig: cfg,
      }));
      await chromium.updateRuntimePolicies({ interceptorConfig: cfg });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, pendingIntercepts: chromium.getPendingIntercepts() });
    }, 400),
  );

  app.post(
    '/api/interceptor/resolve/:requestId',
    asyncRoute(async (req, res) => {
      const body = (req.body || {}) as Partial<InterceptorResolution>;
      const result = await chromium.resolveIntercept(req.params.requestId, body);
      if (!result.ok) {
        throw new HttpError(result.status, result.error || 'Failed to resolve intercepted request');
      }
      res.json({ ok: true, pendingIntercepts: chromium.getPendingIntercepts() });
    }, 400),
  );

  app.post(
    '/api/interceptor/forward-all',
    asyncRoute(async (_req, res) => {
      const forwarded = await chromium.forwardAllIntercepts();
      res.json({ ok: true, forwarded, pendingIntercepts: chromium.getPendingIntercepts() });
    }, 500),
  );

  app.post(
    '/api/interceptor/drop-all',
    asyncRoute(async (_req, res) => {
      const dropped = await chromium.dropAllIntercepts();
      res.json({ ok: true, dropped, pendingIntercepts: chromium.getPendingIntercepts() });
    }, 500),
  );

  // OAuth Token Vault Routes (Encrypted inside VaultSnapshot)
  app.post(
    '/api/oauth-tokens',
    asyncRoute(async (req, res) => {
      const body = (req.body || {}) as Partial<OAuthTokenEntry>;
      if (!body.name?.trim() || !body.accessToken?.trim()) {
        throw new HttpError(400, 'Token name and access token value are required');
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
      const error = oauthHeaderError(entry);
      if (error) throw new HttpError(400, error);
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        oauthTokens: upsertItemById(base.oauthTokens, entry, 'prepend'),
      }));
      await chromium.updateRuntimePolicies({ oauthTokens: nextWorkspace.oauthTokens });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, token: entry });
    }, 400),
  );

  app.delete(
    '/api/oauth-tokens/:id',
    asyncRoute(async (req, res) => {
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        oauthTokens: (base.oauthTokens || []).filter((t) => t.id !== req.params.id),
      }));
      await chromium.updateRuntimePolicies({ oauthTokens: nextWorkspace.oauthTokens });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // Mock Rules Editor Routes (Proxy + CDP Response Overrides)
  app.post(
    '/api/mock-rules',
    asyncRoute(async (req, res) => {
      const body = (req.body || {}) as Partial<MockRule>;
      if (!body.name?.trim()) {
        throw new HttpError(400, 'Mock rule name is required');
      }
      const matchType = body.matchType === 'wildcard' || body.matchType === 'regex' ? body.matchType : 'contains';
      const patternCheck = validateMockRulePattern(matchType, body.urlPattern || '');
      if (!patternCheck.valid) {
        throw new HttpError(400, patternCheck.error || 'Invalid URL pattern');
      }

      const rawMethod = String(body.method || 'ALL').toUpperCase();
      const method = (VALID_MOCK_METHODS.has(rawMethod) ? rawMethod : 'ALL') as MockRule['method'];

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

      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        mockRules: upsertItemById(base.mockRules, rule, 'prepend'),
      }));
      await chromium.updateRuntimePolicies({ mockRules: nextWorkspace.mockRules });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, rule });
    }, 400),
  );

  app.delete(
    '/api/mock-rules/:id',
    asyncRoute(async (req, res) => {
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        mockRules: (base.mockRules || []).filter((r) => r.id !== req.params.id),
      }));
      await chromium.updateRuntimePolicies({ mockRules: nextWorkspace.mockRules });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // Persistent Proxy Header Injection Routes
  app.get('/api/proxy-headers', (_req, res) => {
    res.json({ proxyHeaderRules: getProxyHeaderRules() });
  });

  app.post(
    '/api/proxy-headers',
    asyncRoute(async (req, res) => {
      const body = (req.body || {}) as Partial<ProxyHeaderRule>;
      const scope: ProxyHeaderScope = body.scope === 'domain' ? 'domain' : 'all';
      const validation = validateProxyHeaderRule({
        name: body.name,
        value: body.value,
        scope,
        domainPattern: body.domainPattern,
      });
      if (!validation.valid) {
        throw new HttpError(400, validation.error || 'Invalid proxy header rule');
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

      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        proxyHeaderRules: upsertItemById(base.proxyHeaderRules, rule, 'prepend'),
      }));

      await chromium.updateRuntimePolicies({ proxyHeaderRules: nextWorkspace.proxyHeaderRules });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, rule });
    }, 400),
  );

  app.delete(
    '/api/proxy-headers/:id',
    asyncRoute(async (req, res) => {
      const targetId = String(req.params.id || '');
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        proxyHeaderRules: (base.proxyHeaderRules || []).filter((item) => item.id !== targetId),
      }));
      await chromium.updateRuntimePolicies({ proxyHeaderRules: nextWorkspace.proxyHeaderRules });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.post(
    '/api/proxy-headers/bulk',
    asyncRoute(async (req, res) => {
      const action = String(req.body?.action || '');
      if (!['enable-all', 'disable-all', 'clear'].includes(action)) {
        throw new HttpError(400, 'Unsupported bulk action');
      }
      const now = new Date().toISOString();
      const nextWorkspace = workspaceService.mutate((base) => {
        const list = base.proxyHeaderRules || [];
        const updated =
          action === 'clear'
            ? []
            : list.map((item) => ({ ...item, enabled: action === 'enable-all', updatedAt: now }));
        return { ...base, proxyHeaderRules: updated };
      });
      await chromium.updateRuntimePolicies({ proxyHeaderRules: nextWorkspace.proxyHeaderRules });
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  // External classification always needs a separate, explicit acknowledgement.
  app.post(
    '/api/proxy/classify',
    asyncRoute(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!req.is('application/json')) throw new HttpError(415, 'Proxy diagnostics require a JSON request.');
      const result = await checkProxyDiagnostics(req.body?.config, req.body?.consent);
      res.json(result);
    }, 400),
  );

  // Upstream Proxy Connectivity Test
  app.post(
    '/api/proxy/test',
    asyncRoute(async (req, res) => {
      const result = await testUpstreamProxyConnectivity(req.body);
      res.json(result);
    }, 400),
  );
}
