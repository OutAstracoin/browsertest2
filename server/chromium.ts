import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampMockDelayMs,
  clampMockStatusCode,
  getStatusTextForCode,
  matchMockRule,
  normalizeMockResponseHeaders,
} from '../src/shared/mockRules';
import { injectOAuthTokenHeader, redactAuthorizationHeaders } from '../src/shared/oauth';
import { applyProxyHeaderRules } from '../src/shared/proxyHeaders';
import {
  buildExtensionInitScripts,
  buildPrivacyInitScript,
  buildProfileExtraHeaders,
  buildRuntimeTelemetryScript,
  normalizeNavigationUrl,
  shouldBlockScriptUrl,
} from '../src/shared/rules';
import { resolveMaxAssetSizeBytes } from '../src/shared/scrapeAssets';
import { clampCpuThrottleRate, resolveCdpNetworkConditions } from '../src/shared/throttling';
import type {
  BrowserProfile,
  BrowserTabInfo,
  ChromiumExtension,
  ConsoleLogEntry,
  CookieItem,
  InterceptedRequest,
  InterceptorResolution,
  MacroStep,
  MessagingRecord,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  RequestInterceptorConfig,
  SavedSessionState,
  ScrapeConfig,
  ScriptCompilationEvent,
  ScriptMonitorConfig,
  StorageChangeRecord,
  ThrottlingConfig,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
} from '../src/shared/types';
import {
  CdpClient,
  fetchHttpText,
  fetchJson,
  MACRO_RECORDER_SCRIPT,
  resolveChromiumExecutable,
} from './cdpClient';
import { RequestInterceptorManager, type ResolveInterceptResult } from './interceptorManager';

const MAX_PENDING_CDP_REQUESTS = 500;

let cdpLogSeq = 0;
let tabCounter = 0;

interface TabSession {
  id: string;
  targetId: string;
  cdp: CdpClient;
  url: string;
  title: string;
  privacyInitScriptId: string | null;
  telemetryScriptId: string | null;
  extensionScriptId: string | null;
  sessionRestoreScriptId: string | null;
  wsUrls: Map<string, { url: string; createdAt: string; frameCount: number }>;
  cdpPendingRequests: Map<string, { url: string; method: string; startMs: number; headers: Record<string, string>; type: string; postData?: string }>;
  cdpAssetCandidates: Map<string, { url: string; pageUrl: string; mimeType: string; cdpResourceType: string; status: number }>;
  mockedNetworkOverrides: Map<string, { ruleName: string; bodySnippet: string }>;
}

export class ChromiumEngine extends EventEmitter {
  private proc: ChildProcess | null = null;
  private debugPort = 0;
  private tabs: TabSession[] = [];
  private activeTabId = '';
  private profilesRootDir: string;
  private proxyPort: number;
  private localOrigin: string;
  private activeProfile: BrowserProfile;
  private activePlugins: PluginDefinition[];
  private scrapeConfig: ScrapeConfig;
  private scriptMonitorConfig: ScriptMonitorConfig;
  private readonly interceptor: RequestInterceptorManager;
  private oauthTokens: OAuthTokenEntry[];
  private mockRules: MockRule[];
  private proxyHeaderRules: ProxyHeaderRule[];
  private extensions: ChromiumExtension[];
  private isMacroRecording = false;
  private isAutomationRunning = false;
  private abortAutomation = false;
  private challengeResolver: ((resumed: boolean) => void) | null = null;
  private lastFrameBase64: string | null = null;
  private lastCookieMap = new Map<string, string>();
  private launchQueue: Promise<void> = Promise.resolve();

  constructor(options: {
    proxyPort: number;
    localOrigin: string;
    profilesRootDir?: string;
    initialProfile: BrowserProfile;
    initialPlugins: PluginDefinition[];
    initialScrapeConfig: ScrapeConfig;
    initialScriptMonitorConfig: ScriptMonitorConfig;
    initialInterceptorConfig?: RequestInterceptorConfig;
    initialOAuthTokens?: OAuthTokenEntry[];
    initialMockRules?: MockRule[];
    initialProxyHeaderRules?: ProxyHeaderRule[];
    initialExtensions: ChromiumExtension[];
  }) {
    super();
    this.profilesRootDir = path.resolve(options.profilesRootDir || path.join(process.cwd(), 'data', 'browser-profiles'));
    fs.mkdirSync(this.profilesRootDir, { recursive: true });
    this.proxyPort = options.proxyPort;
    this.localOrigin = options.localOrigin;
    this.activeProfile = options.initialProfile;
    this.activePlugins = options.initialPlugins;
    this.scrapeConfig = options.initialScrapeConfig;
    this.scriptMonitorConfig = options.initialScriptMonitorConfig;
    this.interceptor = new RequestInterceptorManager(options.initialInterceptorConfig);
    this.interceptor.on('changed', (items: InterceptedRequest[]) => {
      this.emit('intercepts-changed', items);
    });
    this.oauthTokens = options.initialOAuthTokens || [];
    this.mockRules = options.initialMockRules || [];
    this.proxyHeaderRules = options.initialProxyHeaderRules || [];
    this.extensions = options.initialExtensions;
  }

  public getPendingIntercepts(): InterceptedRequest[] {
    return this.interceptor.getPending();
  }

  public async resolveIntercept(
    requestId: string,
    resolution: Partial<InterceptorResolution>,
  ): Promise<ResolveInterceptResult> {
    return await this.interceptor.resolve(requestId, resolution);
  }

  public async forwardAllIntercepts(): Promise<number> {
    return await this.interceptor.forwardAll();
  }

  public async dropAllIntercepts(): Promise<number> {
    return await this.interceptor.dropAll();
  }

  public setLocalOrigin(origin: string): void {
    this.localOrigin = origin;
  }

  private getActiveTab(): TabSession | undefined {
    return this.tabs.find((t) => t.id === this.activeTabId) || this.tabs[0];
  }

  public getLastFrame(): string | null {
    return this.lastFrameBase64;
  }

  public getTabs(): BrowserTabInfo[] {
    return this.tabs.map((t) => ({
      id: t.id,
      url: t.url,
      title: t.title || (t.url === 'about:blank' ? 'New Tab' : t.url),
      active: t.id === this.activeTabId,
    }));
  }

  public getStatus(): {
    running: boolean;
    currentUrl: string;
    profileId: string;
    isMacroRecording: boolean;
    isAutomationRunning: boolean;
    challengePaused: boolean;
    activeTabId: string;
    tabs: BrowserTabInfo[];
  } {
    const active = this.getActiveTab();
    return {
      running: Boolean(this.proc && active),
      currentUrl: active?.url || 'about:blank',
      profileId: this.activeProfile.id,
      isMacroRecording: this.isMacroRecording,
      isAutomationRunning: this.isAutomationRunning,
      challengePaused: this.challengeResolver !== null,
      activeTabId: this.activeTabId,
      tabs: this.getTabs(),
    };
  }

  public launch(profile: BrowserProfile, plugins: PluginDefinition[], initialUrl = '/sandbox/shop'): Promise<void> {
    const run = this.launchQueue.then(() => this.launchInternal(profile, plugins, initialUrl));
    // Keep launchQueue settled even if a launch fails so future launches can proceed
    this.launchQueue = run.catch(() => undefined);
    return run;
  }

