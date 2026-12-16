import type { Express, Request, Response } from 'express';
import { parseAndValidateGraphQL } from '../src/shared/graphql';
import { decodeJwtPreview, maskOAuthToken } from '../src/shared/oauth';

const BASE_SANDBOX_CSS = `
  * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; background: #0f172a; color: #f8fafc; line-height: 1.5; }
  .shell { max-width: 960px; margin: 0 auto; padding: 28px 24px; }
  header { display: flex; align-items: center; justify-content: space-between; padding-bottom: 18px; border-bottom: 1px solid #1e293b; margin-bottom: 24px; }
  nav { display: flex; gap: 16px; font-size: 14px; }
  nav a { color: #94a3b8; text-decoration: none; font-weight: 500; }
  nav a:hover, nav a.active { color: #60a5fa; }
  h1 { font-size: 24px; margin: 0 0 8px; }
  p.sub { color: #94a3b8; margin: 0 0 20px; font-size: 14px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 18px; }
  .btn { background: #2563eb; color: #fff; border: 0; padding: 9px 14px; border-radius: 7px; cursor: pointer; font-weight: 600; font-size: 13px; }
  .btn:hover { background: #1d4ed8; }
  .btn-secondary { background: #334155; color: #e2e8f0; }
  .btn-secondary:hover { background: #475569; }
  input, select { width: 100%; background: #0f172a; border: 1px solid #334155; color: #f8fafc; padding: 9px 12px; border-radius: 7px; font-size: 14px; margin-bottom: 12px; }
  label { display: block; font-size: 12px; color: #cbd5e1; margin-bottom: 5px; font-weight: 600; }
  .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #334155; vertical-align: top; }
  th { color: #94a3b8; font-weight: 600; width: 210px; }
  .banner { background: #172554; border: 1px solid #1d4ed8; padding: 12px 16px; border-radius: 8px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
`;

