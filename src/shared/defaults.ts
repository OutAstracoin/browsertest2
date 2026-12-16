import { createDefaultBCheckScripts, sanitizeBCheckScripts } from './bchecks';
import {
  DEVICE_PRESETS,
  USER_AGENT_PRESETS,
  resolveProfileDeviceMetrics,
  sanitizeCustomDevicePresets,
} from './devices';
import { sanitizeMatchReplaceRules } from './matchReplace';
import { sanitizeProxyHeaderRules } from './proxyHeaders';
import { ALL_ASSET_CATEGORIES, DEFAULT_MAX_ASSET_SIZE_KB, normalizeScrapeConfig } from './scrapeAssets';
import { profileNetworkSettings, resolveProfileThrottling } from './throttling';
import { sanitizeCertificatePins } from './tls';
import type {
  AutomationSuite,
  BCheckScript,
  BrowserProfile,
  ChromiumExtension,
  DevicePreset,
  LoadTestSuite,
  MatchReplaceRule,
  MockRule,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  ProxyMitmConfig,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScriptMonitorConfig,
  ThrottlingConfig,
  TlsFingerprintConfig,
  WorkspaceSnapshot,
} from './types';

export { DEVICE_PRESETS, USER_AGENT_PRESETS };

export const VIEWPORT_PRESETS = [
  { id: 'desktop', label: 'Desktop 1280×800', width: 1280, height: 800 },
  { id: 'laptop', label: 'Wide 1440×900', width: 1440, height: 900 },
  { id: 'tablet', label: 'Tablet 768×1024', width: 768, height: 1024 },
  { id: 'mobile', label: 'Mobile 390×844', width: 390, height: 844 },
];

export const SANDBOX_TARGETS = [
  { id: 'shop', label: 'QA Storefront', path: '/sandbox/shop' },
  { id: 'login', label: 'Auth & Cookies', path: '/sandbox/login' },
  { id: 'privacy', label: 'Privacy & WebRTC Probe', path: '/sandbox/privacy-probe' },
  { id: 'challenge', label: 'QA Challenge Gate', path: '/sandbox/challenge' },
  { id: 'lab', label: 'WS, Storage & Script Lab', path: '/sandbox/lab' },
];

export function createDefaultThrottling(): ThrottlingConfig {
  return {
    cpuRate: 1,
    networkPreset: 'none',
  };
}

export function createDefaultTlsFingerprint(preset: TlsFingerprintConfig['preset'] = 'chrome-134'): TlsFingerprintConfig {
  if (preset === 'firefox-136') {
    return {
      enabled: false,
      preset: 'firefox-136',
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      ciphers: 'TLS_AES_128_GCM_SHA256:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_256_GCM_SHA384:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305',
      ecdhCurve: 'X25519:P-256:P-384:P-521',
      sigalgs: 'ecdsa_secp256r1_sha256:ecdsa_secp384r1_sha384:rsa_pss_rsae_sha256:rsa_pkcs1_sha256',
      alpnProtocols: ['h2', 'http/1.1'],
    };
  }
  if (preset === 'safari-18') {
    return {
      enabled: false,
      preset: 'safari-18',
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      ciphers: 'TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES256-GCM-SHA384',
      ecdhCurve: 'X25519:P-256:P-384',
      sigalgs: 'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256:ecdsa_secp384r1_sha384',
      alpnProtocols: ['h2', 'http/1.1'],
    };
  }
  return {
    enabled: false,
    preset,
    minVersion: 'TLSv1.2',
    maxVersion: 'TLSv1.3',
    ciphers: 'TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305',
    ecdhCurve: 'X25519:P-256:P-384',
    sigalgs: 'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256:ecdsa_secp384r1_sha384:rsa_pss_rsae_sha384',
    alpnProtocols: ['h2', 'http/1.1'],
  };
}

export function createDefaultOAuthTokens(): OAuthTokenEntry[] {
  return [];
}

