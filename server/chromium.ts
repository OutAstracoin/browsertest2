import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { resolveProfileDeviceMetrics } from '../src/shared/devices';
import {
  buildExtensionInitScripts,
  buildPrivacyInitScript,
  buildProfileExtraHeaders,
  buildRuntimeTelemetryScript,
  normalizeNavigationUrl,
  profileDirectoryName,
} from '../src/shared/rules';
import { resolveMaxAssetSizeBytes } from '../src/shared/scrapeAssets';
import { clampCpuThrottleRate, profileNetworkSettings, resolveCdpNetworkConditions } from '../src/shared/throttling';
import type {
  BrowserProfile,
  BrowserRuntimeStatus,
  BrowserTabInfo,
  ChromiumExtension,
  ConsoleEvalResult,
  ConsoleLogEntry,
  CookieItem,
  InterceptedRequest,
  InterceptorResolution,
  MacroStep,
  MockRule,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  RequestInterceptorConfig,
  SavedSessionState,
  ScrapeConfig,
  ScriptMonitorConfig,
  StorageChangeRecord,
  ThrottlingConfig,
} from '../src/shared/types';
import {
  CdpClient,
  fetchHttpText,
  fetchJson,
  MACRO_RECORDER_SCRIPT,
  resolveChromiumExecutable,
} from './cdpClient';
import { ChromiumAutomationRunner } from './chromiumAutomation';
import { attachTabCdpListeners, type ChromiumTabState } from './chromiumCdpListeners';
import {
  captureSessionSnapshotFromCdp,
  collectPageAssetsFromCdp,
  collectStorageSnapshotFromCdp,
  restoreSessionSnapshotToCdp,
  type PageAssetCollectionResult,
  type StorageSnapshotResult,
} from './chromiumCollector';
import { evaluateConsoleExpressionOnCdp } from './chromiumConsoleEval';
import { RequestInterceptorManager, type ResolveInterceptResult } from './interceptorManager';

let cdpLogSeq = 0;
let tabCounter = 0;

interface TabSession extends ChromiumTabState {
  targetId: string;
  cdp: CdpClient;
  privacyInitScriptId: string | null;
  telemetryScriptId: string | null;
  extensionScriptId: string | null;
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
  private readonly automationRunner = new ChromiumAutomationRunner();
  private lastFrameBase64: string | null = null;
  private lastCookieMap = new Map<string, string>();
  private restoringSession = false;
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