function renderNav(active: string): string {
  const links = [
    { href: '/sandbox/shop', label: 'QA Storefront', key: 'shop' },
    { href: '/sandbox/login', label: 'Auth & Cookies', key: 'login' },
    { href: '/sandbox/privacy-probe', label: 'Privacy & WebRTC Probe', key: 'privacy' },
    { href: '/sandbox/challenge', label: 'QA Challenge Gate', key: 'challenge' },
    { href: '/sandbox/lab', label: 'WS, Storage & Script Lab', key: 'lab' },
  ];
  return `<header>
    <div style="font-weight:700;font-size:16px;letter-spacing:-0.01em">PrismQA Sandbox Target</div>
    <nav>${links
      .map((l) => `<a href="${l.href}" class="${l.key === active ? 'active' : ''}">${l.label}</a>`)
      .join('')}</nav>
  </header>`;
}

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
    res.status(403).json({ cleared: false, message: 'Complete manual verification or enable staging QA bypass header.' });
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

  app.get('/sandbox/shop', (_req: Request, res: Response) => {
    res.type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"><title>QA Storefront</title><style>${BASE_SANDBOX_CSS}</style></head>
<body><div class="shell">
  ${renderNav('shop')}
  <div class="banner" id="cookie-banner">
    <span>QA Cookie Notice: Click accept or let the Cookie Banner Plugin auto-dismiss.</span>
    <button class="btn btn-secondary" data-qa-cookie-accept onclick="document.getElementById('cookie-banner').style.display='none';document.cookie='qa_consent=accepted;path=/';">Accept Cookies</button>
  </div>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;">
    <div>
      <h1>QA Testing Hardware Storefront</h1>
      <p class="sub">Interactive E2E target page for macro recording, proxy inspection, and cookie persistence.</p>
    </div>
    <div class="card" style="padding:10px 16px;">Cart items: <strong data-testid="cart-count" id="cart-count">0</strong></div>
  </div>
  <div class="grid" id="catalog-grid">Loading catalog...</div>
  <div class="card" style="margin-top:20px;">
    <h3 style="margin-top:0">Order Checkout</h3>
    <label for="customer-note">QA Order Reference</label>
    <input id="customer-note" name="orderNote" placeholder="e.g. E2E-RUN-001" />
    <button class="btn" data-testid="checkout-btn" onclick="submitOrder()">Complete Test Checkout</button>
    <p id="checkout-status" class="mono" style="margin-top:12px;color:#34d399;"></p>
  </div>
</div>
<script>
  let cartCount = 0;
  fetch('/api/sandbox/catalog').then(r => r.json()).then(data => {
    const grid = document.getElementById('catalog-grid');
    grid.innerHTML = data.items.map(item => \`
      <div class="card">
        <div style="font-size:12px;color:#94a3b8">\${item.category} · \${item.sku}</div>
        <h3 style="margin:6px 0">\${item.name}</h3>
        <div style="font-size:18px;font-weight:700;margin-bottom:12px">$\${item.price}</div>
        <button class="btn" data-testid="add-to-cart-\${item.id}" onclick="addToCart('\${item.name}')">Add to Cart</button>
      </div>
    \`).join('');
  });
  function addToCart(name) {
    cartCount += 1;
    document.getElementById('cart-count').textContent = String(cartCount);
    document.cookie = 'qa_last_item=' + encodeURIComponent(name) + ';path=/';
  }
  function submitOrder() {
    const note = document.getElementById('customer-note').value || 'DEFAULT-RUN';
    document.getElementById('checkout-status').textContent = 'Order confirmed for ' + note + ' (' + cartCount + ' items)';
  }
</script>
</body></html>`);
  });

  app.get('/sandbox/login', (_req: Request, res: Response) => {
    res.type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"><title>Auth & Cookies Target</title><style>${BASE_SANDBOX_CSS}</style></head>
<body><div class="shell">
  ${renderNav('login')}
  <h1>Authentication & Session Persistence Target</h1>
  <p class="sub">Sign in to test cookie injection, localStorage capture, and profile isolation.</p>
  <div class="card" style="max-width:440px;">
    <form onsubmit="handleLogin(event)">
      <label for="email">QA Tester Email</label>
      <input id="email" name="email" type="email" value="qa.engineer@prism.local" required />
      <label for="pass">Test Password</label>
      <input id="pass" name="password" type="password" value="test-pass-123" required />
      <button class="btn" type="submit" data-testid="login-submit">Sign In & Issue Session</button>
    </form>
    <div id="auth-result" class="mono" style="margin-top:14px;color:#60a5fa;"></div>
  </div>
</div>
<script>
  const existing = localStorage.getItem('prism_sandbox_user');
  if (existing) {
    document.getElementById('auth-result').textContent = 'Active restored session: ' + existing;
  }
  async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const res = await fetch('/api/sandbox/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    localStorage.setItem('prism_sandbox_user', data.email);
    localStorage.setItem('prism_sandbox_token', data.sessionToken);
    document.getElementById('auth-result').textContent = 'Signed in as ' + data.email + ' · Token: ' + data.sessionToken;
  }
</script>
</body></html>`);
  });

  app.get('/sandbox/privacy-probe', (_req: Request, res: Response) => {
    res.type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"><title>Privacy & WebRTC Probe</title><style>${BASE_SANDBOX_CSS}</style></head>
<body><div class="shell">
  ${renderNav('privacy')}
  <h1>Privacy, Fingerprint & WebRTC Probe</h1>
  <p class="sub">Live verification of User-Agent, custom HTTP headers, device spoofing, and WebRTC leak protection.</p>
  <div class="card" style="margin-bottom:16px;">
    <h3 style="margin-top:0">Navigator & Hardware Spoof Telemetry</h3>
    <table>
      <tbody>
        <tr><th>User-Agent</th><td class="mono" id="p-ua"></td></tr>
        <tr><th>Viewport / DPR / Touch</th><td class="mono" id="p-device"></td></tr>
        <tr><th>Platform / Cores / RAM</th><td class="mono" id="p-hw"></td></tr>
        <tr><th>Screen & Timezone</th><td class="mono" id="p-tz"></td></tr>
        <tr><th>WebGL Vendor / Renderer</th><td class="mono" id="p-webgl"></td></tr>
        <tr><th>Canvas Fingerprint Hash</th><td class="mono" id="p-canvas"></td></tr>
        <tr><th>WebRTC Leak Probe</th><td class="mono" id="p-webrtc">Probing...</td></tr>
      </tbody>
    </table>
  </div>
  <div class="card">
    <h3 style="margin-top:0">Server-Observed HTTP Headers (via Middleman Proxy)</h3>
    <pre class="mono" id="p-headers" style="margin:0;white-space:pre-wrap;color:#93c5fd;">Fetching...</pre>
  </div>
</div>
<script>
  document.getElementById('p-ua').textContent = navigator.userAgent;
  document.getElementById('p-device').textContent = window.innerWidth + 'x' + window.innerHeight + ' · DPR ' + window.devicePixelRatio + 'x · maxTouchPoints=' + (navigator.maxTouchPoints || 0);
  document.getElementById('p-hw').textContent = navigator.platform + ' · ' + navigator.hardwareConcurrency + ' cores · ' + (navigator.deviceMemory || '?') + ' GB · webdriver=' + navigator.webdriver;
  document.getElementById('p-tz').textContent = screen.width + 'x' + screen.height + ' · ' + Intl.DateTimeFormat().resolvedOptions().timeZone + ' · ' + (navigator.languages || []).join(', ');

  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const v = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      document.getElementById('p-webgl').textContent = v + ' | ' + r;
    } else {
      document.getElementById('p-webgl').textContent = 'WebGL unavailable';
    }
  } catch (e) {
    document.getElementById('p-webgl').textContent = 'Error: ' + e.message;
  }

  try {
    const c2 = document.createElement('canvas');
    c2.width = 180; c2.height = 36;
    const ctx = c2.getContext('2d');
    ctx.fillStyle = '#2563eb'; ctx.fillRect(0, 0, 180, 36);
    ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'; ctx.fillText('PrismQA-FP', 10, 22);
    const dataUrl = c2.toDataURL();
    let hash = 0;
    for (let i = 0; i < dataUrl.length; i++) hash = ((hash << 5) - hash + dataUrl.charCodeAt(i)) | 0;
    document.getElementById('p-canvas').textContent = '0x' + (hash >>> 0).toString(16) + ' (mode seed: ' + (window.__PRISM_FP_SEED__ || 'native') + ')';
  } catch (e) {
    document.getElementById('p-canvas').textContent = 'Error: ' + e.message;
  }

  (async function testWebRTC() {
    const el = document.getElementById('p-webrtc');
    const mode = window.__PRISM_WEBRTC_MODE__ || 'default';
    try {
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      const candidates = [];
      pc.onicecandidate = (evt) => {
        if (evt.candidate) candidates.push(evt.candidate.candidate);
      };
      pc.createDataChannel('probe');
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      setTimeout(() => {
        pc.close();
        el.textContent = 'Mode: ' + mode + ' · Host/SRFLX ICE candidates leaked: ' + candidates.length;
      }, 450);
    } catch (err) {
      el.textContent = 'Mode: ' + mode + ' · Blocked cleanly (' + err.message + ')';
    }
  })();

  fetch('/api/sandbox/echo-headers').then(r => r.json()).then(data => {
    document.getElementById('p-headers').textContent = JSON.stringify(data.headers, null, 2);
  });
</script>
</body></html>`);
  });

  app.get('/sandbox/challenge', (req: Request, res: Response) => {
    const hasBypass = Boolean(req.headers['x-qa-challenge-bypass']);
    res.type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"><title>QA Challenge Gate</title><style>${BASE_SANDBOX_CSS}</style></head>
<body><div class="shell">
  ${renderNav('challenge')}
  <h1>Staging QA Challenge & Session Gate</h1>
  <p class="sub">Verifies staging bypass header injection or manual pause-and-resume human verification inside Chromium.</p>
  <div class="card" data-qa-challenge="staging" id="challenge-box">
    <div style="font-weight:700;margin-bottom:8px;">Human Verification Check</div>
    <p class="mono" style="color:${hasBypass ? '#34d399' : '#fbbf24'};margin-top:0;">
      ${hasBypass ? 'Staging bypass header detected: ' + String(req.headers['x-qa-challenge-bypass']).replace(/</g, '&lt;') : 'No staging bypass header detected — manual verification required.'}
    </p>
    <label style="display:flex;align-items:center;gap:10px;cursor:pointer;margin:14px 0;">
      <input type="checkbox" id="human-check" style="width:auto;margin:0;" ${hasBypass ? 'checked' : ''} />
      <span>I confirm this QA test session is human-verified</span>
    </label>
    <button class="btn" data-testid="submit-gate" onclick="verifyGate()">Verify & Continue</button>
    <div id="gate-status" class="mono" style="margin-top:12px;"></div>
  </div>
</div>
<script>
  async function verifyGate() {
    const checked = document.getElementById('human-check').checked;
    const res = await fetch('/api/sandbox/challenge-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manualVerified: checked })
    });
    const data = await res.json();
    const el = document.getElementById('gate-status');
    el.style.color = data.cleared ? '#34d399' : '#f87171';
    el.textContent = data.cleared ? 'Challenge cleared via ' + data.method + ' · Session cookie issued.' : data.message;
  }
</script>
</body></html>`);
  });

  app.get('/sandbox/lab', (_req: Request, res: Response) => {
    res.type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"><title>WS, Storage & Script Lab</title><style>${BASE_SANDBOX_CSS}</style></head>
<body><div class="shell">
  ${renderNav('lab')}
  <h1>WebSocket, Storage & Script Build Lab</h1>
  <p class="sub">Trigger live storage writes, WebSocket/BroadcastChannel messages, and dynamic script/WASM compilations to verify PrismQA scraping & blocking.</p>
  <div class="grid">
    <div class="card">
      <h3 style="margin-top:0">Storage & Workers</h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button class="btn" data-testid="lab-storage-btn" onclick="runStorageBurst()">Mutate Storage / IDB / Cache</button>
        <button class="btn btn-secondary" data-testid="lab-sw-btn" onclick="registerLabWorker()">Register Service Worker</button>
      </div>
      <div id="lab-storage-status" class="mono" style="margin-top:10px;color:#93c5fd;"></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">Messaging & WebSockets</h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button class="btn" data-testid="lab-ws-btn" onclick="runWsPing()">Send WebSocket Ping</button>
        <button class="btn btn-secondary" data-testid="lab-ws-binary-btn" onclick="runWsBinary()">Send WebSocket Binary</button>
        <button class="btn btn-secondary" data-testid="lab-msg-btn" onclick="runPostAndBc()">Emit postMessage & BC</button>
      </div>
      <div id="lab-ws-status" class="mono" style="margin-top:10px;color:#34d399;"></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">Script Build / Compile Events</h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button class="btn" data-testid="lab-eval-btn" onclick="triggerDynamicEval()">Run eval() & Function()</button>
        <button class="btn btn-secondary" data-testid="lab-inline-btn" onclick="triggerInlineAndWorker()">Inject Inline & Blob Worker</button>
        <button class="btn btn-secondary" data-testid="lab-wasm-btn" onclick="triggerWasmCompile()">Compile WebAssembly</button>
      </div>
      <div id="lab-script-status" class="mono" style="margin-top:10px;color:#fbbf24;"></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">GraphQL & OAuth API</h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button class="btn" data-testid="lab-gql-query-btn" onclick="runGraphQLQuery()">Run GraphQL Query</button>
        <button class="btn btn-secondary" data-testid="lab-gql-mutation-btn" onclick="runGraphQLMutation()">Run GraphQL Mutation</button>
        <button class="btn btn-secondary" data-testid="lab-oauth-btn" onclick="runOAuthWhoAmI()">Test OAuth WhoAmI</button>
      </div>
      <div id="lab-gql-status" class="mono" style="margin-top:10px;color:#c084fc;"></div>
    </div>
  </div>
</div>
<script>
  let wsConn = null;
  function ensureWs() {
    if (wsConn && wsConn.readyState === WebSocket.OPEN) return Promise.resolve(wsConn);
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsConn = new WebSocket(proto + '//' + location.host + '/ws-echo');
      wsConn.binaryType = 'arraybuffer';
      wsConn.onopen = () => resolve(wsConn);
      wsConn.onerror = (err) => reject(err);
      wsConn.onmessage = (evt) => {
        if (evt.data instanceof ArrayBuffer) {
          document.getElementById('lab-ws-status').textContent = 'WS Binary Echo received: ' + evt.data.byteLength + ' bytes';
        } else {
          document.getElementById('lab-ws-status').textContent = 'WS Echo received: ' + evt.data;
        }
      };
    });
  }

  async function runWsPing() {
    try {
      const ws = await ensureWs();
      const msg = JSON.stringify({ event: 'qa-ws-ping', ts: Date.now() });
      ws.send(msg);
      document.getElementById('lab-ws-status').textContent = 'WS sent text: ' + msg;
    } catch (e) {
      document.getElementById('lab-ws-status').textContent = 'WS error: ' + e.message;
    }
  }

  async function runWsBinary() {
    try {
      const ws = await ensureWs();
      const encoder = new TextEncoder();
      const payload = encoder.encode('PRISM-BIN\\x01\\x02\\x03ts=' + Date.now());
      ws.send(payload.buffer);
      document.getElementById('lab-ws-status').textContent = 'WS sent binary frame (' + payload.byteLength + ' bytes)';
    } catch (e) {
      document.getElementById('lab-ws-status').textContent = 'WS binary error: ' + e.message;
    }
  }

  function runPostAndBc() {
    window.postMessage({ source: 'prism-lab', action: 'token-refresh', ts: Date.now() }, '*');
    if (window.BroadcastChannel) {
      const bc = new BroadcastChannel('prism_qa_bus');
      bc.postMessage({ channelEvent: 'sync-complete', ts: Date.now() });
      bc.close();
    }
    document.getElementById('lab-ws-status').textContent = 'Dispatched postMessage & BroadcastChannel payload.';
  }

  async function runStorageBurst() {
    const stamp = String(Date.now());
    localStorage.setItem('qa_lab_token', 'tok_' + stamp);
    sessionStorage.setItem('qa_lab_step', 'step_' + stamp);
    document.cookie = 'qa_lab_cookie=' + stamp + ';path=/';

    try {
      const req = indexedDB.open('prism_lab_db', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('runs')) {
          req.result.createObjectStore('runs', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('runs', 'readwrite');
        tx.objectStore('runs').put({ id: 'run-' + stamp, status: 'ok' });
      };
    } catch (_) {}

    try {
      if (window.caches) {
        const cache = await caches.open('prism-lab-cache-v1');
        await cache.put('/api/sandbox/catalog?t=' + stamp, new Response(JSON.stringify({ cached: stamp })));
      }
    } catch (_) {}

    document.getElementById('lab-storage-status').textContent = 'Updated localStorage, sessionStorage, Cookie, IDB & Cache (' + stamp + ')';
  }

  async function registerLabWorker() {
    try {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.register('/sandbox/sw.js');
        document.getElementById('lab-storage-status').textContent = 'ServiceWorker registered: /sandbox/sw.js';
      } else {
        document.getElementById('lab-storage-status').textContent = 'ServiceWorker unsupported.';
      }
    } catch (e) {
      document.getElementById('lab-storage-status').textContent = 'SW notice: ' + e.message;
    }
  }

  function triggerDynamicEval() {
    try {
      const val = eval('21 * 2');
      const fn = new Function('a', 'return a + 8');
      document.getElementById('lab-script-status').textContent = 'eval + new Function returned ' + (val + fn(0));
    } catch (e) {
      document.getElementById('lab-script-status').textContent = 'Blocked: ' + e.message;
    }
  }

  function triggerInlineAndWorker() {
    const s = document.createElement('script');
    s.textContent = 'window.__LAB_INLINE_EXECUTED__ = true;';
    document.body.appendChild(s);
    try {
      const blob = new Blob(['self.onmessage = () => self.postMessage("ok");'], { type: 'application/javascript' });
      const w = new Worker(URL.createObjectURL(blob));
      w.terminate();
      document.getElementById('lab-script-status').textContent = 'Inline script & Blob Worker compiled.';
    } catch (e) {
      document.getElementById('lab-script-status').textContent = 'Blocked: ' + e.message;
    }
  }

  async function triggerWasmCompile() {
    try {
      const wasmBytes = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
      await WebAssembly.compile(wasmBytes);
      document.getElementById('lab-script-status').textContent = 'WebAssembly module compiled cleanly.';
    } catch (e) {
      document.getElementById('lab-script-status').textContent = 'Blocked: ' + e.message;
    }
  }

  async function runGraphQLQuery() {
    const query = 'query InspectCatalog($category: String) { catalog(category: $category) { id name sku price inStock } ping { ok timestamp } }';
    const res = await fetch('/api/sandbox/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operationName: 'InspectCatalog',
        query,
        variables: { category: 'Hardware' },
      }),
    });
    const payload = await res.json();
    document.getElementById('lab-gql-status').textContent =
      'Query InspectCatalog -> ' + (payload.data?.catalog?.length || 0) + ' catalog item(s)';
  }

  async function runGraphQLMutation() {
    const mutation = 'mutation CreateQAOrder($sku: String!, $qty: Int, $note: String) { createOrder(sku: $sku, qty: $qty, note: $note) { id sku qty note createdAt } }';
    const res = await fetch('/api/sandbox/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operationName: 'CreateQAOrder',
        query: mutation,
        variables: { sku: 'PRX-04', qty: 2, note: 'PrismQA GraphQL Inspector test' },
      }),
    });
    const payload = await res.json();
    document.getElementById('lab-gql-status').textContent =
      'Mutation CreateQAOrder -> order ' + (payload.data?.createOrder?.id || 'error');
  }

  async function runOAuthWhoAmI() {
    const res = await fetch('/api/sandbox/oauth-whoami');
    const data = await res.json();
    document.getElementById('lab-gql-status').textContent = data.authenticated
      ? 'OAuth Authorized (' + data.scheme + ' ' + data.tokenPreview + ')'
      : 'OAuth 401: ' + data.message;
  }
</script>
</body></html>`);
  });
}