export function createDefaultProfiles(): BrowserProfile[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'profile-default-qa',
      name: 'Default QA Sandbox',
      environment: 'local',
      devicePresetId: 'macbook-air-13',
      userAgent: USER_AGENT_PRESETS[0].userAgent,
      viewportWidth: 1280,
      viewportHeight: 800,
      deviceScaleFactor: 2,
      isMobile: false,
      hasTouch: false,
      webrtcMode: 'proxy-only-ice',
      fingerprint: {
        enabled: true,
        canvasNoise: true,
        audioNoise: true,
        webglSpoof: true,
        webglVendor: 'Google Inc. (Apple)',
        webglRenderer: 'ANGLE (Apple, Apple M3 Pro, OpenGL 4.1)',
        platform: 'MacIntel',
        hardwareConcurrency: 8,
        deviceMemory: 8,
        languages: ['en-US', 'en'],
        screenWidth: 1280,
        screenHeight: 800,
        timezone: 'America/Los_Angeles',
        seed: 4219,
      },
      customHeaders: [
        { id: 'hdr-qa-suite', name: 'X-QA-Suite', value: 'prism-e2e', enabled: true },
        { id: 'hdr-dnt', name: 'DNT', value: '1', enabled: false },
      ],
      upstreamProxy: {
        enabled: false,
        protocol: 'http',
        host: '127.0.0.1',
        port: 8888,
        username: '',
        password: '',
      },
      challengeConfig: {
        autoPauseOnDetection: true,
        stagingBypassEnabled: true,
        stagingBypassHeader: 'X-QA-Challenge-Bypass',
        stagingBypassToken: 'staging-qa-verified-2026',
        autoSaveSessionAfterSolve: true,
      },
      autoSaveSession: true,
      offlineMode: false,
      throttling: createDefaultThrottling(),
      tlsFingerprint: createDefaultTlsFingerprint('chrome-134'),
      updatedAt: now,
    },
    {
      id: 'profile-mobile-strict',
      name: 'Mobile Strict Privacy',
      environment: 'privacy',
      devicePresetId: 'iphone-14-15',
      userAgent: USER_AGENT_PRESETS[3].userAgent,
      viewportWidth: 390,
      viewportHeight: 844,
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      webrtcMode: 'strict-block',
      fingerprint: {
        enabled: true,
        canvasNoise: true,
        audioNoise: true,
        webglSpoof: true,
        webglVendor: 'Apple Inc.',
        webglRenderer: 'Apple GPU (Metal)',
        platform: 'iPhone',
        hardwareConcurrency: 6,
        deviceMemory: 4,
        languages: ['en-GB', 'en'],
        screenWidth: 390,
        screenHeight: 844,
        timezone: 'Europe/London',
        seed: 8871,
      },
      customHeaders: [
        { id: 'hdr-mobile-qa', name: 'X-Device-Profile', value: 'mobile-strict', enabled: true },
      ],
      upstreamProxy: {
        enabled: false,
        protocol: 'http',
        host: '127.0.0.1',
        port: 8888,
      },
      challengeConfig: {
        autoPauseOnDetection: true,
        stagingBypassEnabled: false,
        stagingBypassHeader: 'X-QA-Challenge-Bypass',
        stagingBypassToken: '',
        autoSaveSessionAfterSolve: true,
      },
      autoSaveSession: true,
      offlineMode: false,
      throttling: createDefaultThrottling(),
      tlsFingerprint: createDefaultTlsFingerprint('safari-18'),
      updatedAt: now,
    },
    {
      id: 'profile-staging-auth',
      name: 'Staging Auth Session',
      environment: 'staging',
      devicePresetId: 'windows-11-edge-laptop',
      userAgent: USER_AGENT_PRESETS[1].userAgent,
      viewportWidth: 1440,
      viewportHeight: 900,
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: false,
      webrtcMode: 'proxy-only-ice',
      fingerprint: {
        enabled: false,
        canvasNoise: false,
        audioNoise: false,
        webglSpoof: false,
        webglVendor: 'Google Inc. (NVIDIA)',
        webglRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11)',
        platform: 'Win32',
        hardwareConcurrency: 12,
        deviceMemory: 16,
        languages: ['en-US', 'en'],
        screenWidth: 1440,
        screenHeight: 900,
        timezone: 'America/New_York',
        seed: 1094,
      },
      customHeaders: [
        { id: 'hdr-env', name: 'X-Environment', value: 'staging', enabled: true },
      ],
      upstreamProxy: {
        enabled: false,
        protocol: 'http',
        host: '127.0.0.1',
        port: 8888,
      },
      challengeConfig: {
        autoPauseOnDetection: true,
        stagingBypassEnabled: true,
        stagingBypassHeader: 'X-QA-Challenge-Bypass',
        stagingBypassToken: 'staging-qa-verified-2026',
        autoSaveSessionAfterSolve: true,
      },
      autoSaveSession: true,
      offlineMode: false,
      throttling: createDefaultThrottling(),
      tlsFingerprint: createDefaultTlsFingerprint('chrome-134'),
      updatedAt: now,
    },
  ];
}

