import { sanitizeUserAgent } from './devices';
import { oauthHeaderError } from './oauth';
import { injectedHeaderError } from './proxyHeaders';
import type {
  BrowserProfile,
  ChromiumExtension,
  ExportBundle,
  MacroStep,
  PluginDefinition,
  ScrapeConfig,
  ScriptMonitorConfig,
  UpstreamProxyConfig,
  WorkspaceSnapshot,
} from './types';

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}

export function normalizeNavigationUrl(
  rawInput: string,
  localOrigin = 'http://127.0.0.1:3000',
): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL cannot be empty.' };
  }

  // Block dangerous schemes upfront
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('file:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('chrome://') ||
    lower.startsWith('about:')
  ) {
    return { valid: false, error: 'Only http:// and https:// URLs are permitted.' };
  }

  let candidate = trimmed;
  if (trimmed.startsWith('/')) {
    candidate = `${localOrigin.replace(/\/$/, '')}${trimmed}`;
  } else if (!/^https?:\/\//i.test(trimmed)) {
    candidate = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Unsupported protocol; use http or https.' };
    }
    const hostname = parsed.hostname.toLowerCase();
    // Always block cloud metadata link-local addresses
    if (hostname === '169.254.169.254' || hostname === 'metadata.google.internal') {
      return { valid: false, error: 'Link-local metadata endpoints are blocked.' };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, error: 'Malformed URL.' };
  }
}

export const SUPPORTED_UPSTREAM_PROXY_PROTOCOLS = ['http', 'https', 'socks4', 'socks5'] as const;

export function normalizeUpstreamProxyProtocol(
  raw?: string | null,
): UpstreamProxyConfig['protocol'] {
  const lower = String(raw || '').trim().toLowerCase();
  if (lower === 'https' || lower === 'socks4' || lower === 'socks5' || lower === 'http') {
    return lower;
  }
  if (lower === 'socks4a') return 'socks4';
  if (lower === 'socks5h' || lower === 'socks') return 'socks5';
  return 'http';
}

export function parseUpstreamProxyUrl(raw: string): {
  valid: boolean;
  config?: Omit<UpstreamProxyConfig, 'enabled'>;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a proxy URL (e.g. socks5://user:pass@host:1080).' };
  }
  const withScheme = /^[a-z0-9+.-]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const schemeMatch = withScheme.match(/^([a-z0-9+.-]+):\/\//i);
  const rawScheme = (schemeMatch?.[1] || '').toLowerCase();
  const allowedSchemes = new Set(['http', 'https', 'socks4', 'socks4a', 'socks5', 'socks5h', 'socks']);
  if (!allowedSchemes.has(rawScheme)) {
    return { valid: false, error: 'Supported proxy schemes: http://, https://, socks4://, socks5://' };
  }
  const protocol = normalizeUpstreamProxyProtocol(rawScheme);

  try {
    // Parse authority using http:// substitute since Node/browser URL may treat socks* as opaque
    const normalizedForUrl = withScheme.replace(/^[a-z0-9+.-]+:\/\//i, 'http://');
    const parsed = new URL(normalizedForUrl);
    const host = parsed.hostname;
    const defaultPort = protocol === 'https' ? 8443 : protocol === 'http' ? 8080 : 1080;
    // URL drops :80 because the temporary parsing scheme is HTTP.
    const authority = normalizedForUrl.slice('http://'.length).split(/[/?#]/, 1)[0];
    const port = parsed.port ? Number(parsed.port) : /:0*80$/.test(authority) ? 80 : defaultPort;
    const username = parsed.username ? decodeURIComponent(parsed.username) : '';
    const password = parsed.password ? decodeURIComponent(parsed.password) : '';

    const candidate: UpstreamProxyConfig = {
      enabled: true,
      protocol,
      host,
      port,
      username,
      password,
    };
    const check = validateUpstreamProxy(candidate);
    if (!check.valid) {
      return { valid: false, error: check.error };
    }
    return {
      valid: true,
      config: {
        protocol,
        host,
        port,
        username,
        password,
      },
    };
  } catch {
    return { valid: false, error: 'Malformed proxy URL. Use scheme://[user:pass@]host:port' };
  }
}

// A one-run acknowledgement, separate from saved proxy settings. Change it if the data sharing changes.
export const PROXY_CHECK_CONSENT = 'httpbin.org:direct-https+proxy-http-https;proxycheck.io:direct-exit-ip-v1';

export function validateUpstreamProxy(config: UpstreamProxyConfig): { valid: boolean; error?: string } {
  if (!config || typeof config.enabled !== 'boolean' ||
      (config.protocol != null && typeof config.protocol !== 'string') ||
      (config.username != null && typeof config.username !== 'string') ||
      (config.password != null && typeof config.password !== 'string')) {
    return { valid: false, error: 'Invalid upstream proxy configuration.' };
  }
  const rawProto = String(config.protocol || 'http').trim().toLowerCase();
  if (
    rawProto !== 'http' &&
    rawProto !== 'https' &&
    rawProto !== 'socks4' &&
    rawProto !== 'socks5'
  ) {
    return {
      valid: false,
      error: 'Upstream proxy protocol must be http, https, socks4, or socks5.',
    };
  }
  if (!config.enabled) {
    return { valid: true };
  }
  const host = typeof config.host === 'string' ? config.host.trim().toLowerCase() : '';
  if (!host) {
    return { valid: false, error: 'Upstream proxy host is required when enabled.' };
  }
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === '[fd00:ec2::254]' ||
    host === 'fd00:ec2::254'
  ) {
    return { valid: false, error: 'Blocked metadata address for upstream proxy.' };
  }
  if (!/^[a-z0-9.-]+$/.test(host) && !/^\[[0-9a-f:]+\]$/.test(host)) {
    return { valid: false, error: 'Invalid proxy hostname.' };
  }
  const port = typeof config.port === 'string' || typeof config.port === 'number' ? Number(config.port) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, error: 'Upstream proxy port must be between 1 and 65535.' };
  }
  if (config.username && /[\r\n\0]/.test(config.username)) {
    return { valid: false, error: 'Proxy username cannot contain newline or null characters.' };
  }
  if (config.password && /[\r\n\0]/.test(config.password)) {
    return { valid: false, error: 'Proxy password cannot contain newline or null characters.' };
  }
  if (rawProto === 'socks5') {
    const enc = new TextEncoder();
    if (config.username && enc.encode(config.username).length > 255) {
      return { valid: false, error: 'SOCKS5 username cannot exceed 255 bytes.' };
    }
    if (config.password && enc.encode(config.password).length > 255) {
      return { valid: false, error: 'SOCKS5 password cannot exceed 255 bytes.' };
    }
  }
  return { valid: true };
}

export interface EvaluatedPluginNetworkResult {
  blocked: boolean;
  headers: Record<string, string>;
  tags: string[];
}

export function applyPluginNetworkRules(
  url: string,
  baseHeaders: Record<string, string>,
  plugins: PluginDefinition[],
): EvaluatedPluginNetworkResult {
  const headers: Record<string, string> = { ...baseHeaders };
  const tags: string[] = [];
  let blocked = false;

  for (const plugin of plugins) {
    if (!plugin.enabled) continue;
    for (const rule of plugin.networkRules) {
      if (!rule.urlPattern || !url.includes(rule.urlPattern)) continue;
      if (rule.tagLabel && !tags.includes(rule.tagLabel)) {
        tags.push(rule.tagLabel);
      }
      if (rule.action === 'block') {
        blocked = true;
      } else if (rule.action === 'add-header' && rule.headerName &&
          !injectedHeaderError(rule.headerName, rule.headerValue ?? '')) {
        headers[rule.headerName.trim()] = rule.headerValue ?? '';
      } else if (rule.action === 'remove-header' && rule.headerName) {
        const targetLower = rule.headerName.toLowerCase();
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === targetLower) {
            delete headers[key];
          }
        }
      }
    }
  }

  return { blocked, headers, tags };
}

