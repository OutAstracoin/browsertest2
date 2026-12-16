import type { BCheckHttpMessage, BCheckRunResult, BCheckValidationResult } from '../shared/bchecks';
import type { CustomDevicePresetInput } from '../shared/devices';
import type { PROXY_CHECK_CONSENT } from '../shared/rules';
import type {
  AutomationSuite,
  BCheckScript,
  BrowserProfile,
  BrowserRuntimeStatus,
  ChromiumExtension,
  ConsoleEvalResult,
  CookieItem,
  DevicePreset,
  ExportBundle,
  FuzzRunConfig,
  FuzzRunSummary,
  InterceptedRequest,
  InterceptorResolution,
  LoadTestConfig,
  LoadTestRunSummary,
  LoadTestSuite,
  MacroStep,
  MatchReplaceRule,
  MockRule,
  OAuthTokenEntry,
  PluginDefinition,
  ProjectDbAnnotation,
  ProjectDbSearchResult,
  ProjectDbStats,
  ProjectSiteMapNode,
  ProxyCaInfo,
  ProxyHeaderRule,
  ProxyMitmConfig,
  ProxyTestResult,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScrapeZipExportOptions,
  ScrapedAssetRecord,
  ScriptMonitorConfig,
  SessionRecordingMeta,
  ThrottlingConfig,
  TlsFingerprintConfig,
  TlsProbeResult,
  UpstreamProxyConfig,
  VaultStateSummary,
  WorkspaceBootstrapPayload,
  WorkspaceSnapshot,
} from '../shared/types';
import { apiJson, parseAttachmentFilename, triggerClientBlobDownload } from '../utils/apiClient';

export interface ScrapeLogFilePayload {
  fileName: string;
  filePath: string;
  content: string;
  sizeBytes: number;
}

export interface StorageSnapshotApiResponse {
  snapshot: {
    url: string;
    localStorage: Record<string, string>;
    sessionStorage: Record<string, string>;
    indexedDB: string[];
    cacheStorage: string[];
    serviceWorkers: string[];
    cookies: Array<{ name: string; value: string }>;
  };
  logFile: ScrapeLogFilePayload;
}

export interface ScrapeAssetsApiResponse {
  pageUrl: string;
  capturedCount: number;
  skippedCount: number;
  scrapedAssets: ScrapedAssetRecord[];
  logFile: ScrapeLogFilePayload;
}

export type BrowserActionKind =
  | 'back'
  | 'forward'
  | 'reload'
  | 'restart'
  | 'resume-challenge'
  | 'stop-automation';