export function createDefaultPlugins(): PluginDefinition[] {
  return [
    {
      id: 'plugin-cors-auditor',
      name: 'API & CORS Header Auditor',
      version: '1.2.0',
      description: 'Tags /api/ and /sandbox/ responses passing through the middleman proxy and flags missing cache/trace headers.',
      author: 'PrismQA Core',
      enabled: true,
      builtIn: true,
      networkRules: [
        {
          id: 'rule-tag-api',
          urlPattern: '/api/',
          action: 'tag',
          tagLabel: 'API-Traffic',
        },
        {
          id: 'rule-add-trace',
          urlPattern: '/sandbox/',
          action: 'add-header',
          headerName: 'X-Prism-Inspected',
          headerValue: 'true',
        },
      ],
    },
    {
      id: 'plugin-cookie-banner-dismiss',
      name: 'QA Cookie Banner Auto-Dismiss',
      version: '1.0.4',
      description: 'Automatically dismisses consent overlays matching [data-qa-cookie-accept] during manual & automated runs.',
      author: 'PrismQA Core',
      enabled: true,
      builtIn: true,
      networkRules: [],
      pageInitScript: `
window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    const btn = document.querySelector('[data-qa-cookie-accept]');
    if (btn instanceof HTMLElement) { btn.click(); }
  }, 250);
});`,
    },
    {
      id: 'plugin-tracker-blocker',
      name: 'Telemetry & Beacon Blocker',
      version: '1.1.0',
      description: 'Blocks outbound /analytics or /beacon tracking calls at the middleman proxy to keep test runs deterministic.',
      author: 'PrismQA Privacy',
      enabled: false,
      builtIn: true,
      networkRules: [
        {
          id: 'rule-block-analytics',
          urlPattern: '/analytics',
          action: 'block',
          tagLabel: 'Blocked-Tracker',
        },
      ],
    },
  ];
}