export function buildProfileExtraHeaders(profile: BrowserProfile): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const h of profile.customHeaders) {
    if (h.enabled && !injectedHeaderError(h.name, h.value)) {
      headers[h.name.trim()] = h.value;
    }
  }
  if (
    profile.challengeConfig.stagingBypassEnabled &&
    profile.challengeConfig.stagingBypassHeader.trim() &&
    profile.challengeConfig.stagingBypassToken.trim() &&
    !injectedHeaderError(profile.challengeConfig.stagingBypassHeader, profile.challengeConfig.stagingBypassToken)
  ) {
    headers[profile.challengeConfig.stagingBypassHeader.trim()] =
      profile.challengeConfig.stagingBypassToken.trim();
  }
  return headers;
}

export function buildPrivacyInitScript(
  profile: BrowserProfile,
  plugins: PluginDefinition[] = [],
): string {
  const fp = profile.fingerprint;
  const webrtcMode = profile.webrtcMode;

  const lines: string[] = [
    '(function(){',
    '  "use strict";',
  ];

  // 1. WebRTC Leakage Protection
  if (webrtcMode === 'strict-block') {
    lines.push(`
  try {
    const blockedRTC = function() {
      throw new DOMException('WebRTC blocked by PrismQA strict leak protection', 'NotAllowedError');
    };
    Object.defineProperty(window, 'RTCPeerConnection', { value: blockedRTC, configurable: true });
    Object.defineProperty(window, 'webkitRTCPeerConnection', { value: blockedRTC, configurable: true });
    Object.defineProperty(window, 'mozRTCPeerConnection', { value: blockedRTC, configurable: true });
    if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices = async () => [];
    }
    window.__PRISM_WEBRTC_MODE__ = 'strict-block';
  } catch (_) {}`);
  } else if (webrtcMode === 'proxy-only-ice') {
    lines.push(`
  try {
    const OrigRTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
    if (OrigRTC) {
      const WrappedRTC = function(config, constraints) {
        const safeConfig = Object.assign({}, config || {}, { iceTransportPolicy: 'relay' });
        const pc = new OrigRTC(safeConfig, constraints);
        const origAddEventListener = pc.addEventListener.bind(pc);
        pc.addEventListener = function(type, listener, opts) {
          if (type === 'icecandidate' && typeof listener === 'function') {
            const filtered = function(evt) {
              if (evt && evt.candidate && evt.candidate.candidate && /typ (host|srflx)/.test(evt.candidate.candidate)) {
                return;
              }
              return listener.call(this, evt);
            };
            return origAddEventListener(type, filtered, opts);
          }
          return origAddEventListener(type, listener, opts);
        };
        return pc;
      };
      WrappedRTC.prototype = OrigRTC.prototype;
      Object.defineProperty(window, 'RTCPeerConnection', { value: WrappedRTC, configurable: true });
      if (window.webkitRTCPeerConnection) {
        Object.defineProperty(window, 'webkitRTCPeerConnection', { value: WrappedRTC, configurable: true });
      }
    }
    window.__PRISM_WEBRTC_MODE__ = 'proxy-only-ice';
  } catch (_) {}`);
  } else {
    lines.push(`  window.__PRISM_WEBRTC_MODE__ = 'default';`);
  }

  // 2. Device Fingerprinting Spoofing
  if (fp.enabled) {
    const safePlatform = JSON.stringify(fp.platform);
    const safeLangs = JSON.stringify(fp.languages);
    const safeVendor = JSON.stringify(fp.webglVendor);
    const safeRenderer = JSON.stringify(fp.webglRenderer);
    const seed = Number(fp.seed) || 1337;

    const maxTouchPoints = profile.hasTouch ? 5 : 0;
    lines.push(`
  try {
    Object.defineProperty(navigator, 'platform', { get: () => ${safePlatform}, configurable: true });
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => ${Math.max(1, Math.floor(fp.hardwareConcurrency))}, configurable: true });
    Object.defineProperty(navigator, 'deviceMemory', { get: () => ${Math.max(1, Math.floor(fp.deviceMemory))}, configurable: true });
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => ${maxTouchPoints}, configurable: true });
    Object.defineProperty(navigator, 'languages', { get: () => ${safeLangs}, configurable: true });
    Object.defineProperty(navigator, 'language', { get: () => ${safeLangs}[0] || 'en-US', configurable: true });
    Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
    Object.defineProperty(screen, 'width', { get: () => ${Math.max(320, Math.floor(fp.screenWidth))}, configurable: true });
    Object.defineProperty(screen, 'height', { get: () => ${Math.max(320, Math.floor(fp.screenHeight))}, configurable: true });
    Object.defineProperty(screen, 'availWidth', { get: () => ${Math.max(320, Math.floor(fp.screenWidth))}, configurable: true });
    Object.defineProperty(screen, 'availHeight', { get: () => ${Math.max(320, Math.floor(fp.screenHeight))}, configurable: true });
    window.__PRISM_FP_SEED__ = ${seed};
  } catch (_) {}`);

    if (fp.webglSpoof) {
      lines.push(`
  try {
    const patchWebGL = (Proto) => {
      if (!Proto || !Proto.prototype || !Proto.prototype.getParameter) return;
      const orig = Proto.prototype.getParameter;
      Proto.prototype.getParameter = function(param) {
        if (param === 37445) return ${safeVendor};
        if (param === 37446) return ${safeRenderer};
        return orig.apply(this, arguments);
      };
    };
    patchWebGL(window.WebGLRenderingContext);
    patchWebGL(window.WebGL2RenderingContext);
  } catch (_) {}`);
    }

    if (fp.canvasNoise) {
      lines.push(`
  try {
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function() {
      const ctx = this.getContext('2d');
      if (ctx && this.width > 0 && this.height > 0) {
        try {
          const img = ctx.getImageData(0, 0, Math.min(8, this.width), Math.min(8, this.height));
          img.data[0] = (img.data[0] + (${seed} % 7) + 1) % 256;
          ctx.putImageData(img, 0, 0);
        } catch (_) {}
      }
      return origToDataURL.apply(this, arguments);
    };
  } catch (_) {}`);
    }

    if (fp.audioNoise) {
      lines.push(`
  try {
    if (window.AudioBuffer && AudioBuffer.prototype.getChannelData) {
      const origGetChannelData = AudioBuffer.prototype.getChannelData;
      AudioBuffer.prototype.getChannelData = function() {
        const data = origGetChannelData.apply(this, arguments);
        if (data && data.length > 0) {
          data[0] = data[0] + ((${seed} % 11) * 1e-7);
        }
        return data;
      };
    }
  } catch (_) {}`);
    }
  }

  // 3. Enabled Plugin Page Init Hooks (runs strictly inside isolated guest page)
  for (const plugin of plugins) {
    if (plugin.enabled && plugin.pageInitScript && plugin.pageInitScript.trim()) {
      lines.push(`
  try {
    ${plugin.pageInitScript}
  } catch (err) { console.warn('[PrismPlugin:${plugin.id}]', err); }`);
    }
  }

  lines.push('})();');
  return lines.join('\n');
}

