import {
  clampMockDelayMs,
  clampMockStatusCode,
  getStatusTextForCode,
  matchMockRule,
  normalizeMockResponseHeaders,
} from '../src/shared/mockRules';
import { injectOAuthTokenHeader, redactAuthorizationHeaders } from '../src/shared/oauth';
import { applyProxyHeaderRules } from '../src/shared/proxyHeaders';
import { shouldBlockScriptUrl } from '../src/shared/rules';
import type {
  BrowserProfile,
  InterceptedRequest,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  ProxyHeaderRule,
  ScrapeConfig,
  ScriptCompilationEvent,
  ScriptMonitorConfig,
} from '../src/shared/types';
import type { CdpCommandClient, SessionRestoreScript } from './chromiumCollector';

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

export function wireDebuggerAndFetchListeners(tab: ChromiumTabState, host: ChromiumCdpBridgeHost): void {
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
