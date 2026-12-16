import { isAllowedInternalOrigin } from '../src/shared/electronConfig';
import {
  clampMockDelayMs,
  clampMockStatusCode,
  getStatusTextForCode,
  matchMockRule,
  normalizeMockResponseHeaders,
} from '../src/shared/mockRules';
import { findMatchingOAuthToken, injectOAuthTokenHeader, redactAuthorizationHeaders } from '../src/shared/oauth';
import { applyProxyHeaderRules } from '../src/shared/proxyHeaders';
import { shouldBlockScriptUrl } from '../src/shared/rules';
import { resolveMaxAssetSizeBytes } from '../src/shared/scrapeAssets';
import type {
  BrowserProfile,
  ConsoleLogEntry,
  InterceptedRequest,
  MacroStep,
  MessagingRecord,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  ProxyHeaderRule,
  ScrapeConfig,
  ScriptCompilationEvent,
  ScriptMonitorConfig,
  StorageChangeRecord,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
} from '../src/shared/types';
import type { CdpCommandClient, SessionRestoreScript } from './chromiumCollector';

const MAX_PENDING_CDP_REQUESTS = 500;
const MAX_CDP_ASSET_CANDIDATES = 150;

export interface CdpEventClient extends CdpCommandClient {
  on(event: string, listener: (params: Record<string, unknown>) => void): unknown;
}

export interface ChromiumTabState {
  id: string;
  url: string;
  title: string;
  cdp: CdpEventClient;
  sessionRestoreScript: SessionRestoreScript | null;
  wsUrls: Map<string, { url: string; createdAt: string; frameCount: number }>;
  cdpPendingRequests: Map<
    string,
    { url: string; method: string; startMs: number; headers: Record<string, string>; type: string; postData?: string }
  >;
  cdpAssetCandidates: Map<
    string,
    { url: string; pageUrl: string; mimeType: string; cdpResourceType: string; status: number }
  >;
  mockedNetworkOverrides: Map<string, { ruleName: string; bodySnippet: string }>;
}

export interface ChromiumInterceptorAdapter {
  shouldPause(url: string, method: string, resourceType: string): boolean;
  pauseRequest(item: InterceptedRequest, cdp: CdpCommandClient): Promise<unknown>;
}

export interface ChromiumCdpBridgeHost {
  getActiveTabId(): string;
  getActiveProfile(): BrowserProfile;
  getScrapeConfig(): ScrapeConfig;
  getScriptMonitorConfig(): ScriptMonitorConfig;
  getOAuthTokens(): OAuthTokenEntry[];
  getMockRules(): MockRule[];
  getProxyHeaderRules(): ProxyHeaderRule[];
  interceptor: ChromiumInterceptorAdapter;
  nextSeq(): number;
  setLastFrame(base64: string): void;
  emitEvent(event: string, payload: unknown): void;
  emitTabsChanged(): void;
  onTabLoaded(tab: ChromiumTabState): Promise<void>;
}

function wirePageLifecycleListeners(tab: ChromiumTabState, host: ChromiumCdpBridgeHost): void {
  const cdp = tab.cdp;

  cdp.on('Page.screencastFrame', async (params) => {
    const sessionId = Number(params.sessionId);
    const data = String(params.data || '');
    const metadata = (params.metadata || {}) as { deviceWidth?: number; deviceHeight?: number };
    try {
      await cdp.send('Page.screencastFrameAck', { sessionId });
    } catch {
      // Ignore if closed
    }
    if (data && tab.id === host.getActiveTabId()) {
      const profile = host.getActiveProfile();
      host.setLastFrame(data);
      host.emitEvent('frame', {
        data,
        width: metadata.deviceWidth || profile.viewportWidth,
        height: metadata.deviceHeight || profile.viewportHeight,
      });
    }
  });

  cdp.on('Page.frameNavigated', (params) => {
    const frame = params.frame as { parentId?: string; url?: string } | undefined;
    if (frame && !frame.parentId && frame.url) {
      tab.url = frame.url;
      if (tab.id === host.getActiveTabId()) {
        host.emitEvent('navigated', { url: frame.url });
      }
      host.emitTabsChanged();
    }
  });

  cdp.on('Page.domContentEventFired', () => {
    // The first matching document consumed the restore. Later reloads must
    // keep the site's changes instead of replaying the old snapshot.
    const script = tab.sessionRestoreScript;
    if (script && isAllowedInternalOrigin(tab.url, script.origin)) {
      tab.sessionRestoreScript = null;
      void cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier }).catch(() => {
        if (!tab.sessionRestoreScript) tab.sessionRestoreScript = script;
      });
    }
  });

  cdp.on('Page.loadEventFired', async () => {
    await host.onTabLoaded(tab);
  });
}

