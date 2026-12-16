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

export function renderSandboxShopPage(): string {
  return `<!doctype html>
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
</body></html>`;
}

export function renderSandboxLoginPage(): string {
  return `<!doctype html>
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
</body></html>`;
}

export function renderSandboxPrivacyProbePage(): string {
  return `<!doctype html>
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
</body></html>`;
}

export function renderSandboxChallengePage(bypassHeader?: string): string {
  const hasBypass = Boolean(bypassHeader);
  const safeBypass = String(bypassHeader || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>QA Challenge Gate</title><style>${BASE_SANDBOX_CSS}</style></head>
<body><div class="shell">
  ${renderNav('challenge')}
  <h1>Staging QA Challenge & Session Gate</h1>
  <p class="sub">Verifies staging bypass header injection or manual pause-and-resume human verification inside Chromium.</p>
  <div class="card" data-qa-challenge="staging" id="challenge-box">
    <div style="font-weight:700;margin-bottom:8px;">Human Verification Check</div>
    <p class="mono" style="color:${hasBypass ? '#34d399' : '#fbbf24'};margin-top:0;">
      ${hasBypass ? 'Staging bypass header detected: ' + safeBypass : 'No staging bypass header detected — manual verification required.'}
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
</body></html>`;
}

export function renderSandboxLabPage(): string {
  return `<!doctype html>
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
</body></html>`;
}
