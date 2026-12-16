import type { Express, Request, Response } from 'express';
import { parseAndValidateGraphQL } from '../src/shared/graphql';
import { decodeJwtPreview, maskOAuthToken } from '../src/shared/oauth';
import {
  renderSandboxChallengePage,
  renderSandboxLabPage,
  renderSandboxLoginPage,
  renderSandboxPrivacyProbePage,
  renderSandboxShopPage,
} from './sandboxPages';

export function registerSandboxRoutes(app: Express): void {
  app.get('/api/sandbox/catalog', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      items: [
        { id: 'pro-probe', name: 'Hardware Probe Kit', price: 149, sku: 'PRB-01', category: 'Hardware' },
        { id: 'proxy-node', name: 'Middleman Edge Relay', price: 89, sku: 'PRX-04', category: 'Network' },
        { id: 'vault-key', name: 'AES-256 Vault Module', price: 59, sku: 'VLT-09', category: 'Security' },
      ],
      inspectedHeader: req.headers['x-qa-suite'] || null,
    });
  });

  app.get('/api/sandbox/echo-headers', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      method: req.method,
      ip: req.ip,
      headers: req.headers,
      cookies: req.headers.cookie || '',
      timestamp: new Date().toISOString(),
    });
  });

  app.all('/api/sandbox/oauth-whoami', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = String(req.headers.authorization || '').trim();
    if (!authHeader) {
      res.status(401).json({
        authenticated: false,
        message: 'No Authorization header received. Enable a matching token in OAuth Token Vault.',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    const spaceIdx = authHeader.indexOf(' ');
    const scheme = spaceIdx > 0 ? authHeader.slice(0, spaceIdx) : 'Token';
    const rawSecret = spaceIdx > 0 ? authHeader.slice(spaceIdx + 1) : authHeader;
    const jwt = decodeJwtPreview(rawSecret);
    res.json({
      authenticated: true,
      scheme,
      tokenPreview: maskOAuthToken(rawSecret),
      isJwt: jwt.isJwt,
      claims: jwt.payload || null,
      isExpired: jwt.isExpired ?? false,
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/sandbox/login', (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email : 'qa@prism.dev';
    const sessionToken = `sess_${Buffer.from(email).toString('base64url').slice(0, 12)}_${Date.now()}`;
    res.cookie('prism_qa_session', sessionToken, {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
    });
    res.cookie('prism_qa_pref', 'env=staging', {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
    });
    res.json({ authenticated: true, email, sessionToken });
  });

  app.post('/api/sandbox/challenge-verify', (req: Request, res: Response) => {
    const bypassHeader = req.headers['x-qa-challenge-bypass'];
    const solvedManually = req.body?.manualVerified === true;
    if (bypassHeader || solvedManually) {
      res.cookie('prism_challenge_cleared', '1', { sameSite: 'lax', path: '/' });
      res.json({
        cleared: true,
        method: bypassHeader ? 'staging-bypass-header' : 'manual-human-verification',
      });
      return;
    }
    res.status(403).json({
      cleared: false,
      message: 'Complete manual verification or enable staging QA bypass header.',
    });
  });

  app.get('/sandbox/sw.js', (_req: Request, res: Response) => {
    res.type('application/javascript').send(`
      self.addEventListener('install', (e) => { self.skipWaiting(); });
      self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
      self.addEventListener('fetch', () => {});
    `);
  });

  // Built-in GraphQL QA Endpoint (validates syntax & returns realistic query/mutation responses)
  const sandboxOrders: Array<{ id: string; sku: string; qty: number; note: string; createdAt: string }> = [
    { id: 'ord-100', sku: 'PRB-01', qty: 1, note: 'Initial baseline', createdAt: new Date().toISOString() },
  ];
  const catalogItems = [
    { id: 'pro-probe', name: 'Hardware Probe Kit', price: 149, sku: 'PRB-01', category: 'Hardware', inStock: true },
    { id: 'proxy-node', name: 'Middleman Edge Relay', price: 89, sku: 'PRX-04', category: 'Network', inStock: true },
    { id: 'vault-key', name: 'AES-256 Vault Module', price: 59, sku: 'VLT-09', category: 'Security', inStock: false },
  ];

  app.all('/api/sandbox/graphql', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    let queryText = '';
    let operationName: string | null = null;
    let variables: Record<string, unknown> | null = null;

    if (req.method === 'GET') {
      queryText = typeof req.query.query === 'string' ? req.query.query : '';
      operationName = typeof req.query.operationName === 'string' ? req.query.operationName : null;
      if (typeof req.query.variables === 'string' && req.query.variables.trim()) {
        try {
          variables = JSON.parse(req.query.variables) as Record<string, unknown>;
        } catch {
          res.status(400).json({ errors: [{ message: 'Invalid JSON in query parameter "variables"' }] });
          return;
        }
      }
    } else if (typeof req.body === 'string') {
      queryText = req.body;
    } else if (req.body && typeof req.body === 'object') {
      const payload = Array.isArray(req.body) ? req.body[0] : req.body;
      queryText = typeof payload?.query === 'string' ? payload.query : '';
      operationName = typeof payload?.operationName === 'string' ? payload.operationName : null;
      if (payload?.variables && typeof payload.variables === 'object') {
        variables = payload.variables as Record<string, unknown>;
      }
    }

    const validation = parseAndValidateGraphQL(queryText, variables, operationName);
    if (!validation.valid) {
      res.status(400).json({
        data: null,
        errors: validation.errors.map((message) => ({ message })),
      });
      return;
    }

    if (validation.operationType === 'mutation') {
      const sku = typeof variables?.sku === 'string' ? variables.sku : 'PRB-01';
      const qty = typeof variables?.qty === 'number' ? variables.qty : 1;
      const note = typeof variables?.note === 'string' ? variables.note : 'QA GraphQL mutation';
      const order = {
        id: `ord-${100 + sandboxOrders.length}`,
        sku,
        qty,
        note,
        createdAt: new Date().toISOString(),
      };
      sandboxOrders.unshift(order);
      if (sandboxOrders.length > 25) sandboxOrders.length = 25;
      res.json({
        data: {
          createOrder: order,
        },
      });
      return;
    }

    const categoryFilter = typeof variables?.category === 'string' ? variables.category : null;
    const filteredCatalog = categoryFilter
      ? catalogItems.filter((item) => item.category.toLowerCase() === categoryFilter.toLowerCase())
      : catalogItems;

    res.json({
      data: {
        ping: { ok: true, service: 'PrismQA Sandbox GraphQL', timestamp: new Date().toISOString() },
        catalog: filteredCatalog,
        recentOrders: sandboxOrders.slice(0, 5),
      },
    });
  });

  // Built-in Rate-Limited API Endpoint for Load Testing & Burst Replay Verification
  const rateTimestamps: number[] = [];
  app.all('/api/sandbox/rate-limited', (req: Request, res: Response) => {
    const windowMs = Math.max(1000, Math.min(60000, Number(req.query.windowMs) || 5000));
    const maxPerWindow = Math.max(2, Math.min(200, Number(req.query.limit) || 12));
    if (req.query.reset === '1') {
      rateTimestamps.length = 0;
    }

    const now = Date.now();
    while (rateTimestamps.length > 0 && rateTimestamps[0] !== undefined && now - rateTimestamps[0] > windowMs) {
      rateTimestamps.shift();
    }

    const jitterMs = 4 + Math.floor(Math.random() * 14);
    setTimeout(() => {
      const checkNow = Date.now();
      while (rateTimestamps.length > 0 && rateTimestamps[0] !== undefined && checkNow - rateTimestamps[0] > windowMs) {
        rateTimestamps.shift();
      }
      if (rateTimestamps.length >= maxPerWindow) {
        const oldest = rateTimestamps[0] ?? checkNow;
        const retrySec = Math.max(1, Math.ceil((oldest + windowMs - checkNow) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        res.setHeader('X-RateLimit-Limit', String(maxPerWindow));
        res.setHeader('X-RateLimit-Remaining', '0');
        res.status(429).json({
          error: 'Too Many Requests',
          limit: maxPerWindow,
          windowMs,
          retryAfterSec: retrySec,
        });
        return;
      }

      rateTimestamps.push(checkNow);
      const remaining = Math.max(0, maxPerWindow - rateTimestamps.length);
      res.setHeader('X-RateLimit-Limit', String(maxPerWindow));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        remaining,
        limit: maxPerWindow,
        method: req.method,
        receivedAt: new Date(checkNow).toISOString(),
      });
    }, jitterMs);
  });

  // Built-in API Fuzz QA Endpoint for validating malformed JSON, SQLi sanitization, and boundary limits
  app.all('/api/sandbox/fuzz-target', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const queryVal = typeof req.query.q === 'string' ? req.query.q : undefined;
    const headerVal = typeof req.headers['x-fuzz-input'] === 'string' ? req.headers['x-fuzz-input'] : undefined;
    const bodyIsArray = Array.isArray(req.body);
    const bodyObj = !bodyIsArray && req.body && typeof req.body === 'object'
      ? (req.body as Record<string, unknown>)
      : null;

    if (req.method !== 'GET' && req.method !== 'HEAD' && bodyIsArray) {
      res.status(422).json({
        error: 'Validation failed: root payload must be a JSON object.',
        code: 'INVALID_ROOT_TYPE',
      });
      return;
    }

    const candidates: Array<{ source: string; value: string }> = [];
    if (queryVal !== undefined) candidates.push({ source: 'query.q', value: queryVal });
    if (headerVal !== undefined) candidates.push({ source: 'header.x-fuzz-input', value: headerVal });
    if (bodyObj) {
      for (const [k, v] of Object.entries(bodyObj)) {
        candidates.push({ source: `body.${k}`, value: v === undefined || v === null ? '' : String(v) });
      }
    }

    for (const item of candidates) {
      if (item.value === '9999999999999999') {
        res.status(500).json({
          error: `RangeError: 64-bit integer overflow in sandbox fuzz target (${item.source})`,
          code: 'SANDBOX_BOUNDARY_OVERFLOW',
        });
        return;
      }
      if (item.value.includes('\u0000')) {
        res.status(400).json({
          error: `Rejected embedded null byte in ${item.source}`,
          code: 'INVALID_ENCODING',
        });
        return;
      }
      if (/('|"|--|;\s*select|\bunion\s+select\b)/i.test(item.value)) {
        res.status(400).json({
          error: `Rejected potential SQL metacharacter sequence in ${item.source} (parameterized guard).`,
          code: 'INPUT_SANITIZATION_BLOCK',
        });
        return;
      }
      if (item.value.length > 512) {
        res.status(413).json({
          error: `Input length (${item.value.length}) exceeds 512 character cap in ${item.source}.`,
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }
      if (item.value.trim() === '' || item.value === '-1') {
        res.status(422).json({
          error: `Boundary validation failed for ${item.source}: non-empty positive value expected.`,
          code: 'BOUNDARY_VALIDATION_ERROR',
        });
        return;
      }
    }

    res.json({
      ok: true,
      validated: true,
      method: req.method,
      inspectedCount: candidates.length,
      timestamp: new Date().toISOString(),
    });
  });

  // Built-in QA Sandbox HTML Targets
  app.get('/sandbox/shop', (_req: Request, res: Response) => {
    res.type('html').send(renderSandboxShopPage());
  });

  app.get('/sandbox/login', (_req: Request, res: Response) => {
    res.type('html').send(renderSandboxLoginPage());
  });

  app.get('/sandbox/privacy-probe', (_req: Request, res: Response) => {
    res.type('html').send(renderSandboxPrivacyProbePage());
  });

  app.get('/sandbox/challenge', (req: Request, res: Response) => {
    const rawBypass = req.headers['x-qa-challenge-bypass'];
    const bypassHeader = Array.isArray(rawBypass) ? rawBypass[0] : rawBypass;
    res.type('html').send(renderSandboxChallengePage(bypassHeader));
  });

  app.get('/sandbox/lab', (_req: Request, res: Response) => {
    res.type('html').send(renderSandboxLabPage());
  });
}