export function createDefaultSuites(): AutomationSuite[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'suite-checkout-smoke',
      name: 'Sandbox Storefront Smoke Flow',
      targetUrl: '/sandbox/shop',
      steps: [
        {
          id: 'step-1',
          action: 'goto',
          value: '/sandbox/shop',
          description: 'Open QA Storefront target page',
          enabled: true,
        },
        {
          id: 'step-2',
          action: 'click',
          selector: '[data-testid="add-to-cart-pro-probe"]',
          description: 'Add Hardware Probe Kit to cart',
          enabled: true,
        },
        {
          id: 'step-3',
          action: 'assertText',
          selector: '[data-testid="cart-count"]',
          value: '1',
          description: 'Verify cart badge increments to 1',
          enabled: true,
        },
      ],
      scriptCode: `// Custom Chromium Automation Script\nawait goto('/sandbox/shop');\nawait click('[data-testid="add-to-cart-pro-probe"]');\nawait wait(300);\nawait assertText('[data-testid="cart-count"]', '1');\nawait screenshot('shop-cart-verified');`,
      updatedAt: now,
    },
    {
      id: 'suite-auth-challenge',
      name: 'Auth & QA Challenge Gate Flow',
      targetUrl: '/sandbox/challenge',
      steps: [
        {
          id: 'step-c1',
          action: 'goto',
          value: '/sandbox/challenge',
          description: 'Navigate to QA Challenge Gate',
          enabled: true,
        },
        {
          id: 'step-c2',
          action: 'pauseForChallenge',
          selector: '[data-qa-challenge]',
          description: 'Pause for manual verification if challenge is active',
          enabled: true,
        },
        {
          id: 'step-c3',
          action: 'click',
          selector: '[data-testid="submit-gate"]',
          description: 'Submit verified gate form',
          enabled: true,
        },
      ],
      scriptCode: `// Challenge Gate with Human-in-the-Loop Pause\nawait goto('/sandbox/challenge');\nawait pauseForChallenge('[data-qa-challenge]');\nawait click('[data-testid="submit-gate"]');`,
      updatedAt: now,
    },
  ];
}

export function createDefaultScrapeConfig(): ScrapeConfig {
  return {
    enabled: true,
    captureNetworkPayloads: true,
    captureStorageChanges: true,
    captureMessaging: true,
    captureAssets: true,
    assetCategories: [...ALL_ASSET_CATEGORIES],
    maxAssetSizeKb: DEFAULT_MAX_ASSET_SIZE_KB,
    writeExternalFile: true,
    logFileName: 'session-scrape-log.txt',
    excludedUrlRules: [
      { id: 'excl-example', pattern: 'example.com', enabled: false, note: 'Disabled by default; toggle on to exclude example.com' },
    ],
  };
}

export function createDefaultScriptMonitorConfig(): ScriptMonitorConfig {
  return {
    enabled: true,
    blockDynamicEval: false,
    blockWasm: false,
    blockInlineScripts: false,
    blockBlobWorkers: false,
    blockedUrlPatterns: [],
  };
}

export function createDefaultExtensions(): ChromiumExtension[] {
  return [
    {
      id: 'ext-dom-a11y',
      name: 'QA Accessibility Landmark Inspector',
      version: '1.0.2',
      manifestVersion: 3,
      description: 'Marks interactive form fields and buttons with data-prism-a11y attributes during manual QA.',
      permissions: ['activeTab', 'scripting'],
      hostPatterns: ['<all_urls>'],
      contentScriptJs: `window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('button, input, select, a').forEach((el, i) => {
    if (!el.getAttribute('data-prism-a11y')) el.setAttribute('data-prism-a11y', 'node-' + i);
  });
});`,
      enabled: true,
      builtIn: true,
      folderName: 'ext-dom-a11y',
    },
    {
      id: 'ext-storage-beacon',
      name: 'Session State Banner Extension',
      version: '1.1.0',
      manifestVersion: 3,
      description: 'Exposes window.__PRISM_EXTENSION_ACTIVE__ for verifying Chromium extension injection on target pages.',
      permissions: ['storage', 'tabs'],
      hostPatterns: ['<all_urls>'],
      contentScriptJs: `window.__PRISM_EXTENSION_ACTIVE__ = true;`,
      enabled: true,
      builtIn: true,
      folderName: 'ext-storage-beacon',
    },
  ];
}

export function createDefaultLoadTestSuites(): LoadTestSuite[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'load-suite-rate-limit',
      name: 'Sandbox Rate-Limit & Catalog Burst',
      config: {
        suiteName: 'Sandbox Rate-Limit & Catalog Burst',
        concurrency: 10,
        totalRequests: 48,
        rampUpSec: 4,
        timeoutMs: 5000,
        delayBetweenRequestsMs: 50,
        respectProfileHeaders: true,
        targets: [
          {
            id: 'lt-rate-limited',
            name: 'Rate-Limited API Endpoint',
            method: 'GET',
            url: 'http://127.0.0.1:3000/api/sandbox/rate-limited',
            headers: { Accept: 'application/json' },
            enabled: true,
          },
          {
            id: 'lt-catalog',
            name: 'Sandbox Catalog API',
            method: 'GET',
            url: 'http://127.0.0.1:3000/api/sandbox/catalog',
            headers: { Accept: 'application/json' },
            enabled: true,
          },
        ],
      },
      updatedAt: now,
    },
  ];
}