export function parseAutomationScript(scriptCode: string): MacroStep[] {
  const lines = scriptCode.split(/\r?\n/);
  const steps: MacroStep[] = [];
  let idx = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;

    const gotoMatch = line.match(/^await\s+goto\((['"`])(.*?)\1\);?$/);
    if (gotoMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'goto',
        value: gotoMatch[2],
        description: `Navigate to ${gotoMatch[2]}`,
        enabled: true,
      });
      continue;
    }

    const clickMatch = line.match(/^await\s+click\((['"`])(.*?)\1\);?$/);
    if (clickMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'click',
        selector: clickMatch[2],
        description: `Click ${clickMatch[2]}`,
        enabled: true,
      });
      continue;
    }

    const fillMatch = line.match(/^await\s+fill\((['"`])(.*?)\1\s*,\s*(['"`])(.*?)\3\);?$/);
    if (fillMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'fill',
        selector: fillMatch[2],
        value: fillMatch[4],
        description: `Fill ${fillMatch[2]} with "${fillMatch[4]}"`,
        enabled: true,
      });
      continue;
    }

    const pressMatch = line.match(/^await\s+press\((['"`])(.*?)\1\);?$/);
    if (pressMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'press',
        value: pressMatch[2],
        description: `Press key ${pressMatch[2]}`,
        enabled: true,
      });
      continue;
    }

    const waitMatch = line.match(/^await\s+wait\((\d+)\);?$/);
    if (waitMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'wait',
        value: waitMatch[1],
        description: `Wait ${waitMatch[1]}ms`,
        enabled: true,
      });
      continue;
    }

    const assertMatch = line.match(/^await\s+assertText\((['"`])(.*?)\1\s*,\s*(['"`])(.*?)\3\);?$/);
    if (assertMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'assertText',
        selector: assertMatch[2],
        value: assertMatch[4],
        description: `Assert ${assertMatch[2]} contains "${assertMatch[4]}"`,
        enabled: true,
      });
      continue;
    }

    const challengeMatch = line.match(/^await\s+pauseForChallenge\((?:(['"`])(.*?)\1)?\);?$/);
    if (challengeMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'pauseForChallenge',
        selector: challengeMatch[2] || '[data-qa-challenge]',
        description: 'Pause for manual challenge verification if present',
        enabled: true,
      });
      continue;
    }

    const shotMatch = line.match(/^await\s+screenshot\((?:(['"`])(.*?)\1)?\);?$/);
    if (shotMatch) {
      steps.push({
        id: `parsed-${idx++}`,
        action: 'screenshot',
        value: shotMatch[2] || 'capture',
        description: `Capture screenshot ${shotMatch[2] || 'capture'}`,
        enabled: true,
      });
    }
  }

  return steps;
}

export function stepsToAutomationScript(steps: MacroStep[]): string {
  return steps
    .filter((s) => s.enabled)
    .map((s) => {
      switch (s.action) {
        case 'goto':
          return `await goto('${(s.value || '').replace(/'/g, "\\'")}');`;
        case 'click':
          return `await click('${(s.selector || '').replace(/'/g, "\\'")}');`;
        case 'fill':
          return `await fill('${(s.selector || '').replace(/'/g, "\\'")}', '${(s.value || '').replace(/'/g, "\\'")}');`;
        case 'press':
          return `await press('${(s.value || 'Enter').replace(/'/g, "\\'")}');`;
        case 'wait':
          return `await wait(${Number(s.value) || 300});`;
        case 'assertText':
          return `await assertText('${(s.selector || '').replace(/'/g, "\\'")}', '${(s.value || '').replace(/'/g, "\\'")}');`;
        case 'pauseForChallenge':
          return `await pauseForChallenge('${(s.selector || '[data-qa-challenge]').replace(/'/g, "\\'")}');`;
        case 'screenshot':
          return `await screenshot('${(s.value || 'step').replace(/'/g, "\\'")}');`;
        default:
          return `// Unknown step`;
      }
    })
    .join('\n');
}

export function macroStepsToPlaywrightCode(
  suiteName: string,
  targetUrl: string,
  steps: MacroStep[],
  profile: BrowserProfile,
): string {
  const safeName = suiteName.replace(/['`]/g, '');
  const extraHeaders = buildProfileExtraHeaders(profile);
  const headerLines = Object.keys(extraHeaders).length
    ? `    extraHTTPHeaders: ${JSON.stringify(extraHeaders, null, 6).replace(/\n/g, '\n    ')},\n`
    : '';

  const stepLines = steps
    .filter((s) => s.enabled)
    .map((s) => {
      const sel = (s.selector || '').replace(/'/g, "\\'");
      const val = (s.value || '').replace(/'/g, "\\'");
      switch (s.action) {
        case 'goto':
          return `  await page.goto('${val || targetUrl}');`;
        case 'click':
          return `  await page.locator('${sel}').click();`;
        case 'fill':
          return `  await page.locator('${sel}').fill('${val}');`;
        case 'press':
          return `  await page.keyboard.press('${val || 'Enter'}');`;
        case 'wait':
          return `  await page.waitForTimeout(${Number(s.value) || 300});`;
        case 'assertText':
          return `  await expect(page.locator('${sel}')).toContainText('${val}');`;
        case 'pauseForChallenge':
          return `  // Pause if staging challenge is active\n  if (await page.locator('${sel || '[data-qa-challenge]'}').isVisible()) {\n    await page.pause();\n  }`;
        case 'screenshot':
          return `  await page.screenshot({ path: 'artifacts/${val || 'capture'}.png' });`;
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n');

  const dprLine = profile.deviceScaleFactor && profile.deviceScaleFactor !== 1
    ? `  deviceScaleFactor: ${profile.deviceScaleFactor},\n`
    : '';
  const mobileLine = profile.isMobile ? `  isMobile: true,\n` : '';
  const touchLine = profile.hasTouch ? `  hasTouch: true,\n` : '';

  return `import { test, expect } from '@playwright/test';

test.use({
  userAgent: ${JSON.stringify(profile.userAgent)},
  viewport: { width: ${profile.viewportWidth}, height: ${profile.viewportHeight} },
${dprLine}${mobileLine}${touchLine}${headerLines}});

test('${safeName}', async ({ page }) => {
${stepLines || `  await page.goto('${targetUrl}');`}
});
`;
}

export function profileDirectoryName(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

// Keep directory comparisons portable across case-sensitive and Windows filesystems.
export function profileDirectoryKey(id: string): string {
  return profileDirectoryName(id).toLowerCase();
}

export function profileSettingsError(profile: BrowserProfile): string | undefined {
  if (typeof profile?.id !== 'string' || !profile.id.trim() ||
      typeof profile.name !== 'string' || !profile.name.trim()) return 'Profile id and name are required.';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(profile.id)) return 'Reserved profile directory name.';
  const userAgent = sanitizeUserAgent(profile.userAgent);
  if (!userAgent.valid) return userAgent.error;
  const proxy = validateUpstreamProxy(profile.upstreamProxy);
  if (!proxy.valid) return proxy.error;
  if (!Array.isArray(profile.fingerprint?.languages) ||
      !profile.fingerprint.languages.every((language) => typeof language === 'string') ||
      !Array.isArray(profile.customHeaders) || typeof profile.challengeConfig?.stagingBypassEnabled !== 'boolean') {
    return 'Invalid fingerprint, custom headers or challenge settings.';
  }
  const headers: Array<{ name: string; value: string; enabled: boolean }> = [...profile.customHeaders];
  const challenge = profile.challengeConfig;
  if (challenge.stagingBypassEnabled) {
    headers.push({ name: challenge.stagingBypassHeader, value: challenge.stagingBypassToken, enabled: true });
  }
  for (const header of headers) {
    if (typeof header?.name !== 'string' || typeof header.value !== 'string') return 'Invalid profile header.';
    if (!header.enabled) continue;
    const error = injectedHeaderError(header.name, header.value);
    if (error) return error;
  }
  return undefined;
}

export function validateWorkspaceImport(raw: unknown): {
  valid: boolean;
  snapshot?: WorkspaceSnapshot;
  encryptedBundle?: ExportBundle;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Import file must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  // Encrypted ExportBundle
  if (obj.encrypted === true) {
    if (!obj.ciphertext || typeof obj.ciphertext !== 'object') {
      return { valid: false, error: 'Encrypted bundle is missing its ciphertext.' };
    }
    const ct = obj.ciphertext as Record<string, unknown>;
    if (
      typeof ct.salt === 'string' &&
      typeof ct.iv === 'string' &&
      typeof ct.tag === 'string' &&
      typeof ct.data === 'string'
    ) {
      return {
        valid: true,
        encryptedBundle: obj as unknown as ExportBundle,
      };
    }
    return { valid: false, error: 'Encrypted bundle is missing required cipher fields.' };
  }

  // Plain ExportBundle wrapping payload or direct WorkspaceSnapshot
  const candidate = (obj.payload && typeof obj.payload === 'object'
    ? obj.payload
    : obj) as Record<string, unknown>;

  if (!Array.isArray(candidate.profiles) || candidate.profiles.length === 0) {
    return { valid: false, error: 'Configuration must include at least one browser profile.' };
  }
  const directories = new Set<string>();
  for (const profile of candidate.profiles as BrowserProfile[]) {
    const error = profileSettingsError(profile);
    if (error) return { valid: false, error };
    const key = profileDirectoryKey(profile.id);
    if (directories.has(key)) return { valid: false, error: 'Two profiles would share the same Chromium directory.' };
    directories.add(key);
  }

  const snapshot: WorkspaceSnapshot = {
    version: typeof candidate.version === 'number' ? candidate.version : 1,
    activeProfileId:
      typeof candidate.activeProfileId === 'string'
        ? candidate.activeProfileId
        : (candidate.profiles[0] as BrowserProfile).id,
    profiles: candidate.profiles as BrowserProfile[],
    suites: Array.isArray(candidate.suites) ? (candidate.suites as WorkspaceSnapshot['suites']) : [],
    plugins: Array.isArray(candidate.plugins) ? (candidate.plugins as WorkspaceSnapshot['plugins']) : [],
    recordings: Array.isArray(candidate.recordings) ? (candidate.recordings as WorkspaceSnapshot['recordings']) : [],
    ...(candidate.scrapeConfig ? { scrapeConfig: candidate.scrapeConfig as WorkspaceSnapshot['scrapeConfig'] } : {}),
    ...(candidate.scriptMonitorConfig ? { scriptMonitorConfig: candidate.scriptMonitorConfig as WorkspaceSnapshot['scriptMonitorConfig'] } : {}),
    ...(Array.isArray(candidate.extensions) ? { extensions: candidate.extensions as WorkspaceSnapshot['extensions'] } : {}),
    ...(Array.isArray(candidate.loadTestSuites) ? { loadTestSuites: candidate.loadTestSuites as WorkspaceSnapshot['loadTestSuites'] } : {}),
    ...(Array.isArray(candidate.loadTestHistory) ? { loadTestHistory: candidate.loadTestHistory as WorkspaceSnapshot['loadTestHistory'] } : {}),
    ...(candidate.interceptorConfig ? { interceptorConfig: candidate.interceptorConfig as WorkspaceSnapshot['interceptorConfig'] } : {}),
    ...(Array.isArray(candidate.oauthTokens) ? { oauthTokens: candidate.oauthTokens as WorkspaceSnapshot['oauthTokens'] } : {}),
    ...(Array.isArray(candidate.mockRules) ? { mockRules: candidate.mockRules as WorkspaceSnapshot['mockRules'] } : {}),
    ...(Array.isArray(candidate.proxyHeaderRules) ? { proxyHeaderRules: candidate.proxyHeaderRules as WorkspaceSnapshot['proxyHeaderRules'] } : {}),
    ...(Array.isArray(candidate.customDevicePresets) ? { customDevicePresets: candidate.customDevicePresets as WorkspaceSnapshot['customDevicePresets'] } : {}),
  };

  for (const token of snapshot.oauthTokens ?? []) {
    const error = oauthHeaderError(token);
    if (error) return { valid: false, error };
  }
  return { valid: true, snapshot };
}

export function shouldScrapeUrl(rawUrl: string, config: ScrapeConfig): boolean {
  if (!config.enabled) return false;
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === 'about:blank') return false;

  let hostname = '';
  try {
    hostname = new URL(trimmed).hostname.toLowerCase();
  } catch {
    hostname = '';
  }
  const lowerUrl = trimmed.toLowerCase();

  for (const rule of config.excludedUrlRules) {
    if (!rule.enabled || !rule.pattern.trim()) continue;
    const pat = rule.pattern.trim().toLowerCase();
    // Wildcard domain or URL match (e.g. *.example.com or example.com)
    if (pat.startsWith('*.')) {
      const bare = pat.slice(2);
      if (hostname === bare || hostname.endsWith(`.${bare}`)) return false;
    } else if (hostname && (hostname === pat || hostname.endsWith(`.${pat}`))) {
      return false;
    } else if (lowerUrl.includes(pat)) {
      return false;
    }
  }
  return true;
}

export function shouldBlockScriptUrl(rawUrl: string, config: ScriptMonitorConfig): boolean {
  if (!config.enabled || !rawUrl) return false;
  const lower = rawUrl.toLowerCase();
  for (const pat of config.blockedUrlPatterns) {
    const clean = pat.trim().toLowerCase();
    if (clean && lower.includes(clean)) {
      return true;
    }
  }
  return false;
}

export function sanitizeLogFileName(name: string): string {
  const base = (name || 'session-scrape-log.txt')
    .replace(/\.\.+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[._-]+/, '');
  const nonEmpty = base || 'session-scrape-log.txt';
  return nonEmpty.endsWith('.txt') ? nonEmpty : `${nonEmpty}.txt`;
}

export function formatExternalScrapeLogLine(entry: {
  timestamp: string;
  category: string;
  url: string;
  summary: string;
  detail?: string;
}): string {
  const cleanSummary = entry.summary.replace(/\r?\n/g, ' ').slice(0, 600);
  const cleanDetail = entry.detail ? ` | Detail: ${entry.detail.replace(/\r?\n/g, ' ').slice(0, 1200)}` : '';
  return `[${entry.timestamp}] [${entry.category}] [${entry.url}] ${cleanSummary}${cleanDetail}`;
}

export function buildExtensionInitScripts(extensions: ChromiumExtension[]): string {
  const enabled = extensions.filter((e) => e.enabled && e.contentScriptJs.trim());
  if (enabled.length === 0) return '';
  return enabled
    .map((ext) => {
      const patternsJson = JSON.stringify(ext.hostPatterns.length ? ext.hostPatterns : ['<all_urls>']);
      return `(function(){
  try {
    const patterns = ${patternsJson};
    const href = String(location.href || '');
    const matched = patterns.some(p => p === '<all_urls>' || href.includes(p.replace(/\\*/g, '')));
    if (!matched) return;
    ${ext.contentScriptJs}
  } catch (err) {
    console.warn('[PrismExt:${ext.id}]', err);
  }
})();`;
    })
    .join('\n');
}

export function buildRuntimeTelemetryScript(
  scrapeConfig: ScrapeConfig,
  scriptConfig: ScriptMonitorConfig,
): string {
  const cfg = JSON.stringify({
    scrapeEnabled: scrapeConfig.enabled,
    captureStorage: scrapeConfig.captureStorageChanges,
    captureMessaging: scrapeConfig.captureMessaging,
    monitorScripts: scriptConfig.enabled,
    blockDynamicEval: scriptConfig.blockDynamicEval,
    blockWasm: scriptConfig.blockWasm,
    blockInlineScripts: scriptConfig.blockInlineScripts,
    blockBlobWorkers: scriptConfig.blockBlobWorkers,
    blockedUrlPatterns: scriptConfig.blockedUrlPatterns,
  });

  return `(function(){
  if (window.__PRISM_TELEMETRY_INSTALLED__) return;
  window.__PRISM_TELEMETRY_INSTALLED__ = true;
  const CFG = ${cfg};

  function sendStorage(payload) {
    if (!CFG.scrapeEnabled || !CFG.captureStorage) return;
    if (typeof window.__prismStorageTelemetry === 'function') {
      try { window.__prismStorageTelemetry(JSON.stringify(Object.assign({ url: location.href }, payload))); } catch (_) {}
    }
  }

  function sendMessageLog(payload) {
    if (!CFG.scrapeEnabled || !CFG.captureMessaging) return;
    if (typeof window.__prismMessageTelemetry === 'function') {
      try { window.__prismMessageTelemetry(JSON.stringify(Object.assign({ url: location.href }, payload))); } catch (_) {}
    }
  }

  function sendScriptEvent(payload) {
    if (!CFG.monitorScripts) return;
    if (typeof window.__prismScriptEvent === 'function') {
      try { window.__prismScriptEvent(JSON.stringify(Object.assign({ url: location.href }, payload))); } catch (_) {}
    }
  }

  // 1. Storage mutations (localStorage, sessionStorage, IndexedDB, Cache, ServiceWorker)
  try {
    const origSetItem = Storage.prototype.setItem;
    const origRemoveItem = Storage.prototype.removeItem;
    const origClear = Storage.prototype.clear;
    Storage.prototype.setItem = function(key, val) {
      const storageType = this === window.sessionStorage ? 'sessionStorage' : 'localStorage';
      let oldVal = '';
      try { oldVal = this.getItem(String(key)) || ''; } catch (_) {}
      origSetItem.apply(this, arguments);
      sendStorage({ storageType, operation: 'set', key: String(key), oldValue: oldVal.slice(0, 200), newValue: String(val).slice(0, 400) });
    };
    Storage.prototype.removeItem = function(key) {
      const storageType = this === window.sessionStorage ? 'sessionStorage' : 'localStorage';
      origRemoveItem.apply(this, arguments);
      sendStorage({ storageType, operation: 'remove', key: String(key) });
    };
    Storage.prototype.clear = function() {
      const storageType = this === window.sessionStorage ? 'sessionStorage' : 'localStorage';
      origClear.apply(this, arguments);
      sendStorage({ storageType, operation: 'clear', key: '*' });
    };
  } catch (_) {}

  try {
    if (window.IDBObjectStore) {
      ['put', 'add', 'delete', 'clear'].forEach(op => {
        const orig = IDBObjectStore.prototype[op];
        if (typeof orig !== 'function') return;
        IDBObjectStore.prototype[op] = function() {
          const storeName = this.name || 'objectStore';
          const dbName = (this.transaction && this.transaction.db && this.transaction.db.name) || 'indexedDB';
          sendStorage({
            storageType: 'indexedDB',
            operation: op === 'clear' ? 'clear' : op === 'delete' ? 'remove' : 'set',
            key: dbName + '.' + storeName,
            newValue: arguments[0] !== undefined ? String(JSON.stringify(arguments[0])).slice(0, 300) : '',
            detail: 'IDB.' + op
          });
          return orig.apply(this, arguments);
        };
      });
    }
  } catch (_) {}

  try {
    if (window.Cache && Cache.prototype) {
      const origPut = Cache.prototype.put;
      const origAdd = Cache.prototype.add;
      const origDel = Cache.prototype.delete;
      if (origPut) {
        Cache.prototype.put = function(req) {
          const k = typeof req === 'string' ? req : (req && req.url) || 'request';
          sendStorage({ storageType: 'cacheStorage', operation: 'set', key: k, detail: 'Cache.put' });
          return origPut.apply(this, arguments);
        };
      }
      if (origAdd) {
        Cache.prototype.add = function(req) {
          const k = typeof req === 'string' ? req : (req && req.url) || 'request';
          sendStorage({ storageType: 'cacheStorage', operation: 'set', key: k, detail: 'Cache.add' });
          return origAdd.apply(this, arguments);
        };
      }
      if (origDel) {
        Cache.prototype.delete = function(req) {
          const k = typeof req === 'string' ? req : (req && req.url) || 'request';
          sendStorage({ storageType: 'cacheStorage', operation: 'remove', key: k, detail: 'Cache.delete' });
          return origDel.apply(this, arguments);
        };
      }
    }
  } catch (_) {}

  try {
    if (navigator.serviceWorker && navigator.serviceWorker.register) {
      const origReg = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      navigator.serviceWorker.register = function(scriptUrl, opts) {
        sendStorage({ storageType: 'serviceWorker', operation: 'register', key: String(scriptUrl), detail: opts ? JSON.stringify(opts) : '' });
        return origReg(scriptUrl, opts);
      };
    }
  } catch (_) {}

  // 2. Messaging hooks (postMessage, BroadcastChannel, EventSource)
  try {
    const origPost = window.postMessage.bind(window);
    window.postMessage = function(msg, targetOrigin) {
      sendMessageLog({ transport: 'postMessage', direction: 'sent', payload: String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 400) });
      return origPost.apply(window, arguments);
    };
    window.addEventListener('message', function(evt) {
      if (evt && evt.data !== undefined) {
        sendMessageLog({ transport: 'postMessage', direction: 'received', payload: String(typeof evt.data === 'string' ? evt.data : JSON.stringify(evt.data)).slice(0, 400) });
      }
    });
    if (window.BroadcastChannel) {
      const OrigBC = window.BroadcastChannel;
      const origBCPost = OrigBC.prototype.postMessage;
      OrigBC.prototype.postMessage = function(msg) {
        sendMessageLog({ transport: 'broadcastChannel', direction: 'sent', payload: '[' + this.name + '] ' + String(JSON.stringify(msg)).slice(0, 360) });
        return origBCPost.apply(this, arguments);
      };
    }
  } catch (_) {}

  // 3. Script Generation / Compilation / Build Detection & Blocking
  try {
    const origEval = window.eval;
    window.eval = function(code) {
      const str = String(code || '');
      const blocked = Boolean(CFG.blockDynamicEval);
      sendScriptEvent({ kind: 'eval', language: 'JavaScript', lengthBytes: str.length, blocked, snippet: str.slice(0, 200) });
      if (blocked) throw new EvalError('Blocked dynamic eval() by PrismQA Script Guard');
      return origEval.call(window, code);
    };
    const OrigFunction = window.Function;
    const GuardedFunction = function() {
      const body = Array.from(arguments).join(', ');
      const blocked = Boolean(CFG.blockDynamicEval);
      sendScriptEvent({ kind: 'new-function', language: 'JavaScript', lengthBytes: body.length, blocked, snippet: body.slice(0, 200) });
      if (blocked) throw new EvalError('Blocked dynamic new Function() by PrismQA Script Guard');
      return OrigFunction.apply(this, arguments);
    };
    GuardedFunction.prototype = OrigFunction.prototype;
    window.Function = GuardedFunction;
  } catch (_) {}

  try {
    if (window.WebAssembly) {
      ['compile', 'instantiate', 'compileStreaming', 'instantiateStreaming'].forEach(fn => {
        const orig = WebAssembly[fn];
        if (typeof orig !== 'function') return;
        WebAssembly[fn] = function(arg) {
          const len = arg && arg.byteLength ? arg.byteLength : 0;
          const blocked = Boolean(CFG.blockWasm);
          sendScriptEvent({ kind: 'wasm', language: 'WebAssembly', lengthBytes: len, blocked, snippet: 'WebAssembly.' + fn });
          if (blocked) return Promise.reject(new Error('Blocked WebAssembly compilation by PrismQA Script Guard'));
          return orig.apply(WebAssembly, arguments);
        };
      });
    }
  } catch (_) {}

  try {
    if (window.Worker) {
      const OrigWorker = window.Worker;
      window.Worker = function(scriptURL, opts) {
        const u = String(scriptURL || '');
        const isBlob = u.startsWith('blob:');
        const blocked = (isBlob && CFG.blockBlobWorkers) || (CFG.blockedUrlPatterns || []).some(p => p && u.toLowerCase().includes(p.toLowerCase()));
        sendScriptEvent({ kind: 'worker-blob', language: 'JavaScript', lengthBytes: u.length, blocked, snippet: u.slice(0, 200) });
        if (blocked) throw new DOMException('Blocked Worker compilation by PrismQA Script Guard', 'SecurityError');
        return new OrigWorker(scriptURL, opts);
      };
    }
  } catch (_) {}

  try {
    const origAppend = Node.prototype.appendChild;
    Node.prototype.appendChild = function(node) {
      if (node && node.tagName === 'SCRIPT') {
        const src = node.src || '';
        const text = node.textContent || '';
        const isInline = !src;
        const patternMatch = (CFG.blockedUrlPatterns || []).some(p => p && src.toLowerCase().includes(p.toLowerCase()));
        const blocked = (isInline && CFG.blockInlineScripts) || patternMatch;
        sendScriptEvent({
          kind: isInline ? 'inline-script' : 'external-script',
          language: 'JavaScript',
          lengthBytes: src ? src.length : text.length,
          blocked,
          snippet: (src || text).slice(0, 200),
        });
        if (blocked) {
          return node;
        }
      }
      return origAppend.apply(this, arguments);
    };
  } catch (_) {}
})();`;
}