  private async launchInternal(profile: BrowserProfile, plugins: PluginDefinition[], initialUrl = '/sandbox/shop'): Promise<void> {
    await this.stop();
    this.activeProfile = profile;
    this.activePlugins = plugins;

    const safeId = profile.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const userDataDir = path.resolve(this.profilesRootDir, safeId);
    if (!userDataDir.startsWith(this.profilesRootDir + path.sep)) {
      throw new Error('Invalid profile directory path');
    }
    fs.mkdirSync(userDataDir, { recursive: true });

    const args = [
      '--headless',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      `--proxy-server=http://127.0.0.1:${this.proxyPort}`,
      '--proxy-bypass-list=<-loopback>',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      `--window-size=${profile.viewportWidth},${profile.viewportHeight}`,
      '--mute-audio',
      'about:blank',
    ];

    if (profile.webrtcMode !== 'default') {
      args.push(
        '--webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      );
    }

    const executable = resolveChromiumExecutable();
    const spawned = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = spawned;
    spawned.stdout?.resume();

    this.debugPort = await new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanupBootListeners();
        reject(new Error('Timed out waiting for Chromium DevTools port'));
      }, 12000);
      let stderrBuf = '';
      const cleanupBootListeners = () => {
        clearTimeout(timeout);
        spawned.stderr?.off('data', onData);
        spawned.off('exit', onEarlyExit);
        spawned.off('error', onSpawnError);
      };
      const onData = (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
        const match = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (match) {
          cleanupBootListeners();
          // Continuously drain stderr after DevTools port discovery so pipe never fills
          spawned.stderr?.resume();
          resolve(Number(match[1]));
        }
      };
      const onEarlyExit = (code: number | null) => {
        cleanupBootListeners();
        reject(new Error(`Chromium exited early with code ${code}: ${stderrBuf.slice(0, 300)}`));
      };
      const onSpawnError = (err: Error) => {
        cleanupBootListeners();
        reject(new Error(`Failed to spawn Chromium: ${err.message}`));
      };
      spawned.stderr?.on('data', onData);
      spawned.once('exit', onEarlyExit);
      spawned.once('error', onSpawnError);
    });

    spawned.on('error', () => {
      // Handled via exit lifecycle
    });
    spawned.once('exit', () => {
      if (this.proc === spawned) {
        this.proc = null;
        this.debugPort = 0;
        for (const t of this.tabs) {
          t.cdp.close();
        }
        this.tabs = [];
        this.activeTabId = '';
        this.emitTabsChanged();
      }
    });

    const targets = await fetchJson<Array<{ id: string; type: string; webSocketDebuggerUrl?: string }>>(
      `http://127.0.0.1:${this.debugPort}/json/list`,
    );
    let pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget) {
      pageTarget = await fetchJson<{ id: string; type: string; webSocketDebuggerUrl?: string }>(
        `http://127.0.0.1:${this.debugPort}/json/new?about:blank`,
        'PUT',
      );
    }
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('Could not locate Chromium page DevTools target');
    }

    const tab = await this.initializeTabFromTarget(pageTarget.id, pageTarget.webSocketDebuggerUrl);
    this.tabs = [tab];
    this.activeTabId = tab.id;

    if (profile.savedSession) {
      await this.restoreSessionSnapshot(profile.savedSession);
    }

    await this.startScreencast();
    await this.navigate(initialUrl);
    this.emitTabsChanged();
  }

  private async initializeTabFromTarget(targetId: string, wsUrl: string): Promise<TabSession> {
    const cdp = new CdpClient(wsUrl);
    await cdp.waitForOpen();

    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Debugger.enable');
    await cdp.send('Runtime.addBinding', { name: '__prismRecordAction' });
    await cdp.send('Runtime.addBinding', { name: '__prismStorageTelemetry' });
    await cdp.send('Runtime.addBinding', { name: '__prismMessageTelemetry' });
    await cdp.send('Runtime.addBinding', { name: '__prismScriptEvent' });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: MACRO_RECORDER_SCRIPT });

    const tab: TabSession = {
      id: `tab-${++tabCounter}`,
      targetId,
      cdp,
      url: 'about:blank',
      title: 'New Tab',
      privacyInitScriptId: null,
      telemetryScriptId: null,
      extensionScriptId: null,
      sessionRestoreScriptId: null,
      wsUrls: new Map(),
      cdpPendingRequests: new Map(),
      cdpAssetCandidates: new Map(),
      mockedNetworkOverrides: new Map(),
    };

    this.wireTabCdpListeners(tab);
    await this.applySettingsToTab(tab);
    return tab;
  }

  public async createTab(rawUrl = '/sandbox/shop'): Promise<BrowserTabInfo> {
    if (!this.proc || !this.debugPort) {
      await this.launch(this.activeProfile, this.activePlugins, rawUrl);
      const firstTab = this.getTabs()[0];
      if (!firstTab) {
        throw new Error('Failed to initialize Chromium tab');
      }
      return firstTab;
    }

    const check = normalizeNavigationUrl(rawUrl, this.localOrigin);
    const targetUrl = check.valid && check.normalizedUrl ? check.normalizedUrl : `${this.localOrigin}/sandbox/shop`;

    const pageTarget = await fetchJson<{ id: string; type: string; webSocketDebuggerUrl?: string }>(
      `http://127.0.0.1:${this.debugPort}/json/new?about:blank`,
      'PUT',
    );
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('Failed to open new Chromium tab');
    }

    const prevActive = this.getActiveTab();
    if (prevActive) {
      try {
        await prevActive.cdp.send('Page.stopScreencast');
      } catch {
        // Ignore
      }
    }

    const tab = await this.initializeTabFromTarget(pageTarget.id, pageTarget.webSocketDebuggerUrl);
    this.tabs.push(tab);
    this.activeTabId = tab.id;
    await this.startScreencast();
    await tab.cdp.send('Page.navigate', { url: targetUrl });
    tab.url = targetUrl;
    this.emit('navigated', { url: targetUrl });
    this.emitTabsChanged();
    return { id: tab.id, url: tab.url, title: tab.title, active: true };
  }

  public async activateTab(tabId: string): Promise<BrowserTabInfo[]> {
    const target = this.tabs.find((t) => t.id === tabId);
    if (!target) {
      throw new Error('Tab not found');
    }
    if (this.activeTabId === tabId) {
      return this.getTabs();
    }

    const prev = this.getActiveTab();
    if (prev) {
      try {
        await prev.cdp.send('Page.stopScreencast');
      } catch {
        // Ignore
      }
    }

    this.activeTabId = tabId;
    try {
      await target.cdp.send('Page.bringToFront');
    } catch {
      // Ignore
    }
    await this.startScreencast();
    await this.captureSingleFrameFallback();
    this.emit('navigated', { url: target.url });
    this.emitTabsChanged();
    return this.getTabs();
  }

  public async closeTab(tabId: string): Promise<BrowserTabInfo[]> {
    if (this.tabs.length <= 1) {
      throw new Error('Cannot close the last remaining browser tab.');
    }
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return this.getTabs();

    this.interceptor.clearForTab(tabId);

    const [removed] = this.tabs.splice(idx, 1);
    if (removed) {
      try {
        removed.cdp.close();
        if (this.debugPort) {
          await fetchHttpText(`http://127.0.0.1:${this.debugPort}/json/close/${removed.targetId}`, 'GET');
        }
      } catch {
        // Ignore
      }
    }

    if (this.activeTabId === tabId) {
      const next = this.tabs[Math.max(0, idx - 1)] || this.tabs[0];
      if (next) {
        this.activeTabId = next.id;
        await this.startScreencast();
        await this.captureSingleFrameFallback();
        this.emit('navigated', { url: next.url });
      }
    }
    this.emitTabsChanged();
    return this.getTabs();
  }

  private emitTabsChanged(): void {
    this.emit('tabs-changed', {
      activeTabId: this.activeTabId,
      tabs: this.getTabs(),
    });
  }

  public async stop(): Promise<void> {
    this.abortAutomation = true;
    if (this.challengeResolver) {
      this.challengeResolver(false);
      this.challengeResolver = null;
    }
    this.interceptor.clearAll();
    for (const tab of this.tabs) {
      tab.cdp.close();
    }
    this.tabs = [];
    this.activeTabId = '';
    this.debugPort = 0;

    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      try {
        p.kill('SIGTERM');
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            try {
              p.kill('SIGKILL');
            } catch {
              // Ignore
            }
            resolve();
          }, 1500);
          p.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      } catch {
        // Ignore
      }
    }
  }

  private wireTabCdpListeners(tab: TabSession): void {
    const cdp = tab.cdp;

    cdp.on('Page.screencastFrame', async (params: Record<string, unknown>) => {
      const sessionId = Number(params.sessionId);
      const data = String(params.data || '');
      const metadata = (params.metadata || {}) as { deviceWidth?: number; deviceHeight?: number };
      try {
        await cdp.send('Page.screencastFrameAck', { sessionId });
      } catch {
        // Ignore if closed
      }
      if (data && tab.id === this.activeTabId) {
        this.lastFrameBase64 = data;
        this.emit('frame', {
          data,
          width: metadata.deviceWidth || this.activeProfile.viewportWidth,
          height: metadata.deviceHeight || this.activeProfile.viewportHeight,
        });
      }
    });

    cdp.on('Page.frameNavigated', (params: Record<string, unknown>) => {
      const frame = params.frame as { parentId?: string; url?: string } | undefined;
      if (frame && !frame.parentId && frame.url) {
        tab.url = frame.url;
        if (tab.id === this.activeTabId) {
          this.emit('navigated', { url: frame.url });
        }
        this.emitTabsChanged();
      }
    });

    cdp.on('Page.loadEventFired', async () => {
      await this.syncRecordingFlag(tab);
      try {
        const res = await cdp.send<{ result?: { value?: string } }>('Runtime.evaluate', {
          expression: 'document.title',
          returnByValue: true,
        });
        if (res.result?.value) {
          tab.title = res.result.value;
          this.emitTabsChanged();
        }
      } catch {
        // Ignore
      }
      if (tab.id === this.activeTabId) {
        await this.captureSingleFrameFallback();
        await this.detectCookieMutations(tab.url);
        if (this.activeProfile.autoSaveSession && tab.url.startsWith('http')) {
          try {
            const snapshot = await this.captureSessionSnapshot();
            this.emit('auto-session-saved', { profileId: this.activeProfile.id, snapshot });
          } catch {
            // Non-fatal
          }
        }
      }
    });

    cdp.on('Runtime.bindingCalled', (params: Record<string, unknown>) => {
      if (typeof params.payload !== 'string') return;
      if (params.name === '__prismRecordAction') {
        try {
          const step = JSON.parse(params.payload) as Omit<MacroStep, 'id' | 'enabled'>;
          this.emit('macro-step-recorded', {
            id: `rec-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            action: step.action,
            selector: step.selector,
            value: step.value,
            description: step.description || `${step.action} ${step.selector || ''}`,
            enabled: true,
          } satisfies MacroStep);
        } catch {
          // Ignore
        }
      } else if (params.name === '__prismStorageTelemetry') {
        try {
          const payload = JSON.parse(params.payload) as Omit<StorageChangeRecord, 'id' | 'timestamp'>;
          this.emit('storage-change', {
            id: `stg-${++cdpLogSeq}`,
            timestamp: new Date().toISOString(),
            ...payload,
          } satisfies StorageChangeRecord);
        } catch {
          // Ignore
        }
      } else if (params.name === '__prismMessageTelemetry') {
        try {
          const payload = JSON.parse(params.payload) as Omit<MessagingRecord, 'id' | 'timestamp'>;
          this.emit('messaging', {
            id: `msg-${++cdpLogSeq}`,
            timestamp: new Date().toISOString(),
            ...payload,
          } satisfies MessagingRecord);
        } catch {
          // Ignore
        }
      } else if (params.name === '__prismScriptEvent') {
        try {
          const payload = JSON.parse(params.payload) as Omit<ScriptCompilationEvent, 'id' | 'timestamp'>;
          this.emit('script-event', {
            id: `scr-${++cdpLogSeq}`,
            timestamp: new Date().toISOString(),
            ...payload,
          } satisfies ScriptCompilationEvent);
        } catch {
          // Ignore
        }
      }
    });

    cdp.on('Runtime.consoleAPICalled', (params: Record<string, unknown>) => {
      const type = String(params.type || 'log');
      const args = Array.isArray(params.args) ? params.args : [];
      const text = args
        .map((a: { value?: unknown; description?: string }) =>
          a.value !== undefined ? String(a.value) : a.description || '',
        )
        .join(' ');
      this.emit('console', {
        id: `con-${++cdpLogSeq}`,
        timestamp: new Date().toISOString(),
        level: type === 'error' ? 'error' : type === 'warning' ? 'warn' : 'info',
        source: 'browser',
        message: text || '[console]',
      } satisfies ConsoleLogEntry);
    });

    cdp.on('Runtime.exceptionThrown', (params: Record<string, unknown>) => {
      const details = params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
      this.emit('console', {
        id: `exc-${++cdpLogSeq}`,
        timestamp: new Date().toISOString(),
        level: 'error',
        source: 'browser',
        message: details?.exception?.description || details?.text || 'Uncaught browser exception',
      } satisfies ConsoleLogEntry);
    });

    // Network + WebSocket telemetry
    cdp.on('Network.requestWillBeSent', (params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      const req = params.request as { url?: string; method?: string; headers?: Record<string, string>; postData?: string } | undefined;
      if (!requestId || !req?.url) return;
      tab.cdpPendingRequests.set(requestId, {
        url: req.url,
        method: req.method || 'GET',
        startMs: Date.now(),
        headers: req.headers || {},
        type: String(params.type || 'Other').toLowerCase(),
        postData: typeof req.postData === 'string' ? req.postData.slice(0, 4000) : undefined,
      });
      if (tab.cdpPendingRequests.size > MAX_PENDING_CDP_REQUESTS) {
        const oldestKey = tab.cdpPendingRequests.keys().next().value;
        if (oldestKey) tab.cdpPendingRequests.delete(oldestKey);
      }
    });

    cdp.on('Network.loadingFailed', (params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      if (!requestId) return;
      tab.cdpPendingRequests.delete(requestId);
      tab.cdpAssetCandidates.delete(requestId);
      tab.mockedNetworkOverrides.delete(requestId);
    });

    cdp.on('Network.responseReceived', (params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      const pending = tab.cdpPendingRequests.get(requestId);
      const resp = params.response as {
        url?: string;
        status?: number;
        statusText?: string;
        mimeType?: string;
        headers?: Record<string, string>;
        encodedDataLength?: number;
      } | undefined;
      if (!pending || !resp) return;
      let parsed: URL | null = null;
      try {
        parsed = new URL(resp.url || pending.url);
      } catch {
        parsed = null;
      }
      const mockOverride = tab.mockedNetworkOverrides.get(requestId);
      if (mockOverride) tab.mockedNetworkOverrides.delete(requestId);

      // Track finished response body candidate for passive live asset scraping
      if (
        this.scrapeConfig.enabled &&
        this.scrapeConfig.captureAssets !== false &&
        parsed &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (resp.status || 200) < 400
      ) {
        tab.cdpAssetCandidates.set(requestId, {
          url: parsed.toString(),
          pageUrl: tab.url || parsed.toString(),
          mimeType: resp.mimeType || resp.headers?.['content-type'] || resp.headers?.['Content-Type'] || 'application/octet-stream',
          cdpResourceType: String(params.type || pending.type || 'Other'),
          status: resp.status || 200,
        });
        if (tab.cdpAssetCandidates.size > 150) {
          const oldest = tab.cdpAssetCandidates.keys().next().value;
          if (oldest) tab.cdpAssetCandidates.delete(oldest);
        }
      }

      if (parsed && parsed.protocol === 'https:') {
        this.emit('cdp-network', {
          id: `cdp-${requestId}`,
          timestamp: new Date().toISOString(),
          method: pending.method,
          url: parsed.toString(),
          host: parsed.host,
          path: parsed.pathname + parsed.search,
          status: resp.status || 200,
          statusText: resp.statusText || 'OK',
          type: pending.type === 'xhr' || pending.type === 'fetch' ? 'xhr' : 'document',
          source: 'cdp',
          route: mockOverride
            ? `Mock Rule · ${mockOverride.ruleName}`
            : this.activeProfile.upstreamProxy.enabled
              ? `Middleman Tunnel -> ${this.activeProfile.upstreamProxy.protocol || 'http'}://${this.activeProfile.upstreamProxy.host}:${this.activeProfile.upstreamProxy.port}`
              : 'Middleman Tunnel (Decrypted via CDP)',
          durationMs: Date.now() - pending.startMs,
          sizeBytes: resp.encodedDataLength || 0,
          requestHeaders: redactAuthorizationHeaders(pending.headers),
          responseHeaders: resp.headers || {},
          requestBody: pending.postData,
          ...(mockOverride ? { responseBodySnippet: mockOverride.bodySnippet, pluginTags: [`Mock:${mockOverride.ruleName}`] } : {}),
        } satisfies NetworkLogEntry);
      }
      tab.cdpPendingRequests.delete(requestId);
    });

    cdp.on('Network.loadingFinished', (params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      if (!requestId) return;
      const candidate = tab.cdpAssetCandidates.get(requestId);
      if (!candidate) return;
      tab.cdpAssetCandidates.delete(requestId);

      const maxBytes = resolveMaxAssetSizeBytes(this.scrapeConfig);
      const encodedLen = Number(params.encodedDataLength || 0);
      if (encodedLen > maxBytes) return;

      void tab.cdp
        .send<{ body?: string; base64Encoded?: boolean }>('Network.getResponseBody', { requestId })
        .then((bodyRes) => {
          if (typeof bodyRes.body !== 'string') return;
          const buf = bodyRes.base64Encoded
            ? Buffer.from(bodyRes.body, 'base64')
            : Buffer.from(bodyRes.body, 'utf8');
          if (buf.length === 0 || buf.length > maxBytes) return;
          this.emit('scraped-asset', {
            url: candidate.url,
            pageUrl: candidate.pageUrl,
            mimeType: candidate.mimeType,
            cdpResourceType: candidate.cdpResourceType,
            data: buf,
            source: 'cdp-network',
            status: candidate.status,
          });
        })
        .catch(() => {
          // Body may already be evicted or unavailable for redirects/no-content responses
        });
    });

    cdp.on('Network.webSocketCreated', (params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      const url = String(params.url || '');
      if (requestId && url) {
        const createdAt = new Date().toISOString();
        tab.wsUrls.set(requestId, { url, createdAt, frameCount: 0 });
        this.emit('ws-connection', {
          id: requestId,
          url,
          status: 'open',
          createdAt,
          frameCount: 0,
        } satisfies WebSocketConnectionInfo);
      }
    });

    const emitWsFrame = (direction: 'sent' | 'received', params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      const frame = params.response as { opcode?: number; payloadData?: string } | undefined;
      const meta = tab.wsUrls.get(requestId);
      const url = meta?.url || tab.url;
      if (meta) {
        meta.frameCount += 1;
        this.emit('ws-connection', {
          id: requestId,
          url: meta.url,
          status: 'open',
          createdAt: meta.createdAt,
          frameCount: meta.frameCount,
        } satisfies WebSocketConnectionInfo);
      }
      const opcode = typeof frame?.opcode === 'number' ? frame.opcode : 1;
      const isBinary = opcode === 2;
      const rawData = String(frame?.payloadData || '');
      const byteLength = isBinary
        ? Buffer.from(rawData, 'base64').length
        : Buffer.byteLength(rawData, 'utf8');
      const timestamp = new Date().toISOString();

      this.emit('ws-frame', {
        id: `wsf-${++cdpLogSeq}`,
        connectionId: requestId || 'ws-default',
        timestamp,
        direction,
        url,
        opcode,
        format: isBinary ? 'binary' : 'text',
        ...(isBinary
          ? { payloadBase64: rawData.slice(0, 65536) }
          : { payloadText: rawData.slice(0, 65536) }),
        byteLength,
      } satisfies WebSocketFrameEntry);

      this.emit('messaging', {
        id: `ws-${cdpLogSeq}`,
        timestamp,
        transport: 'websocket',
        direction,
        url,
        opcode: isBinary ? 'binary(2)' : String(opcode),
        payload: isBinary ? `[Binary ${byteLength} bytes] base64:${rawData.slice(0, 240)}` : rawData.slice(0, 1000),
      } satisfies MessagingRecord);
    };

    cdp.on('Network.webSocketFrameSent', (params: Record<string, unknown>) => {
      emitWsFrame('sent', params);
    });

    cdp.on('Network.webSocketFrameReceived', (params: Record<string, unknown>) => {
      emitWsFrame('received', params);
    });

    cdp.on('Network.webSocketClosed', (params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      const meta = tab.wsUrls.get(requestId);
      if (meta) {
        this.emit('ws-connection', {
          id: requestId,
          url: meta.url,
          status: 'closed',
          createdAt: meta.createdAt,
          closedAt: new Date().toISOString(),
          frameCount: meta.frameCount,
        } satisfies WebSocketConnectionInfo);
        tab.wsUrls.delete(requestId);
      }
    });

    // Script compilation / generation / build detection via V8 Debugger.scriptParsed
    cdp.on('Debugger.scriptParsed', (params: Record<string, unknown>) => {
      if (!this.scriptMonitorConfig.enabled) return;
      const scriptUrl = String(params.url || '');
      if (scriptUrl.startsWith('chrome-extension://') || scriptUrl.startsWith('devtools://')) return;
      const lengthBytes = Number(params.length || 0);
      const scriptLanguage = String(params.scriptLanguage || 'JavaScript') === 'WebAssembly' ? 'WebAssembly' : 'JavaScript';
      const sourceMapUrl = typeof params.sourceMapURL === 'string' && params.sourceMapURL ? params.sourceMapURL : undefined;
      const hash = typeof params.hash === 'string' ? params.hash.slice(0, 16) : undefined;
      const isModule = Boolean(params.isModule);

      // Ignore tiny telemetry wrappers injected by PrismQA itself
      if (!scriptUrl && lengthBytes > 3000 && Number(params.startLine || 0) === 0) {
        return;
      }

      let kind: ScriptCompilationEvent['kind'] = 'inline-script';
      if (scriptLanguage === 'WebAssembly') {
        kind = 'wasm';
      } else if (sourceMapUrl) {
        kind = 'bundler-sourcemap';
      } else if (scriptUrl.startsWith('blob:')) {
        kind = 'worker-blob';
      } else if (scriptUrl && scriptUrl !== tab.url) {
        kind = 'external-script';
      }

      const blocked = shouldBlockScriptUrl(scriptUrl, this.scriptMonitorConfig);

      this.emit('script-event', {
        id: `dbg-${++cdpLogSeq}`,
        timestamp: new Date().toISOString(),
        url: scriptUrl || tab.url,
        kind,
        language: scriptLanguage,
        lengthBytes,
        blocked,
        sourceMapUrl,
        hash,
        snippet: `${isModule ? 'ES Module' : 'Classic'} parsed at line ${Number(params.startLine || 0)}`,
      } satisfies ScriptCompilationEvent);
    });

    // External Script URL Blocking & Request Interceptor via CDP Fetch interception
    cdp.on('Fetch.requestPaused', async (params: Record<string, unknown>) => {
      const requestId = String(params.requestId || '');
      const req = params.request as {
        url?: string;
        method?: string;
        headers?: Record<string, string>;
        postData?: string;
      } | undefined;
      const reqUrl = String(req?.url || '');
      const reqMethod = String(req?.method || 'GET').toUpperCase();
      const resourceType = String(params.resourceType || '');

      try {
        if (
          this.scriptMonitorConfig.enabled &&
          (resourceType === 'Script' || shouldBlockScriptUrl(reqUrl, this.scriptMonitorConfig)) &&
          shouldBlockScriptUrl(reqUrl, this.scriptMonitorConfig)
        ) {
          this.emit('script-event', {
            id: `blk-${++cdpLogSeq}`,
            timestamp: new Date().toISOString(),
            url: reqUrl,
            kind: 'external-script',
            language: 'JavaScript',
            lengthBytes: 0,
            blocked: true,
            snippet: 'Blocked external script network fetch before V8 compilation',
          } satisfies ScriptCompilationEvent);
          await cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
          return;
        }

        const oauthOutcome = injectOAuthTokenHeader(reqUrl, req?.headers || {}, this.oauthTokens);
        const headerOutcome = applyProxyHeaderRules(reqUrl, oauthOutcome.headers, this.proxyHeaderRules);
        const effectiveHeaders = headerOutcome.headers;

        // Evaluate enabled Mock Rules (works cleanly for both loopback HTTP and HTTPS targets)
        const matchedMock = matchMockRule(reqUrl, reqMethod, this.mockRules);
        if (matchedMock) {
          const mockStart = Date.now();
          const delayMs = clampMockDelayMs(matchedMock.delayMs);
          if (delayMs > 0) {
            await new Promise((r) => setTimeout(r, delayMs));
          }
          const statusCode = clampMockStatusCode(matchedMock.statusCode);
          const headersMap = normalizeMockResponseHeaders(matchedMock.responseHeaders);
          const responseHeaders = Object.entries(headersMap).map(([name, value]) => ({ name, value }));
          const bodyStr = matchedMock.responseBody ?? '';
          const bodyBase64 = Buffer.from(bodyStr, 'utf8').toString('base64');

          const networkId = typeof params.networkId === 'string' ? params.networkId : '';
          let parsedMockUrl: URL | null = null;
          try {
            parsedMockUrl = new URL(reqUrl);
          } catch {
            parsedMockUrl = null;
          }

          if (parsedMockUrl?.protocol === 'https:' && networkId) {
            tab.mockedNetworkOverrides.set(networkId, {
              ruleName: matchedMock.name,
              bodySnippet: bodyStr.slice(0, 4000),
            });
          } else if (parsedMockUrl) {
            this.emit('cdp-network', {
              id: `mock-${++cdpLogSeq}`,
              timestamp: new Date().toISOString(),
              method: reqMethod,
              url: parsedMockUrl.toString(),
              host: parsedMockUrl.host,
              path: parsedMockUrl.pathname + parsedMockUrl.search,
              status: statusCode,
              statusText: getStatusTextForCode(statusCode),
              type: resourceType === 'XHR' || resourceType === 'Fetch' ? 'xhr' : 'document',
              source: 'cdp',
              route: `Mock Rule · ${matchedMock.name}`,
              durationMs: Date.now() - mockStart,
              sizeBytes: Buffer.byteLength(bodyStr, 'utf8'),
              requestHeaders: redactAuthorizationHeaders(effectiveHeaders),
              responseHeaders: headersMap,
              requestBody: typeof req?.postData === 'string' ? req.postData.slice(0, 2000) : undefined,
              responseBodySnippet: bodyStr.slice(0, 4000),
              pluginTags: [
                ...headerOutcome.matchedRules.map((r) => `Hdr:${r.name}`),
                `Mock:${matchedMock.name}`,
              ],
            } satisfies NetworkLogEntry);
          }

          await cdp.send('Fetch.fulfillRequest', {
            requestId,
            responseCode: statusCode,
            responseHeaders,
            body: bodyBase64,
          });
          return;
        }

        if (this.interceptor.shouldPause(reqUrl, reqMethod, resourceType)) {
          const item: InterceptedRequest = {
            requestId,
            tabId: tab.id,
            timestamp: new Date().toISOString(),
            method: reqMethod,
            url: reqUrl,
            resourceType,
            headers: effectiveHeaders,
            postData: typeof req?.postData === 'string' ? req.postData : undefined,
          };
          await this.interceptor.pauseRequest(item, cdp);
          return;
        }

        if (oauthOutcome.matchedToken || headerOutcome.matchedRules.length > 0) {
          await cdp.send('Fetch.continueRequest', {
            requestId,
            headers: Object.entries(effectiveHeaders)
              .filter(([k]) => k.trim().length > 0)
              .map(([name, value]) => ({ name, value: String(value) })),
          });
          return;
        }

        await cdp.send('Fetch.continueRequest', { requestId });
      } catch {
        // Ignore if request/tab already closed
      }
    });
  }

  private async detectCookieMutations(currentUrl: string): Promise<void> {
    if (!this.scrapeConfig.enabled || !this.scrapeConfig.captureStorageChanges) return;
    try {
      const cookies = await this.getCookies();
      const nextMap = new Map<string, string>();
      for (const c of cookies) {
        const k = `${c.domain}|${c.path}|${c.name}`;
        nextMap.set(k, c.value);
        const prevVal = this.lastCookieMap.get(k);
        if (prevVal === undefined || prevVal !== c.value) {
          this.emit('storage-change', {
            id: `ck-${++cdpLogSeq}`,
            timestamp: new Date().toISOString(),
            storageType: 'cookie',
            operation: 'set',
            url: currentUrl,
            key: c.name,
            oldValue: prevVal,
            newValue: c.value,
            detail: `domain=${c.domain} path=${c.path}`,
          } satisfies StorageChangeRecord);
        }
      }
      for (const [k, prevVal] of this.lastCookieMap.entries()) {
        if (!nextMap.has(k)) {
          const [, , name] = k.split('|');
          this.emit('storage-change', {
            id: `ck-${++cdpLogSeq}`,
            timestamp: new Date().toISOString(),
            storageType: 'cookie',
            operation: 'remove',
            url: currentUrl,
            key: name || k,
            oldValue: prevVal,
          } satisfies StorageChangeRecord);
        }
      }
      this.lastCookieMap = nextMap;
    } catch {
      // Ignore
    }
  }

  private async startScreencast(): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    try {
      await active.cdp.send('Page.stopScreencast');
    } catch {
      // Ignore
    }
    await active.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 78,
      maxWidth: this.activeProfile.viewportWidth,
      maxHeight: this.activeProfile.viewportHeight,
    });
  }

  public async captureSingleFrameFallback(): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    try {
      const res = await active.cdp.send<{ data?: string }>('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 78,
      });
      if (res?.data) {
        this.lastFrameBase64 = res.data;
        this.emit('frame', {
          data: res.data,
          width: this.activeProfile.viewportWidth,
          height: this.activeProfile.viewportHeight,
        });
      }
    } catch {
      // Ignore
    }
  }

  private async applySettingsToTab(tab: TabSession): Promise<void> {
    const profile = this.activeProfile;
    const plugins = this.activePlugins;

    await tab.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: profile.viewportWidth,
      height: profile.viewportHeight,
      deviceScaleFactor: 1,
      mobile: profile.viewportWidth <= 480,
    });

    await tab.cdp.send('Emulation.setUserAgentOverride', {
      userAgent: profile.userAgent,
      platform: profile.fingerprint.platform,
      acceptLanguage: profile.fingerprint.languages.join(','),
    });

    try {
      await tab.cdp.send('Emulation.setTimezoneOverride', {
        timezoneId: profile.fingerprint.timezone || 'UTC',
      });
    } catch {
      // Ignore duplicate timezone
    }

    await tab.cdp.send('Network.setExtraHTTPHeaders', {
      headers: buildProfileExtraHeaders(profile),
    });

    try {
      await tab.cdp.send('Emulation.setCPUThrottlingRate', {
        rate: clampCpuThrottleRate(profile.throttling?.cpuRate),
      });
    } catch {
      // Ignore if CPU throttling unsupported in older target
    }

    const netConditions = resolveCdpNetworkConditions(profile.throttling, profile.offlineMode);
    await tab.cdp.send('Network.emulateNetworkConditions', netConditions);

    // Update privacy + plugin init script
    if (tab.privacyInitScriptId) {
      try {
        await tab.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.privacyInitScriptId });
      } catch {
        // Ignore
      }
    }
    const privacyScript = buildPrivacyInitScript(profile, plugins);
    const addedPrivacy = await tab.cdp.send<{ identifier?: string }>('Page.addScriptToEvaluateOnNewDocument', {
      source: privacyScript,
    });
    tab.privacyInitScriptId = addedPrivacy?.identifier || null;

    // Update runtime telemetry + script guard init script
    if (tab.telemetryScriptId) {
      try {
        await tab.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.telemetryScriptId });
      } catch {
        // Ignore
      }
    }
    const telemetryScript = buildRuntimeTelemetryScript(this.scrapeConfig, this.scriptMonitorConfig);
    const addedTelemetry = await tab.cdp.send<{ identifier?: string }>('Page.addScriptToEvaluateOnNewDocument', {
      source: telemetryScript,
    });
    tab.telemetryScriptId = addedTelemetry?.identifier || null;

    // Update Chromium extensions init script
    if (tab.extensionScriptId) {
      try {
        await tab.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.extensionScriptId });
      } catch {
        // Ignore
      }
      tab.extensionScriptId = null;
    }
    const extScript = buildExtensionInitScripts(this.extensions);
    if (extScript) {
      const addedExt = await tab.cdp.send<{ identifier?: string }>('Page.addScriptToEvaluateOnNewDocument', {
        source: extScript,
      });
      tab.extensionScriptId = addedExt?.identifier || null;
    }

    // Enable or disable CDP Fetch for Request Interceptor, Mock Rules, OAuth Vault, Persistent Headers, or Script URL blocking
    const hasActiveOAuth = this.oauthTokens.some((t) => t.enabled && t.accessToken.trim().length > 0);
    const hasActiveMock = this.mockRules.some((r) => r.enabled && r.urlPattern.trim().length > 0);
    const hasActiveProxyHeaders = this.proxyHeaderRules.some((r) => r.enabled && r.name.trim().length > 0);
    try {
      if (this.interceptor.isEnabled() || hasActiveOAuth || hasActiveMock || hasActiveProxyHeaders) {
        await tab.cdp.send('Fetch.enable', {
          patterns: [{ urlPattern: '*', requestStage: 'Request' }],
        });
      } else if (this.scriptMonitorConfig.enabled && this.scriptMonitorConfig.blockedUrlPatterns.length > 0) {
        await tab.cdp.send('Fetch.enable', {
          patterns: [{ urlPattern: '*', requestStage: 'Request', resourceType: 'Script' }],
        });
      } else {
        await tab.cdp.send('Fetch.disable');
      }
    } catch {
      // Ignore if Fetch wasn't enabled
    }

    // Keep CDP Network response body buffer large enough for the user's configured max-per-asset MB limit
    try {
      const configuredMaxBytes = resolveMaxAssetSizeBytes(this.scrapeConfig);
      const maxResourceBufferSize = Math.min(256 * 1024 * 1024, Math.max(10 * 1024 * 1024, configuredMaxBytes));
      const maxTotalBufferSize = Math.min(512 * 1024 * 1024, Math.max(50 * 1024 * 1024, maxResourceBufferSize * 2));
      await tab.cdp.send('Network.enable', {
        maxResourceBufferSize,
        maxTotalBufferSize,
      });
    } catch {
      // Ignore if tab is closing
    }
  }

  public async setThrottling(throttling: ThrottlingConfig): Promise<void> {
    this.activeProfile = {
      ...this.activeProfile,
      throttling,
      offlineMode: throttling.networkPreset === 'offline',
    };
    const netConditions = resolveCdpNetworkConditions(throttling, this.activeProfile.offlineMode);
    const cpuRate = clampCpuThrottleRate(throttling.cpuRate);
    for (const tab of this.tabs) {
      try {
        await tab.cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
        await tab.cdp.send('Network.emulateNetworkConditions', netConditions);
      } catch {
        // Ignore tab closing race
      }
    }
  }

  public async applyProfileSettings(profile: BrowserProfile, plugins: PluginDefinition[]): Promise<void> {
    this.activeProfile = profile;
    this.activePlugins = plugins;
    for (const tab of this.tabs) {
      await this.applySettingsToTab(tab);
    }
    await this.startScreencast();
  }

  public async updateRuntimePolicies(options: {
    scrapeConfig?: ScrapeConfig;
    scriptMonitorConfig?: ScriptMonitorConfig;
    interceptorConfig?: RequestInterceptorConfig;
    oauthTokens?: OAuthTokenEntry[];
    mockRules?: MockRule[];
    proxyHeaderRules?: ProxyHeaderRule[];
    extensions?: ChromiumExtension[];
  }): Promise<void> {
    if (options.scrapeConfig) this.scrapeConfig = options.scrapeConfig;
    if (options.scriptMonitorConfig) this.scriptMonitorConfig = options.scriptMonitorConfig;
    if (options.interceptorConfig) {
      await this.interceptor.updateConfig(options.interceptorConfig);
    }
    if (options.oauthTokens) this.oauthTokens = options.oauthTokens;
    if (options.mockRules) this.mockRules = options.mockRules;
    if (options.proxyHeaderRules) this.proxyHeaderRules = options.proxyHeaderRules;
    if (options.extensions) this.extensions = options.extensions;
    for (const tab of this.tabs) {
      await this.applySettingsToTab(tab);
    }
  }

  public async collectStorageSnapshot(): Promise<{
    url: string;
    cookies: CookieItem[];
    localStorage: Record<string, string>;
    sessionStorage: Record<string, string>;
    indexedDB: string[];
    cacheStorage: string[];
    serviceWorkers: string[];
  }> {
    const active = this.getActiveTab();
    const cookies = await this.getCookies();
    if (!active) {
      return {
        url: 'about:blank',
        cookies,
        localStorage: {},
        sessionStorage: {},
        indexedDB: [],
        cacheStorage: [],
        serviceWorkers: [],
      };
    }

    let evaluated = {
      localStorage: {} as Record<string, string>,
      sessionStorage: {} as Record<string, string>,
      indexedDB: [] as string[],
      cacheStorage: [] as string[],
      serviceWorkers: [] as string[],
    };

    try {
      const res = await active.cdp.send<{
        result?: {
          value?: typeof evaluated;
        };
      }>('Runtime.evaluate', {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          const localStorageObj = {};
          const sessionStorageObj = {};
          try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k) localStorageObj[k] = localStorage.getItem(k) || ''; } } catch (_) {}
          try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k) sessionStorageObj[k] = sessionStorage.getItem(k) || ''; } } catch (_) {}
          let idbNames = [];
          try {
            if (indexedDB && indexedDB.databases) {
              const dbs = await indexedDB.databases();
              idbNames = dbs.map(d => (d.name || 'unnamed') + ' (v' + (d.version || 1) + ')');
            }
          } catch (_) {}
          let cacheNames = [];
          try {
            if (window.caches && caches.keys) {
              cacheNames = await caches.keys();
            }
          } catch (_) {}
          let swScopes = [];
          try {
            if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
              const regs = await navigator.serviceWorker.getRegistrations();
              swScopes = regs.map(r => (r.active && r.active.scriptURL) || r.scope || 'registered');
            }
          } catch (_) {}
          return {
            localStorage: localStorageObj,
            sessionStorage: sessionStorageObj,
            indexedDB: idbNames,
            cacheStorage: cacheNames,
            serviceWorkers: swScopes,
          };
        })()`,
      });
      if (res.result?.value) {
        evaluated = res.result.value;
      }
    } catch {
      // Ignore cross-origin / about:blank
    }

    return {
      url: active.url,
      cookies,
      ...evaluated,
    };
  }

  public async collectPageAssetsAndResources(): Promise<{
    pageUrl: string;
    assets: Array<{
      url: string;
      pageUrl: string;
      mimeType: string;
      cdpResourceType?: string;
      data: Buffer;
      source: 'cdp-resource-tree' | 'dom-inline' | 'dom-snapshot';
      suggestedName?: string;
    }>;
  }> {
    const active = this.getActiveTab();
    if (!active) {
      return { pageUrl: 'about:blank', assets: [] };
    }

    const pageUrl = active.url || 'about:blank';
    const maxBytes = resolveMaxAssetSizeBytes(this.scrapeConfig);
    const maxSvgDomChars = Math.min(maxBytes, 20 * 1024 * 1024);
    const maxDataUriChars = Math.min(Math.ceil(maxBytes * 1.4), 30 * 1024 * 1024);
    const collected: Array<{
      url: string;
      pageUrl: string;
      mimeType: string;
      cdpResourceType?: string;
      data: Buffer;
      source: 'cdp-resource-tree' | 'dom-inline' | 'dom-snapshot';
      suggestedName?: string;
    }> = [];

    // 1. Collect loaded browser resources via CDP Page.getResourceTree + Page.getResourceContent
    try {
      interface CdpFrameTree {
        frame: { id: string; url: string };
        resources?: Array<{ url: string; type?: string; mimeType?: string; contentSize?: number }>;
        childFrames?: CdpFrameTree[];
      }
      const treeRes = await active.cdp.send<{ frameTree?: CdpFrameTree }>('Page.getResourceTree');
      const resourceTargets: Array<{ frameId: string; url: string; type: string; mimeType: string }> = [];

      const walk = (node?: CdpFrameTree) => {
        if (!node) return;
        if (node.frame?.id && node.frame.url && !node.frame.url.startsWith('about:')) {
          resourceTargets.push({
            frameId: node.frame.id,
            url: node.frame.url,
            type: 'Document',
            mimeType: 'text/html',
          });
        }
        for (const r of node.resources || []) {
          if (!r.url || r.url.startsWith('about:')) continue;
          if (typeof r.contentSize === 'number' && r.contentSize > maxBytes) continue;
          resourceTargets.push({
            frameId: node.frame.id,
            url: r.url,
            type: r.type || 'Other',
            mimeType: r.mimeType || 'application/octet-stream',
          });
        }
        for (const child of node.childFrames || []) {
          walk(child);
        }
      };

      walk(treeRes.frameTree);

      const seenResourceUrls = new Set<string>();
      for (const item of resourceTargets.slice(0, 120)) {
        if (seenResourceUrls.has(item.url)) continue;
        seenResourceUrls.add(item.url);
        try {
          const contentRes = await active.cdp.send<{ content?: string; base64Encoded?: boolean }>(
            'Page.getResourceContent',
            { frameId: item.frameId, url: item.url },
          );
          if (typeof contentRes.content !== 'string') continue;
          const data = contentRes.base64Encoded
            ? Buffer.from(contentRes.content, 'base64')
            : Buffer.from(contentRes.content, 'utf8');
          if (data.length === 0 || data.length > maxBytes) continue;
          collected.push({
            url: item.url,
            pageUrl,
            mimeType: item.mimeType,
            cdpResourceType: item.type,
            data,
            source: 'cdp-resource-tree',
          });
        } catch {
          // Some resources may not have cached content in the renderer
        }
      }
    } catch {
      // Ignore CDP resource tree errors on restricted pages
    }

    // 2. Capture live rendered DOM HTML + inline stylesheets, scripts, SVGs, and embedded data-URI images
    try {
      const domRes = await active.cdp.send<{
        result?: {
          value?: {
            pageUrl: string;
            html: string;
            inlineStyles: string[];
            inlineScripts: string[];
            inlineSvgs: string[];
            dataUriImages: Array<{ src: string; alt?: string }>;
          };
        };
      }>('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const html = document.documentElement ? '<!doctype html>\\n' + document.documentElement.outerHTML : '';
          const inlineStyles = Array.from(document.querySelectorAll('style'))
            .map((el) => (el.textContent || '').trim())
            .filter((s) => s.length > 0)
            .slice(0, 20);
          const inlineScripts = Array.from(document.querySelectorAll('script:not([src])'))
            .map((el) => (el.textContent || '').trim())
            .filter((s) => s.length > 0)
            .slice(0, 20);
          const inlineSvgs = Array.from(document.querySelectorAll('svg'))
            .map((el) => el.outerHTML || '')
            .filter((s) => s.length > 0 && s.length <= ${maxSvgDomChars})
            .slice(0, 25);
          const dataUriImages = Array.from(document.querySelectorAll('img[src^="data:image/"]'))
            .map((el) => ({ src: el.getAttribute('src') || '', alt: el.getAttribute('alt') || '' }))
            .filter((i) => i.src.length > 24 && i.src.length <= ${maxDataUriChars})
            .slice(0, 20);
          return { pageUrl: window.location.href, html, inlineStyles, inlineScripts, inlineSvgs, dataUriImages };
        })()`,
      });

      const val = domRes.result?.value;
      if (val) {
        if (val.html) {
          const htmlBuf = Buffer.from(val.html, 'utf8');
          if (htmlBuf.length <= maxBytes) {
            collected.push({
              url: `${val.pageUrl || pageUrl}#rendered-dom`,
              pageUrl: val.pageUrl || pageUrl,
              mimeType: 'text/html',
              cdpResourceType: 'Document',
              data: htmlBuf,
              source: 'dom-snapshot',
              suggestedName: 'rendered-dom.html',
            });
          }
        }
        val.inlineStyles.forEach((css, idx) => {
          const buf = Buffer.from(css, 'utf8');
          if (buf.length > 0 && buf.length <= maxBytes) {
            collected.push({
              url: `${val.pageUrl || pageUrl}#inline-style-${idx + 1}`,
              pageUrl: val.pageUrl || pageUrl,
              mimeType: 'text/css',
              cdpResourceType: 'Stylesheet',
              data: buf,
              source: 'dom-inline',
              suggestedName: `inline-style-${idx + 1}.css`,
            });
          }
        });
        val.inlineScripts.forEach((js, idx) => {
          const buf = Buffer.from(js, 'utf8');
          if (buf.length > 0 && buf.length <= maxBytes) {
            collected.push({
              url: `${val.pageUrl || pageUrl}#inline-script-${idx + 1}`,
              pageUrl: val.pageUrl || pageUrl,
              mimeType: 'application/javascript',
              cdpResourceType: 'Script',
              data: buf,
              source: 'dom-inline',
              suggestedName: `inline-script-${idx + 1}.js`,
            });
          }
        });
        val.inlineSvgs.forEach((svg, idx) => {
          const buf = Buffer.from(svg, 'utf8');
          if (buf.length > 0 && buf.length <= maxBytes) {
            collected.push({
              url: `${val.pageUrl || pageUrl}#inline-svg-${idx + 1}`,
              pageUrl: val.pageUrl || pageUrl,
              mimeType: 'image/svg+xml',
              cdpResourceType: 'Image',
              data: buf,
              source: 'dom-inline',
              suggestedName: `inline-svg-${idx + 1}.svg`,
            });
          }
        });
        val.dataUriImages.forEach((img, idx) => {
          const match = img.src.match(/^data:(image\/[a-zA-Z0-9.+-]+)(;base64)?,(.*)$/s);
          if (!match) return;
          const mime = match[1].toLowerCase();
          const isB64 = Boolean(match[2]);
          const payload = match[3];
          try {
            const buf = isB64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
            if (buf.length > 0 && buf.length <= maxBytes) {
              collected.push({
                url: `${val.pageUrl || pageUrl}#data-image-${idx + 1}`,
                pageUrl: val.pageUrl || pageUrl,
                mimeType: mime,
                cdpResourceType: 'Image',
                data: buf,
                source: 'dom-inline',
              });
            }
          } catch {
            // Skip malformed data URI
          }
        });
      }
    } catch {
      // Ignore DOM evaluation errors on restricted pages
    }

    return { pageUrl, assets: collected };
  }

  public async navigate(rawUrl: string): Promise<string> {
    const check = normalizeNavigationUrl(rawUrl, this.localOrigin);
    if (!check.valid || !check.normalizedUrl) {
      throw new Error(check.error || 'Invalid URL');
    }
    const active = this.getActiveTab();
    if (!active) {
      await this.launch(this.activeProfile, this.activePlugins, check.normalizedUrl);
      return check.normalizedUrl;
    }
    await active.cdp.send('Page.navigate', { url: check.normalizedUrl });
    active.url = check.normalizedUrl;
    this.emitTabsChanged();
    if (this.isMacroRecording) {
      this.emit('macro-step-recorded', {
        id: `rec-${Date.now()}`,
        action: 'goto',
        value: rawUrl,
        description: `Navigate to ${rawUrl}`,
        enabled: true,
      } satisfies MacroStep);
    }
    return check.normalizedUrl;
  }

  public async reload(): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    await active.cdp.send('Page.reload', { ignoreCache: true });
  }

  public async goBack(): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    const hist = await active.cdp.send<{ currentIndex: number; entries: Array<{ id: number }> }>(
      'Page.getNavigationHistory',
    );
    const prevEntry = hist.currentIndex > 0 ? hist.entries[hist.currentIndex - 1] : undefined;
    if (prevEntry) {
      await active.cdp.send('Page.navigateToHistoryEntry', { entryId: prevEntry.id });
    }
  }

  public async goForward(): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    const hist = await active.cdp.send<{ currentIndex: number; entries: Array<{ id: number }> }>(
      'Page.getNavigationHistory',
    );
    const nextEntry = hist.currentIndex < hist.entries.length - 1 ? hist.entries[hist.currentIndex + 1] : undefined;
    if (nextEntry) {
      await active.cdp.send('Page.navigateToHistoryEntry', { entryId: nextEntry.id });
    }
  }

  public async dispatchMouse(payload: {
    type: 'mouseMoved' | 'mousePressed' | 'mouseReleased' | 'mouseWheel';
    x: number;
    y: number;
    button?: 'left' | 'right' | 'middle';
    clickCount?: number;
    deltaX?: number;
    deltaY?: number;
  }): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    await active.cdp.send('Input.dispatchMouseEvent', {
      type: payload.type,
      x: Math.round(payload.x),
      y: Math.round(payload.y),
      button: payload.button || 'left',
      clickCount: payload.clickCount || (payload.type === 'mousePressed' || payload.type === 'mouseReleased' ? 1 : 0),
      deltaX: payload.deltaX || 0,
      deltaY: payload.deltaY || 0,
    });
    if (payload.type === 'mouseReleased' || payload.type === 'mouseWheel') {
      setTimeout(() => void this.captureSingleFrameFallback(), 120);
    }
  }

  public async dispatchKey(payload: {
    type: 'keyDown' | 'keyUp' | 'char';
    key: string;
    code?: string;
    text?: string;
  }): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    await active.cdp.send('Input.dispatchKeyEvent', {
      type: payload.type,
      key: payload.key,
      code: payload.code,
      text: payload.text,
    });
    if (payload.type === 'keyUp') {
      setTimeout(() => void this.captureSingleFrameFallback(), 80);
    }
  }

  public async setMacroRecording(enabled: boolean): Promise<void> {
    this.isMacroRecording = enabled;
    for (const tab of this.tabs) {
      await this.syncRecordingFlag(tab);
    }
  }

  private async syncRecordingFlag(tab?: TabSession): Promise<void> {
    const target = tab || this.getActiveTab();
    if (!target) return;
    try {
      await target.cdp.send('Runtime.evaluate', {
        expression: `window.__PRISM_RECORDING__ = ${this.isMacroRecording ? 'true' : 'false'};`,
      });
    } catch {
      // Ignore
    }
  }

  public async getCookies(): Promise<CookieItem[]> {
    const active = this.getActiveTab();
    if (!active) return [];
    const res = await active.cdp.send<{ cookies?: CookieItem[] }>('Network.getAllCookies');
    return res.cookies || [];
  }

  public async setCookie(cookie: CookieItem): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    const baseUrl = active.url.startsWith('http') ? active.url : this.localOrigin;
    const targetDomain = cookie.domain || new URL(baseUrl).hostname;
    await active.cdp.send('Network.setCookie', {
      name: cookie.name,
      value: cookie.value,
      domain: targetDomain,
      path: cookie.path || '/',
      httpOnly: Boolean(cookie.httpOnly),
      secure: Boolean(cookie.secure),
      sameSite: cookie.sameSite || 'Lax',
      url: baseUrl,
    });
  }

  public async deleteCookie(name: string, domain: string, pathVal = '/'): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    await active.cdp.send('Network.deleteCookies', { name, domain, path: pathVal });
  }

  public async clearAllCookies(): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    await active.cdp.send('Network.clearBrowserCookies');
  }

  public async captureSessionSnapshot(): Promise<SavedSessionState> {
    const active = this.getActiveTab();
    const cookies = await this.getCookies();
    let localStorageData: Record<string, string> = {};
    let sessionStorageData: Record<string, string> = {};
    if (active) {
      try {
        const res = await active.cdp.send<{ result?: { value?: { local: Record<string, string>; session: Record<string, string> } } }>(
          'Runtime.evaluate',
          {
            expression: `(() => {
              const local = {}; const session = {};
              try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k) local[k] = localStorage.getItem(k) || ''; } } catch(_) {}
              try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k) session[k] = sessionStorage.getItem(k) || ''; } } catch(_) {}
              return { local, session };
            })()`,
            returnByValue: true,
          },
        );
        localStorageData = res.result?.value?.local || {};
        sessionStorageData = res.result?.value?.session || {};
      } catch {
        // Ignore
      }
    }
    return {
      savedAt: new Date().toISOString(),
      url: active?.url || 'about:blank',
      cookies,
      localStorage: localStorageData,
      sessionStorage: sessionStorageData,
    };
  }

  public async restoreSessionSnapshot(snapshot: SavedSessionState): Promise<void> {
    const active = this.getActiveTab();
    if (!active) return;
    await this.clearAllCookies();
    for (const c of snapshot.cookies || []) {
      try {
        await this.setCookie(c);
      } catch {
        // Skip invalid cookie
      }
    }
    if (active.sessionRestoreScriptId) {
      try {
        await active.cdp.send('Page.removeScriptToEvaluateOnNewDocument', {
          identifier: active.sessionRestoreScriptId,
        });
      } catch {
        // Ignore
      }
      active.sessionRestoreScriptId = null;
    }
    if (Object.keys(snapshot.localStorage || {}).length > 0 || Object.keys(snapshot.sessionStorage || {}).length > 0) {
      const payload = JSON.stringify({
        local: snapshot.localStorage || {},
        session: snapshot.sessionStorage || {},
      });
      const added = await active.cdp.send<{ identifier?: string }>('Page.addScriptToEvaluateOnNewDocument', {
        source: `(() => {
          try {
            const data = ${payload};
            for (const [k, v] of Object.entries(data.local)) localStorage.setItem(k, String(v));
            for (const [k, v] of Object.entries(data.session)) sessionStorage.setItem(k, String(v));
          } catch (_) {}
        })();`,
      });
      active.sessionRestoreScriptId = added?.identifier || null;
    }
  }

  public resumeChallenge(): void {
    if (this.challengeResolver) {
      const resolver = this.challengeResolver;
      this.challengeResolver = null;
      resolver(true);
    }
  }

  public stopAutomation(): void {
    this.abortAutomation = true;
    if (this.challengeResolver) {
      const resolver = this.challengeResolver;
      this.challengeResolver = null;
      resolver(false);
    }
  }

  public async runAutomationSteps(steps: MacroStep[]): Promise<{ ok: boolean; completed: number; message: string }> {
    const active = this.getActiveTab();
    if (!active) {
      return { ok: false, completed: 0, message: 'Chromium is not running.' };
    }
    if (this.isAutomationRunning) {
      return { ok: false, completed: 0, message: 'An automation run is already in progress.' };
    }

    this.isAutomationRunning = true;
    this.abortAutomation = false;
    let completed = 0;

    const logMacro = (level: ConsoleLogEntry['level'], message: string) => {
      this.emit('console', {
        id: `mac-${++cdpLogSeq}`,
        timestamp: new Date().toISOString(),
        level,
        source: 'macro',
        message,
      } satisfies ConsoleLogEntry);
    };

    try {
      for (const step of steps) {
        if (!step.enabled) continue;
        if (this.abortAutomation) {
          logMacro('warn', 'Automation run aborted by user.');
          return { ok: false, completed, message: 'Aborted' };
        }

        const tab = this.getActiveTab();
        if (!tab) throw new Error('Active tab closed during automation.');

        this.emit('automation-step', { stepId: step.id, status: 'running', description: step.description });
        logMacro('info', `Executing: ${step.description}`);

        if (step.action === 'goto' && step.value) {
          await this.navigate(step.value);
          await new Promise((r) => setTimeout(r, 750));
        } else if (step.action === 'wait') {
          await new Promise((r) => setTimeout(r, Math.min(10000, Math.max(50, Number(step.value) || 300))));
        } else if (step.action === 'click' && step.selector) {
          const ok = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
            expression: `(() => {
              const el = document.querySelector(${JSON.stringify(step.selector)});
              if (!el) return false;
              el.scrollIntoView({ block: 'center' });
              el.click();
              return true;
            })()`,
            returnByValue: true,
          });
          if (!ok.result?.value) {
            throw new Error(`Element not found for click: ${step.selector}`);
          }
          await new Promise((r) => setTimeout(r, 250));
        } else if (step.action === 'fill' && step.selector) {
          const ok = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
            expression: `(() => {
              const el = document.querySelector(${JSON.stringify(step.selector)});
              if (!el) return false;
              el.focus();
              el.value = ${JSON.stringify(step.value || '')};
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return true;
            })()`,
            returnByValue: true,
          });
          if (!ok.result?.value) {
            throw new Error(`Input not found for fill: ${step.selector}`);
          }
          await new Promise((r) => setTimeout(r, 150));
        } else if (step.action === 'press') {
          await this.dispatchKey({ type: 'keyDown', key: step.value || 'Enter' });
          await this.dispatchKey({ type: 'keyUp', key: step.value || 'Enter' });
        } else if (step.action === 'assertText' && step.selector) {
          const check = await tab.cdp.send<{ result?: { value?: { found: boolean; actual: string } } }>('Runtime.evaluate', {
            expression: `(() => {
              const el = document.querySelector(${JSON.stringify(step.selector)});
              if (!el) return { found: false, actual: '' };
              return { found: true, actual: (el.textContent || '').trim() };
            })()`,
            returnByValue: true,
          });
          const actual = check.result?.value?.actual || '';
          if (!check.result?.value?.found || !actual.includes(step.value || '')) {
            throw new Error(`Assertion failed on ${step.selector}: expected "${step.value}", got "${actual}"`);
          }
        } else if (step.action === 'pauseForChallenge') {
          const selector = step.selector || '[data-qa-challenge], .g-recaptcha, .h-captcha, .cf-turnstile';
          const detected = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
            expression: `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
            returnByValue: true,
          });
          if (detected.result?.value && this.activeProfile.challengeConfig.autoPauseOnDetection) {
            const alreadyCleared = await tab.cdp.send<{ result?: { value?: boolean } }>('Runtime.evaluate', {
              expression: `Boolean(document.querySelector('#human-check:checked'))`,
              returnByValue: true,
            });
            if (!alreadyCleared.result?.value) {
              logMacro('warn', 'Challenge detected — paused for manual human verification in live viewport.');
              this.emit('challenge-paused', { selector, url: tab.url });
              const resumed = await new Promise<boolean>((resolve) => {
                this.challengeResolver = resolve;
              });
              this.emit('challenge-resumed', { resumed });
              if (!resumed) {
                return { ok: false, completed, message: 'Aborted during challenge verification.' };
              }
              if (this.activeProfile.challengeConfig.autoSaveSessionAfterSolve) {
                const snap = await this.captureSessionSnapshot();
                this.emit('auto-session-saved', { profileId: this.activeProfile.id, snapshot: snap });
              }
            } else {
              logMacro('info', 'Staging challenge pre-verified via profile bypass configuration.');
            }
          }
        } else if (step.action === 'screenshot') {
          await this.captureSingleFrameFallback();
        }

        await this.captureSingleFrameFallback();
        completed++;
        this.emit('automation-step', { stepId: step.id, status: 'done', description: step.description });
      }

      logMacro('info', `Completed ${completed} automation steps cleanly.`);
      return { ok: true, completed, message: `Completed ${completed} steps.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Automation failed';
      logMacro('error', msg);
      this.emit('automation-step', { stepId: '', status: 'error', description: msg });
      return { ok: false, completed, message: msg };
    } finally {
      this.isAutomationRunning = false;
    }
  }
}