function wireRuntimeListeners(tab: ChromiumTabState, host: ChromiumCdpBridgeHost): void {
  const cdp = tab.cdp;

  cdp.on('Runtime.bindingCalled', (params) => {
    if (typeof params.payload !== 'string') return;
    if (params.name === '__prismRecordAction') {
      try {
        const step = JSON.parse(params.payload) as Omit<MacroStep, 'id' | 'enabled'>;
        host.emitEvent('macro-step-recorded', {
          id: `rec-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          action: step.action,
          selector: step.selector,
          value: step.value,
          description: step.description || `${step.action} ${step.selector || ''}`,
          enabled: true,
        } satisfies MacroStep);
      } catch {
        // Ignore malformed binding payload
      }
    } else if (params.name === '__prismStorageTelemetry') {
      try {
        const payload = JSON.parse(params.payload) as Omit<StorageChangeRecord, 'id' | 'timestamp'>;
        host.emitEvent('storage-change', {
          id: `stg-${host.nextSeq()}`,
          timestamp: new Date().toISOString(),
          ...payload,
        } satisfies StorageChangeRecord);
      } catch {
        // Ignore
      }
    } else if (params.name === '__prismMessageTelemetry') {
      try {
        const payload = JSON.parse(params.payload) as Omit<MessagingRecord, 'id' | 'timestamp'>;
        host.emitEvent('messaging', {
          id: `msg-${host.nextSeq()}`,
          timestamp: new Date().toISOString(),
          ...payload,
        } satisfies MessagingRecord);
      } catch {
        // Ignore
      }
    } else if (params.name === '__prismScriptEvent') {
      try {
        const payload = JSON.parse(params.payload) as Omit<ScriptCompilationEvent, 'id' | 'timestamp'>;
        host.emitEvent('script-event', {
          id: `scr-${host.nextSeq()}`,
          timestamp: new Date().toISOString(),
          ...payload,
        } satisfies ScriptCompilationEvent);
      } catch {
        // Ignore
      }
    }
  });

  cdp.on('Runtime.consoleAPICalled', (params) => {
    const type = String(params.type || 'log');
    const args = Array.isArray(params.args) ? params.args : [];
    const text = args
      .map((a: { value?: unknown; description?: string }) =>
        a.value !== undefined ? String(a.value) : a.description || '',
      )
      .join(' ');
    host.emitEvent('console', {
      id: `con-${host.nextSeq()}`,
      timestamp: new Date().toISOString(),
      level: type === 'error' ? 'error' : type === 'warning' ? 'warn' : 'info',
      source: 'browser',
      message: text || '[console]',
    } satisfies ConsoleLogEntry);
  });

  cdp.on('Runtime.exceptionThrown', (params) => {
    const details = params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
    host.emitEvent('console', {
      id: `exc-${host.nextSeq()}`,
      timestamp: new Date().toISOString(),
      level: 'error',
      source: 'browser',
      message: details?.exception?.description || details?.text || 'Uncaught browser exception',
    } satisfies ConsoleLogEntry);
  });
}

function wireNetworkAndAssetListeners(tab: ChromiumTabState, host: ChromiumCdpBridgeHost): void {
  const cdp = tab.cdp;

  cdp.on('Network.requestWillBeSent', (params) => {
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

  cdp.on('Network.loadingFailed', (params) => {
    const requestId = String(params.requestId || '');
    if (!requestId) return;
    tab.cdpPendingRequests.delete(requestId);
    tab.cdpAssetCandidates.delete(requestId);
    tab.mockedNetworkOverrides.delete(requestId);
  });

  cdp.on('Network.responseReceived', (params) => {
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

    const scrapeConfig = host.getScrapeConfig();
    if (
      scrapeConfig.enabled &&
      scrapeConfig.captureAssets !== false &&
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
      if (tab.cdpAssetCandidates.size > MAX_CDP_ASSET_CANDIDATES) {
        const oldest = tab.cdpAssetCandidates.keys().next().value;
        if (oldest) tab.cdpAssetCandidates.delete(oldest);
      }
    }

    if (parsed && parsed.protocol === 'https:') {
      const activeProfile = host.getActiveProfile();
      host.emitEvent('cdp-network', {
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
          : activeProfile.upstreamProxy.enabled
            ? `Middleman Tunnel -> ${activeProfile.upstreamProxy.protocol || 'http'}://${activeProfile.upstreamProxy.host}:${activeProfile.upstreamProxy.port}`
            : 'Middleman Tunnel (Decrypted via CDP)',
        durationMs: Date.now() - pending.startMs,
        sizeBytes: resp.encodedDataLength || 0,
        requestHeaders: redactAuthorizationHeaders(
          pending.headers,
          findMatchingOAuthToken(pending.url, host.getOAuthTokens())?.headerName,
        ),
        responseHeaders: resp.headers || {},
        requestBody: pending.postData,
        ...(mockOverride ? { responseBodySnippet: mockOverride.bodySnippet, pluginTags: [`Mock:${mockOverride.ruleName}`] } : {}),
      } satisfies NetworkLogEntry);
    }
    tab.cdpPendingRequests.delete(requestId);
  });

  cdp.on('Network.loadingFinished', (params) => {
    const requestId = String(params.requestId || '');
    if (!requestId) return;
    const candidate = tab.cdpAssetCandidates.get(requestId);
    if (!candidate) return;
    tab.cdpAssetCandidates.delete(requestId);

    const maxBytes = resolveMaxAssetSizeBytes(host.getScrapeConfig());
    const encodedLen = Number(params.encodedDataLength || 0);
    if (encodedLen > maxBytes) return;

    void cdp
      .send<{ body?: string; base64Encoded?: boolean }>('Network.getResponseBody', { requestId })
      .then((bodyRes) => {
        if (typeof bodyRes.body !== 'string') return;
        const buf = bodyRes.base64Encoded
          ? Buffer.from(bodyRes.body, 'base64')
          : Buffer.from(bodyRes.body, 'utf8');
        if (buf.length === 0 || buf.length > maxBytes) return;
        host.emitEvent('scraped-asset', {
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
}

function wireWebSocketListeners(tab: ChromiumTabState, host: ChromiumCdpBridgeHost): void {
  const cdp = tab.cdp;

  cdp.on('Network.webSocketCreated', (params) => {
    const requestId = String(params.requestId || '');
    const url = String(params.url || '');
    if (requestId && url) {
      const createdAt = new Date().toISOString();
      tab.wsUrls.set(requestId, { url, createdAt, frameCount: 0 });
      host.emitEvent('ws-connection', {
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
      host.emitEvent('ws-connection', {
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
    const seq = host.nextSeq();

    host.emitEvent('ws-frame', {
      id: `wsf-${seq}`,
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

    host.emitEvent('messaging', {
      id: `ws-${seq}`,
      timestamp,
      transport: 'websocket',
      direction,
      url,
      opcode: isBinary ? 'binary(2)' : String(opcode),
      payload: isBinary ? `[Binary ${byteLength} bytes] base64:${rawData.slice(0, 240)}` : rawData.slice(0, 1000),
    } satisfies MessagingRecord);
  };

  cdp.on('Network.webSocketFrameSent', (params) => {
    emitWsFrame('sent', params);
  });

  cdp.on('Network.webSocketFrameReceived', (params) => {
    emitWsFrame('received', params);
  });

  cdp.on('Network.webSocketClosed', (params) => {
    const requestId = String(params.requestId || '');
    const meta = tab.wsUrls.get(requestId);
    if (meta) {
      host.emitEvent('ws-connection', {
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
}

function wireDebuggerAndFetchListeners(tab: ChromiumTabState, host: ChromiumCdpBridgeHost): void {
  const cdp = tab.cdp;

  // Script compilation / generation / build detection via V8 Debugger.scriptParsed
  cdp.on('Debugger.scriptParsed', (params) => {
    const scriptConfig = host.getScriptMonitorConfig();
    if (!scriptConfig.enabled) return;
    const scriptUrl = String(params.url || '');
    if (scriptUrl.startsWith('chrome-extension://') || scriptUrl.startsWith('devtools://')) return;
    const lengthBytes = Number(params.length || 0);
    const scriptLanguage = String(params.scriptLanguage || 'JavaScript') === 'WebAssembly' ? 'WebAssembly' : 'JavaScript';
    const sourceMapUrl = typeof params.sourceMapURL === 'string' && params.sourceMapURL ? params.sourceMapURL : undefined;
    const hash = typeof params.hash === 'string' ? params.hash.slice(0, 16) : undefined;
    const isModule = Boolean(params.isModule);

    // Ignore internal telemetry wrappers injected by PrismQA itself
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

    const blocked = shouldBlockScriptUrl(scriptUrl, scriptConfig);

    host.emitEvent('script-event', {
      id: `dbg-${host.nextSeq()}`,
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

  // External Script URL Blocking, OAuth/Header Injection, Mock Rules & Request Interceptor via CDP Fetch
  cdp.on('Fetch.requestPaused', async (params) => {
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
    const scriptConfig = host.getScriptMonitorConfig();

    try {
      if (
        scriptConfig.enabled &&
        shouldBlockScriptUrl(reqUrl, scriptConfig)
      ) {
        host.emitEvent('script-event', {
          id: `blk-${host.nextSeq()}`,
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

      const oauthOutcome = injectOAuthTokenHeader(reqUrl, req?.headers || {}, host.getOAuthTokens());
      const headerOutcome = applyProxyHeaderRules(reqUrl, oauthOutcome.headers, host.getProxyHeaderRules());
      const effectiveHeaders = headerOutcome.headers;

      const matchedMock = matchMockRule(reqUrl, reqMethod, host.getMockRules());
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
          host.emitEvent('cdp-network', {
            id: `mock-${host.nextSeq()}`,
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
            requestHeaders: redactAuthorizationHeaders(effectiveHeaders, oauthOutcome.matchedToken?.headerName),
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

      if (host.interceptor.shouldPause(reqUrl, reqMethod, resourceType)) {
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
        await host.interceptor.pauseRequest(item, cdp);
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

/**
 * Attaches all Chrome DevTools Protocol listeners for a single Chromium tab
 * using a dependency-injected host adapter so each event domain stays isolated and testable.
 */
export function attachTabCdpListeners(tab: ChromiumTabState, host: ChromiumCdpBridgeHost): void {
  wirePageLifecycleListeners(tab, host);
  wireRuntimeListeners(tab, host);
  wireNetworkAndAssetListeners(tab, host);
  wireWebSocketListeners(tab, host);
  wireDebuggerAndFetchListeners(tab, host);
}