export function createDefaultInterceptorConfig(): RequestInterceptorConfig {
  return {
    enabled: false,
    urlPattern: '',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  };
}

export function createDefaultMockRules(): MockRule[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'mock-catalog-maintenance',
      name: 'Sandbox Catalog 503 Maintenance Override',
      enabled: false,
      method: 'GET',
      matchType: 'contains',
      urlPattern: '/api/sandbox/catalog',
      statusCode: 503,
      responseHeaders: {
        'Content-Type': 'application/json',
        'X-Mock-Source': 'prismqa-mock-engine',
        'Retry-After': '30',
      },
      responseBody: JSON.stringify(
        {
          error: 'Service Unavailable (Mocked by PrismQA)',
          maintenanceWindow: true,
          items: [],
        },
        null,
        2,
      ),
      delayMs: 120,
      updatedAt: now,
    },
    {
      id: 'mock-rate-limit-probe',
      name: 'Simulated 429 Too Many Requests',
      enabled: false,
      method: 'ALL',
      matchType: 'wildcard',
      urlPattern: '*/api/sandbox/echo-headers*',
      statusCode: 429,
      responseHeaders: {
        'Content-Type': 'application/json',
        'X-Mock-Source': 'prismqa-mock-engine',
        'Retry-After': '5',
      },
      responseBody: JSON.stringify(
        {
          error: 'Rate limit exceeded (Mocked)',
          limit: 60,
          remaining: 0,
        },
        null,
        2,
      ),
      delayMs: 0,
      updatedAt: now,
    },
  ];
}

export function createDefaultProxyHeaderRules(): ProxyHeaderRule[] {
  return [];
}

export function createDefaultCustomDevicePresets(): DevicePreset[] {
  return [];
}

export function createDefaultMatchReplaceRules(): MatchReplaceRule[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'mr-default-trace',
      name: 'Inject QA Trace Header on Sandbox',
      enabled: false,
      target: 'request-header',
      urlPattern: '/sandbox/',
      match: '',
      replace: 'X-QA-Rewrite-Trace: prismqa-active',
      isRegex: false,
      caseSensitive: false,
      comment: 'Disabled by default; enable to inject a trace header on outbound sandbox requests.',
      updatedAt: now,
    },
    {
      id: 'mr-default-banner',
      name: 'Rewrite Sandbox Storefront Heading',
      enabled: false,
      target: 'response-body',
      urlPattern: '/sandbox/shop',
      match: 'PrismQA Demo Storefront',
      replace: 'PrismQA Demo Storefront [M&R ACTIVE]',
      isRegex: false,
      caseSensitive: false,
      comment: 'Disabled by default; enable to rewrite storefront HTML responses on the fly.',
      updatedAt: now,
    },
  ];
}

export function createDefaultProxyMitmConfig(): ProxyMitmConfig {
  return {
    mitmEnabled: false,
    http2Enabled: true,
    wsProxyEnabled: true,
  };
}

export function normalizeProxyMitmConfig(raw?: Partial<ProxyMitmConfig>): ProxyMitmConfig {
  return {
    mitmEnabled: Boolean(raw?.mitmEnabled),
    http2Enabled: raw?.http2Enabled !== false,
    wsProxyEnabled: raw?.wsProxyEnabled !== false,
  };
}