  public getStatus(): BrowserRuntimeStatus {
    const active = this.getActiveTab();
    return {
      running: Boolean(this.proc && active),
      currentUrl: active?.url || 'about:blank',
      profileId: this.activeProfile.id,
      isMacroRecording: this.isMacroRecording,
      isAutomationRunning: this.automationRunner.isRunning(),
      challengePaused: this.automationRunner.isChallengePaused(),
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

    const safeId = profileDirectoryName(profile.id);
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

    if (profile.savedSession && /^https?:\/\//i.test(profile.savedSession.url)) {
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
      sessionRestoreScript: null,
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
    this.automationRunner.stop();
    this.interceptor.clearAll();
    for (const tab of this.tabs) {
      tab.cdp.close();
    }
    this.tabs = [];
    this.activeTabId = '';
    this.debugPort = 0;
    this.lastCookieMap.clear();
    this.lastFrameBase64 = null;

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
    attachTabCdpListeners(tab, {
      getActiveTabId: () => this.activeTabId,
      getActiveProfile: () => this.activeProfile,
      getScrapeConfig: () => this.scrapeConfig,
      getScriptMonitorConfig: () => this.scriptMonitorConfig,
      getOAuthTokens: () => this.oauthTokens,
      getMockRules: () => this.mockRules,
      getProxyHeaderRules: () => this.proxyHeaderRules,
      interceptor: this.interceptor,
      nextSeq: () => ++cdpLogSeq,
      setLastFrame: (base64) => {
        this.lastFrameBase64 = base64;
      },
      emitEvent: (event, payload) => {
        this.emit(event, payload);
      },
      emitTabsChanged: () => {
        this.emitTabsChanged();
      },
      onTabLoaded: async () => {
        await this.handleTabLoadComplete(tab);
      },
    });
  }

  private async handleTabLoadComplete(tab: TabSession): Promise<void> {
    await this.syncRecordingFlag(tab);
    try {
      const res = await tab.cdp.send<{ result?: { value?: string } }>('Runtime.evaluate', {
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
    if (tab !== this.getActiveTab()) return;
    await this.captureSingleFrameFallback();
    if (tab !== this.getActiveTab()) return;
    await this.detectCookieMutations(tab);
    if (tab !== this.getActiveTab() || !this.activeProfile.autoSaveSession || !tab.url.startsWith('http')) return;
    const profileId = this.activeProfile.id;
    try {
      const snapshot = await this.captureSessionSnapshot();
      this.emit('auto-session-saved', { profileId, snapshot });
    } catch {
      // A tab may have closed or navigated before its storage was readable.
    }
  }

  private async detectCookieMutations(tab: TabSession): Promise<void> {
    if (!this.scrapeConfig.enabled || !this.scrapeConfig.captureStorageChanges) return;
    try {
      const cookies = await this.getCookies();
      if (tab !== this.getActiveTab()) return;
      const currentUrl = tab.url;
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
      if (res?.data && active === this.getActiveTab()) {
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

    const metrics = resolveProfileDeviceMetrics(profile);

    await tab.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: metrics.width,
      height: metrics.height,
      deviceScaleFactor: metrics.deviceScaleFactor,
      mobile: metrics.isMobile,
      screenWidth: metrics.width,
      screenHeight: metrics.height,
    });

    try {
      await tab.cdp.send('Emulation.setTouchEmulationEnabled', {
        enabled: metrics.hasTouch,
        maxTouchPoints: metrics.hasTouch ? 5 : 0,
      });
    } catch {
      // Ignore if touch emulation is unsupported
    }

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
    this.activeProfile = { ...this.activeProfile, ...profileNetworkSettings(this.activeProfile, throttling) };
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
    // A different profile requires a different Chromium user-data directory.
    if (profile.id !== this.activeProfile.id) {
      await this.launch(profile, plugins);
      return;
    }
    this.activeProfile = profile;
    this.activePlugins = plugins;
    for (const tab of this.tabs) {
      await this.applySettingsToTab(tab);
    }
    await this.startScreencast();
    await this.captureSingleFrameFallback();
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

  public async collectStorageSnapshot(): Promise<StorageSnapshotResult> {
    const active = this.getActiveTab();
    const cookies = await this.getCookies();
    return collectStorageSnapshotFromCdp(active?.cdp || null, active?.url || 'about:blank', cookies);
  }

  public async collectPageAssetsAndResources(): Promise<PageAssetCollectionResult> {
    const active = this.getActiveTab();
    return collectPageAssetsFromCdp(active?.cdp || null, active?.url || 'about:blank', this.scrapeConfig);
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
    await this.setCookieOnTab(active, cookie, baseUrl);
  }

  private async setCookieOnTab(active: TabSession, cookie: CookieItem, baseUrl: string): Promise<void> {
    const targetDomain = cookie.domain || new URL(baseUrl).hostname;
    await active.cdp.send('Network.setCookie', {
      name: cookie.name,
      value: cookie.value,
      domain: targetDomain,
      path: cookie.path || '/',
      httpOnly: Boolean(cookie.httpOnly),
      secure: Boolean(cookie.secure),
      sameSite: cookie.sameSite || 'Lax',
      // Chromium reports -1 for session cookies. Persistent cookies must
      // retain their original expiry when a snapshot is restored.
      ...(typeof cookie.expires === 'number' && cookie.expires >= 0 ? { expires: cookie.expires } : {}),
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
    if (!active) throw new Error('No active tab available for session capture.');
    if (this.restoringSession) throw new Error('Wait for the current session restore to finish.');
    const cookies = await this.getCookies();
    const snapshot = await captureSessionSnapshotFromCdp(active.cdp, cookies);
    if (active !== this.getActiveTab() || this.restoringSession) {
      throw new Error('The active session changed during capture.');
    }
    return snapshot;
  }

  public async restoreSessionSnapshot(snapshot: SavedSessionState, options: { navigate?: boolean } = {}): Promise<void> {
    const active = this.getActiveTab();
    if (!active) throw new Error('No active tab available for session restore.');
    if (this.restoringSession) throw new Error('A session restore is already in progress.');
    const target = normalizeNavigationUrl(snapshot.url, this.localOrigin);
    if (!target.valid) throw new Error(target.error || 'Invalid saved session URL.');
    this.restoringSession = true;
    try {
      active.sessionRestoreScript = await restoreSessionSnapshotToCdp(
        active.cdp,
        snapshot,
        active.sessionRestoreScript?.identifier ?? null,
        {
          clearAllCookies: () => active.cdp.send<void>('Network.clearBrowserCookies'),
          setCookie: (cookie) => this.setCookieOnTab(active, cookie, snapshot.url),
        },
      );
      if (active !== this.getActiveTab()) throw new Error('The active tab changed during restore.');
      if (options.navigate) await this.navigate(snapshot.url);
    } finally {
      this.restoringSession = false;
    }
  }

  public resumeChallenge(): void {
    this.automationRunner.resumeChallenge();
  }

  public stopAutomation(): void {
    this.automationRunner.stop();
  }

  public async evaluateConsoleExpression(
    expression: string,
    options?: { awaitPromise?: boolean; timeoutMs?: number },
  ): Promise<ConsoleEvalResult> {
    const active = this.getActiveTab();
    if (!active) {
      throw new Error('Chromium browser is not running yet.');
    }
    const result = await evaluateConsoleExpressionOnCdp(
      active.cdp,
      { id: active.id, url: active.url },
      expression,
      options,
    );
    setTimeout(() => void this.captureSingleFrameFallback(), 120);
    return result;
  }

  public async runAutomationSteps(steps: MacroStep[]): Promise<{ ok: boolean; completed: number; message: string }> {
    return this.automationRunner.runSteps(steps, {
      getActiveTab: () => this.getActiveTab(),
      getActiveProfile: () => this.activeProfile,
      navigate: (url) => this.navigate(url),
      dispatchKey: (payload) => this.dispatchKey(payload),
      captureSingleFrameFallback: () => this.captureSingleFrameFallback(),
      captureSessionSnapshot: () => this.captureSessionSnapshot(),
      emitConsole: (level, message) => {
        this.emit('console', {
          id: `mac-${++cdpLogSeq}`,
          timestamp: new Date().toISOString(),
          level,
          source: 'macro',
          message,
        } satisfies ConsoleLogEntry);
      },
      emitStepStatus: (status) => this.emit('automation-step', status),
      emitChallengePaused: (info) => this.emit('challenge-paused', info),
      emitChallengeResumed: (info) => this.emit('challenge-resumed', info),
      emitAutoSessionSaved: (info) => this.emit('auto-session-saved', info),
    });
  }
}