const postJson = <T>(url: string, body?: unknown): Promise<T> =>
  apiJson<T>(url, {
    method: 'POST',
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const deleteJson = <T>(url: string): Promise<T> =>
  apiJson<T>(url, { method: 'DELETE' });

/**
 * Strongly typed REST client for all PrismQA backend API endpoints.
 */
export const workbenchApi = {
  fetchState: (signal?: AbortSignal) => apiJson<WorkspaceBootstrapPayload>('/api/state', { signal }),

  // Vault
  unlockVault: (passphrase: string) =>
    postJson<{ vault: VaultStateSummary; workspace: WorkspaceSnapshot }>('/api/vault/unlock', { passphrase }),
  resetVault: () => postJson<{ vault: VaultStateSummary; workspace: WorkspaceSnapshot }>('/api/vault/reset'),
  setVaultPassphrase: (passphrase: string) =>
    postJson<{ vault: VaultStateSummary }>('/api/vault/set-passphrase', { passphrase }),
  lockVault: () => postJson<{ vault: VaultStateSummary }>('/api/vault/lock'),

  // Browser & Tabs
  navigate: (url: string) =>
    postJson<{ url: string; browser: BrowserRuntimeStatus }>('/api/browser/navigate', { url }),
  browserAction: (action: BrowserActionKind) =>
    postJson<{ browser: BrowserRuntimeStatus }>('/api/browser/action', { action }),
  setMacroRecording: (enabled: boolean) =>
    postJson<{ browser: BrowserRuntimeStatus }>('/api/browser/macro-recording', { enabled }),
  setThrottling: (throttling: ThrottlingConfig) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/browser/throttling', throttling),
  createTab: (url = '/sandbox/shop') =>
    postJson<{ browser: BrowserRuntimeStatus }>('/api/tabs', { url }),
  activateTab: (tabId: string) =>
    postJson<{ browser: BrowserRuntimeStatus }>(`/api/tabs/${encodeURIComponent(tabId)}/activate`),
  closeTab: (tabId: string) =>
    deleteJson<{ browser: BrowserRuntimeStatus }>(`/api/tabs/${encodeURIComponent(tabId)}`),

  // Profiles & Sessions
  saveProfile: ({ savedSession: _session, ...settings }: BrowserProfile, options?: { reload?: boolean }) =>
    postJson<{ workspace: WorkspaceSnapshot }>(
      options?.reload ? '/api/profiles?reload=1' : '/api/profiles',
      settings,
    ),
  activateProfile: (profileId: string) =>
    postJson<{ workspace: WorkspaceSnapshot; browser: BrowserRuntimeStatus }>('/api/profiles/activate', {
      profileId,
    }),
  deleteProfile: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot; browser?: BrowserRuntimeStatus }>(
      `/api/profiles/${encodeURIComponent(id)}`,
    ),
  saveProfileSession: (id: string) =>
    postJson<{ workspace: WorkspaceSnapshot }>(`/api/profiles/${encodeURIComponent(id)}/save-session`),
  restoreProfileSession: (id: string) =>
    postJson<{ ok: boolean }>(`/api/profiles/${encodeURIComponent(id)}/restore-session`),
  saveCustomDevicePreset: (preset: CustomDevicePresetInput) =>
    postJson<{ workspace: WorkspaceSnapshot; preset: DevicePreset }>('/api/device-presets', preset),
  deleteCustomDevicePreset: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/device-presets/${encodeURIComponent(id)}`),

  // Cookies & Logs
  fetchCookies: () => apiJson<{ cookies: CookieItem[] }>('/api/cookies'),
  addCookie: (cookie: CookieItem) => postJson<{ cookies: CookieItem[] }>('/api/cookies', cookie),
  deleteCookie: (name: string, domain: string, path: string) => {
    const params = new URLSearchParams({ name, domain, path });
    return deleteJson<{ cookies: CookieItem[] }>(`/api/cookies?${params.toString()}`);
  },
  clearCookies: () => deleteJson<{ cookies: CookieItem[] }>('/api/cookies?all=true'),
  evalConsole: (expression: string, options?: { awaitPromise?: boolean; timeoutMs?: number }) =>
    postJson<{ result: ConsoleEvalResult }>('/api/console/eval', {
      expression,
      awaitPromise: options?.awaitPromise ?? true,
      timeoutMs: options?.timeoutMs,
    }),
  clearLogs: (target: 'network' | 'console' | 'all') => postJson('/api/logs/clear', { target }),
  clearWsFrames: () => postJson('/api/ws-frames/clear'),

  // Persistent Proxy Headers & Interceptor
  saveProxyHeader: (rule: Partial<ProxyHeaderRule>) =>
    postJson<{ workspace: WorkspaceSnapshot; rule: ProxyHeaderRule }>('/api/proxy-headers', rule),
  deleteProxyHeader: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/proxy-headers/${encodeURIComponent(id)}`),
  bulkProxyHeaders: (action: 'enable-all' | 'disable-all' | 'clear') =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/proxy-headers/bulk', { action }),
  updateInterceptorConfig: (cfg: RequestInterceptorConfig) =>
    postJson<{ workspace: WorkspaceSnapshot; pendingIntercepts: InterceptedRequest[] }>(
      '/api/interceptor/config',
      cfg,
    ),
  resolveIntercept: (requestId: string, resolution: InterceptorResolution) =>
    postJson<{ pendingIntercepts: InterceptedRequest[] }>(
      `/api/interceptor/resolve/${encodeURIComponent(requestId)}`,
      resolution,
    ),
  forwardAllIntercepts: () =>
    postJson<{ forwarded: number; pendingIntercepts: InterceptedRequest[] }>('/api/interceptor/forward-all'),
  dropAllIntercepts: () =>
    postJson<{ dropped: number; pendingIntercepts: InterceptedRequest[] }>('/api/interceptor/drop-all'),

  // Mock Rules & OAuth Vault
  saveMockRule: (rule: Partial<MockRule>) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/mock-rules', rule),
  deleteMockRule: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/mock-rules/${encodeURIComponent(id)}`),
  saveOAuthToken: (token: Partial<OAuthTokenEntry>) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/oauth-tokens', token),
  deleteOAuthToken: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/oauth-tokens/${encodeURIComponent(id)}`),

  // Data & Storage Scraper
  saveScrapeConfig: (cfg: ScrapeConfig) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/scrape/config', cfg),
  collectStorageSnapshot: () => postJson<StorageSnapshotApiResponse>('/api/scrape/snapshot'),
  scrapePageAssets: () => postJson<ScrapeAssetsApiResponse>('/api/scrape/assets'),
  deleteScrapedAsset: (id: string) =>
    deleteJson<{ scrapedAssets: ScrapedAssetRecord[] }>(`/api/scrape/assets/${encodeURIComponent(id)}`),
  fetchScrapeLogFile: () => apiJson<ScrapeLogFilePayload>('/api/scrape/log-file'),
  clearScrapes: (clearFile: boolean, target = 'all') =>
    postJson('/api/scrape/clear', { target, clearFile }),
  downloadScrapeZip: async (options: ScrapeZipExportOptions): Promise<{
    fileName: string;
    entryCount: string;
    sizeBytes: number;
  }> => {
    const resp = await fetch('/api/scrape/export-zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(errText || `ZIP export failed (HTTP ${resp.status})`);
    }
    const blob = await resp.blob();
    const fileName = parseAttachmentFilename(
      resp.headers.get('Content-Disposition'),
      `prismqa-scrape-bundle-${Date.now()}.zip`,
    );
    const entryCount = resp.headers.get('X-Prism-Zip-Entries') || '';
    triggerClientBlobDownload(blob, fileName);
    return { fileName, entryCount, sizeBytes: blob.size };
  },

  // Script Guard & Extensions
  saveScriptConfig: (cfg: ScriptMonitorConfig) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/scripts/config', cfg),
  saveExtension: (ext: ChromiumExtension) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/extensions', ext),
  deleteExtension: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/extensions/${encodeURIComponent(id)}`),

  // Automation, Load Test & Fuzzer
  saveSuite: (suite: AutomationSuite) => postJson<{ workspace: WorkspaceSnapshot }>('/api/suites', suite),
  runSuite: (steps: MacroStep[], scriptCode?: string) =>
    postJson<{ ok: boolean; message: string }>('/api/suites/run', { steps, scriptCode }),
  generateAiTest: (goal: string, targetUrl: string, recordedSteps: MacroStep[]) =>
    postJson<{ suiteName: string; playwrightCode: string; steps: MacroStep[] }>('/api/tests/generate', {
      goal,
      targetUrl,
      recordedSteps,
    }),
  startLoadTest: (cfg: LoadTestConfig) => postJson<{ run: LoadTestRunSummary }>('/api/load-test/start', cfg),
  stopLoadTest: () => postJson<{ run: LoadTestRunSummary | null }>('/api/load-test/stop'),
  saveLoadTestSuite: (suite: LoadTestSuite) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/load-test/suites', suite),
  deleteLoadTestSuite: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/load-test/suites/${encodeURIComponent(id)}`),
  clearLoadTestHistory: () => postJson<{ workspace: WorkspaceSnapshot }>('/api/load-test/history/clear'),
  startFuzzRun: (cfg: FuzzRunConfig) => postJson<{ run: FuzzRunSummary }>('/api/fuzz/start', cfg),
  stopFuzzRun: () => postJson<{ run: FuzzRunSummary | null }>('/api/fuzz/stop'),

  // Privacy, Proxy Test, Plugins, Recordings, Export/Import
  testUpstreamProxy: (config: UpstreamProxyConfig, consent?: typeof PROXY_CHECK_CONSENT) =>
    consent
      ? postJson<ProxyTestResult>('/api/proxy/classify', { config, consent })
      : postJson<ProxyTestResult>('/api/proxy/test', config),
  probeTls: (config: TlsFingerprintConfig) => postJson<TlsProbeResult>('/api/privacy/tls-probe', config),
  savePlugin: (plugin: PluginDefinition) => postJson<{ workspace: WorkspaceSnapshot }>('/api/plugins', plugin),
  deletePlugin: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/plugins/${encodeURIComponent(id)}`),
  startRecording: () => postJson<{ recordingId: string }>('/api/recordings/start'),
  stopRecording: () => postJson<{ workspace: WorkspaceSnapshot; recording: SessionRecordingMeta }>('/api/recordings/stop'),
  deleteRecording: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/recordings/${encodeURIComponent(id)}`),
  exportWorkspace: (passphrase?: string) => postJson<ExportBundle>('/api/export', { passphrase }),
  importWorkspace: (bundle: unknown, passphrase?: string) =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/import', { bundle, passphrase }),

  // Match & Replace Rules
  saveMatchReplaceRule: (rule: Partial<MatchReplaceRule>) =>
    postJson<{ workspace: WorkspaceSnapshot; rule: MatchReplaceRule }>('/api/match-replace', rule),
  deleteMatchReplaceRule: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/match-replace/${encodeURIComponent(id)}`),
  bulkMatchReplaceRules: (action: 'enable-all' | 'disable-all' | 'clear') =>
    postJson<{ workspace: WorkspaceSnapshot }>('/api/match-replace/bulk', { action }),

  // BChecks Editor & Passive Runner
  saveBCheckScript: (script: Partial<BCheckScript>) =>
    postJson<{ workspace: WorkspaceSnapshot; script: BCheckScript; validation: BCheckValidationResult }>(
      '/api/bchecks',
      script,
    ),
  deleteBCheckScript: (id: string) =>
    deleteJson<{ workspace: WorkspaceSnapshot }>(`/api/bchecks/${encodeURIComponent(id)}`),
  validateBCheckScript: (script: string) =>
    postJson<BCheckValidationResult>('/api/bchecks/validate', { script }),
  runBCheckScript: (params: {
    script: string;
    mode: 'traffic' | 'fixture';
    fixture?: Partial<BCheckHttpMessage>;
  }) => postJson<BCheckRunResult>('/api/bchecks/run', params),

  // Interception Proxy CA & MITM Config
  fetchProxyCaInfo: () => apiJson<ProxyCaInfo>('/api/proxy/ca-info'),
  updateProxyMitmConfig: (cfg: ProxyMitmConfig) =>
    postJson<{ workspace: WorkspaceSnapshot; mitmConfig: ProxyMitmConfig; caInfo: ProxyCaInfo }>(
      '/api/proxy/mitm-config',
      cfg,
    ),
  probeLeafCert: (hostname: string) =>
    postJson<{
      hostname: string;
      fingerprintSha256: string;
      validTo: string;
      issuedAt: number;
      cachedLeafHosts: string[];
    }>('/api/proxy/ca/probe-leaf', { hostname }),

  // Portable Project SQLite DB & FTS5 Indexing
  fetchProjectDbStats: () => apiJson<ProjectDbStats>('/api/project-db/stats'),
  searchProjectDb: (params: {
    q?: string;
    method?: string;
    statusGroup?: string;
    host?: string;
    protocol?: string;
    annotatedOnly?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.method && params.method !== 'ALL') sp.set('method', params.method);
    if (params.statusGroup && params.statusGroup !== 'ALL') sp.set('statusGroup', params.statusGroup);
    if (params.host) sp.set('host', params.host);
    if (params.protocol && params.protocol !== 'ALL') sp.set('protocol', params.protocol);
    if (params.annotatedOnly) sp.set('annotatedOnly', '1');
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return apiJson<ProjectDbSearchResult>(`/api/project-db/search?${sp.toString()}`);
  },
  fetchProjectSiteMap: (host = '') => {
    const sp = new URLSearchParams();
    if (host) sp.set('host', host);
    return apiJson<{ nodes: ProjectSiteMapNode[] }>(`/api/project-db/sitemap?${sp.toString()}`);
  },
  fetchProjectAnnotations: () => apiJson<{ annotations: ProjectDbAnnotation[] }>('/api/project-db/annotations'),
  saveProjectAnnotation: (input: {
    targetType: 'http' | 'ws' | 'sitemap';
    targetId: string;
    label: string;
    color?: ProjectDbAnnotation['color'];
    note?: string;
  }) => postJson<{ annotation: ProjectDbAnnotation; stats: ProjectDbStats }>('/api/project-db/annotations', input),
  deleteProjectAnnotation: (id: string) =>
    deleteJson<{ ok: boolean; stats: ProjectDbStats }>(`/api/project-db/annotations/${encodeURIComponent(id)}`),
  clearProjectDb: () => postJson<{ ok: boolean; stats: ProjectDbStats }>('/api/project-db/clear'),

  // Sandbox Diagnostic Endpoints
  resetSandboxRateLimiter: () => postJson<{ ok: boolean }>('/api/sandbox/rate-limited?reset=1'),
  probeSandboxOAuthWhoami: (headerName: string, headerValue: string) =>
    apiJson<Record<string, unknown>>('/api/sandbox/oauth-whoami', {
      headers: { [headerName]: headerValue },
    }),
};
