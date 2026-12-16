import type { TlsProbeResult } from '../components/PrivacyPanel';
import type { BrowserRuntimeStatus } from '../hooks/useWorkbenchSocket';
import type { CustomDevicePresetInput } from '../shared/devices';
import type {
  AutomationSuite,
  BrowserProfile,
  ChromiumExtension,
  ConsoleEvalResult,
  ConsoleLogEntry,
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
  MessagingRecord,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScrapeZipExportOptions,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  ScriptCompilationEvent,
  ScriptMonitorConfig,
  SessionRecordingMeta,
  StorageChangeRecord,
  ThrottlingConfig,
  TlsFingerprintConfig,
  UpstreamProxyConfig,
  VaultStateSummary,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from '../shared/types';
import { apiJson, parseAttachmentFilename, triggerClientBlobDownload } from '../utils/apiClient';

export interface BootstrapStatePayload {
  vault: VaultStateSummary;
  proxyPort: number;
  browser: BrowserRuntimeStatus;
  workspace: WorkspaceSnapshot | null;
  networkLogs: NetworkLogEntry[];
  consoleLogs: ConsoleLogEntry[];
  scrapedNetwork?: ScrapedNetworkRecord[];
  storageChanges?: StorageChangeRecord[];
  messagingRecords?: MessagingRecord[];
  scriptEvents?: ScriptCompilationEvent[];
  scrapedAssets?: ScrapedAssetRecord[];
  wsFrames?: WebSocketFrameEntry[];
  wsConnections?: WebSocketConnectionInfo[];
  activeLoadTest?: LoadTestRunSummary | null;
  activeFuzzRun?: FuzzRunSummary | null;
  pendingIntercepts?: InterceptedRequest[];
}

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
  fetchState: () => apiJson<BootstrapStatePayload>('/api/state'),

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
  saveProfile: (profile: BrowserProfile, options?: { reload?: boolean }) =>
    postJson<{ workspace: WorkspaceSnapshot }>(
      options?.reload ? '/api/profiles?reload=1' : '/api/profiles',
      profile,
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
  testUpstreamProxy: (config: UpstreamProxyConfig) =>
    postJson<{ ok: boolean; latencyMs: number; message: string }>('/api/proxy/test', config),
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
};