export function createInitialWorkspaceSnapshot(): WorkspaceSnapshot {
  const profiles = createDefaultProfiles();
  return {
    version: 1,
    activeProfileId: profiles[0].id,
    profiles,
    suites: createDefaultSuites(),
    plugins: createDefaultPlugins(),
    recordings: [],
    scrapeConfig: createDefaultScrapeConfig(),
    scriptMonitorConfig: createDefaultScriptMonitorConfig(),
    extensions: createDefaultExtensions(),
    loadTestSuites: createDefaultLoadTestSuites(),
    loadTestHistory: [],
    interceptorConfig: createDefaultInterceptorConfig(),
    oauthTokens: createDefaultOAuthTokens(),
    mockRules: createDefaultMockRules(),
    proxyHeaderRules: createDefaultProxyHeaderRules(),
    customDevicePresets: createDefaultCustomDevicePresets(),
    matchReplaceRules: createDefaultMatchReplaceRules(),
    bcheckScripts: createDefaultBCheckScripts(),
    proxyMitmConfig: createDefaultProxyMitmConfig(),
  };
}

export function normalizeWorkspaceSnapshot(ws: WorkspaceSnapshot): WorkspaceSnapshot {
  const fallbackProfiles = createDefaultProfiles();
  const normalizedProfiles =
    Array.isArray(ws.profiles) && ws.profiles.length > 0
      ? ws.profiles.map((p) => {
          const baseTls = p.tlsFingerprint || createDefaultTlsFingerprint();
          const metrics = resolveProfileDeviceMetrics(p);
          return {
            ...p,
            viewportWidth: metrics.width,
            viewportHeight: metrics.height,
            deviceScaleFactor: metrics.deviceScaleFactor,
            isMobile: metrics.isMobile,
            hasTouch: metrics.hasTouch,
            ...profileNetworkSettings(p, resolveProfileThrottling(p)),
            tlsFingerprint: {
              ...baseTls,
              certificatePins: sanitizeCertificatePins(baseTls.certificatePins),
            },
          };
        })
      : fallbackProfiles;

  const activeProfileId = normalizedProfiles.some((p) => p.id === ws.activeProfileId)
    ? ws.activeProfileId
    : normalizedProfiles[0].id;

  return {
    ...ws,
    version: ws.version || 1,
    activeProfileId,
    profiles: normalizedProfiles,
    suites: Array.isArray(ws.suites) ? ws.suites : createDefaultSuites(),
    plugins: Array.isArray(ws.plugins) ? ws.plugins : createDefaultPlugins(),
    recordings: Array.isArray(ws.recordings) ? ws.recordings : [],
    scrapeConfig: normalizeScrapeConfig(ws.scrapeConfig || createDefaultScrapeConfig()),
    scriptMonitorConfig: ws.scriptMonitorConfig || createDefaultScriptMonitorConfig(),
    extensions: Array.isArray(ws.extensions) ? ws.extensions : createDefaultExtensions(),
    loadTestSuites: Array.isArray(ws.loadTestSuites) ? ws.loadTestSuites : createDefaultLoadTestSuites(),
    loadTestHistory: Array.isArray(ws.loadTestHistory) ? ws.loadTestHistory : [],
    interceptorConfig: ws.interceptorConfig || createDefaultInterceptorConfig(),
    oauthTokens: Array.isArray(ws.oauthTokens) ? ws.oauthTokens : createDefaultOAuthTokens(),
    mockRules: Array.isArray(ws.mockRules) ? ws.mockRules : createDefaultMockRules(),
    proxyHeaderRules: sanitizeProxyHeaderRules(ws.proxyHeaderRules),
    customDevicePresets: sanitizeCustomDevicePresets(ws.customDevicePresets),
    matchReplaceRules: Array.isArray(ws.matchReplaceRules)
      ? sanitizeMatchReplaceRules(ws.matchReplaceRules)
      : createDefaultMatchReplaceRules(),
    bcheckScripts: Array.isArray(ws.bcheckScripts)
      ? sanitizeBCheckScripts(ws.bcheckScripts)
      : createDefaultBCheckScripts(),
    proxyMitmConfig: normalizeProxyMitmConfig(ws.proxyMitmConfig),
  };
}

export type { BCheckScript };

