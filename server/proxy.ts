import { EventEmitter } from 'node:events';
import http from 'node:http';
import type http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';
import {
  applyRequestMatchReplace,
  applyResponseMatchReplace,
  matchesRuleUrlScope,
} from '../src/shared/matchReplace';
import {
  clampMockDelayMs,
  clampMockStatusCode,
  getStatusTextForCode,
  matchMockRule,
  normalizeMockResponseHeaders,
} from '../src/shared/mockRules';
import { redactAuthorizationHeaders } from '../src/shared/oauth';
import { applyPluginNetworkRules, validateUpstreamProxy } from '../src/shared/rules';
import type {
  BrowserProfile,
  MatchReplaceRule,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  ProxyMitmConfig,
} from '../src/shared/types';
import {
  relayWebSocketUpgrade,
  startMitmConnectSession,
  type MitmHttpForwardContext,
} from './proxyMitm';
import {
  buildProxyTargetRoute,
  evaluateProxyHttpPolicies,
  parseProxyRequestUrl,
  sanitizeHttpHeaders,
} from './proxyRequestPipeline';
import {
  createUpstreamTlsSetup,
  decodeCompressedBody,
  parseConnectTarget,
  sanitizeHttp2ResponseHeaders,
  stripBodyLengthHeaders,
  stripHttp2PseudoHeaders,
} from './proxyTransport';
import type { LocalCertificateAuthority } from './tlsCa';
import { formatUpstreamProxyRouteLabel, openUpstreamProxyTunnel } from './upstreamProxy';

export { parseConnectTarget } from './proxyTransport';
export { probeUpstreamProxyProtocol as testUpstreamProxyConnectivity } from './upstreamProxy';

let requestCounter = 0;

const MAX_FORWARD_BODY_BYTES = 5 * 1024 * 1024;
const MAX_SNIPPET_CAPTURE_BYTES = 8192;
const MAX_REWRITE_RESPONSE_BYTES = 1024 * 1024;

export interface MiddlemanProxyOptions {
  ca?: LocalCertificateAuthority;
  getMatchReplaceRules?: () => MatchReplaceRule[];
  getMitmConfig?: () => ProxyMitmConfig;
  /** Optional custom CA bundle for testing upstream local HTTPS targets without disabling verification. */
  upstreamCaPem?: string;
}

export class MiddlemanProxyServer extends EventEmitter {
  private server: http.Server | null = null;
  private port = 0;
  private readonly clients = new Set<net.Socket>();
  private getProfile: () => BrowserProfile | null;
  private getPlugins: () => PluginDefinition[];
  private getOAuthTokens: () => OAuthTokenEntry[];
  private getMockRules: () => MockRule[];
  private getProxyHeaderRules: () => ProxyHeaderRule[];
  private getMatchReplaceRules: () => MatchReplaceRule[];
  private getMitmConfig: () => ProxyMitmConfig;
  private ca?: LocalCertificateAuthority;
  private upstreamCaPem?: string;

  constructor(
    getProfile: () => BrowserProfile | null,
    getPlugins: () => PluginDefinition[],
    getOAuthTokens: () => OAuthTokenEntry[] = () => [],
    getMockRules: () => MockRule[] = () => [],
    getProxyHeaderRules: () => ProxyHeaderRule[] = () => [],
    options: MiddlemanProxyOptions = {},
  ) {
    super();
    this.getProfile = getProfile;
    this.getPlugins = getPlugins;
    this.getOAuthTokens = getOAuthTokens;
    this.getMockRules = getMockRules;
    this.getProxyHeaderRules = getProxyHeaderRules;
    this.getMatchReplaceRules = options.getMatchReplaceRules || (() => []);
    this.getMitmConfig =
      options.getMitmConfig ||
      (() => ({ mitmEnabled: false, http2Enabled: true, wsProxyEnabled: true }));
    this.ca = options.ca;
    this.upstreamCaPem = options.upstreamCaPem;
  }

  private emitTrafficAsync(entry: NetworkLogEntry): void {
    // Stream request/response telemetry asynchronously so storage & plugins never block the data plane.
    setImmediate(() => {
      this.emit('traffic', entry);
    });
  }

  public async start(): Promise<number> {
    if (this.server && this.port > 0) return this.port;

    this.server = http.createServer((req, res) => {
      this.handleHttpRequest(req, res, { protocol: 'http/1.1', mitmInspected: false });
    });

    this.server.on('connection', (socket) => {
      this.clients.add(socket);
      socket.once('close', () => this.clients.delete(socket));
    });

    this.server.on('connect', (req, clientSocket, head) => {
      this.handleConnectTunnel(req, clientSocket as net.Socket, head);
    });

    this.server.on('upgrade', (req, clientSocket, head) => {
      relayWebSocketUpgrade(req, clientSocket as net.Socket, head, {
        id: `ws-${++requestCounter}`,
        isTls: false,
        wsProxyEnabled: this.getMitmConfig().wsProxyEnabled,
        upstreamCaPem: this.upstreamCaPem,
        emitTraffic: (entry) => this.emitTrafficAsync(entry),
      });
    });

    this.server.on('clientError', (_err, socket) => {
      if (!socket.destroyed) {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      }
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
        }
        resolve();
      });
    });

    return this.port;
  }

  public getPort(): number {
    return this.port;
  }

  public disconnectClients(): void {
    for (const socket of this.clients) socket.destroy();
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    this.disconnectClients();
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
    this.port = 0;
  }

  private hasActiveResponseBodyRewrite(url: string, rules: MatchReplaceRule[]): boolean {
    return rules.some(
      (r) => r.enabled && r.target === 'response-body' && matchesRuleUrlScope(url, r.urlPattern),
    );
  }

  private handleHttpRequest(
    clientReq: http.IncomingMessage,
    clientRes: http.ServerResponse,
    ctx: MitmHttpForwardContext,
  ): void {
    const startMs = Date.now();
    const id = `px-${++requestCounter}`;
    const parsedUrl = ctx.overrideUrl
      ? parseProxyRequestUrl(ctx.overrideUrl)
      : parseProxyRequestUrl(clientReq.url || '/', clientReq.headers.host);
    if (!parsedUrl) {
      clientRes.writeHead(400, { 'Content-Type': 'text/plain' });
      clientRes.end('Malformed proxy request URL');
      return;
    }

    const profile = this.getProfile();
    if (!profile) {
      clientRes.writeHead(423).end('Vault locked.');
      return;
    }

    const normalizedIncomingHeaders =
      ctx.protocol === 'h2'
        ? stripHttp2PseudoHeaders(clientReq.headers as http2.IncomingHttpHeaders)
        : clientReq.headers;

    const policy = evaluateProxyHttpPolicies({
      targetUrl: parsedUrl.toString(),
      incomingHeaders: normalizedIncomingHeaders,
      profile,
      plugins: this.getPlugins(),
      oauthTokens: this.getOAuthTokens(),
      proxyHeaderRules: this.getProxyHeaderRules(),
    });

    if (policy.blocked) {
      const body = JSON.stringify({ error: 'Request blocked by PrismQA plugin rule', url: parsedUrl.toString() });
      clientRes.writeHead(403, { 'Content-Type': 'application/json', 'X-Prism-Blocked': 'true' });
      clientRes.end(body);
      this.emitTrafficAsync({
        id,
        timestamp: new Date().toISOString(),
        method: clientReq.method || 'GET',
        url: parsedUrl.toString(),
        host: parsedUrl.host,
        path: parsedUrl.pathname + parsedUrl.search,
        status: 403,
        statusText: 'Blocked by Plugin',
        protocol: ctx.protocol,
        mitmInspected: ctx.mitmInspected,
        type: 'http',
        source: 'proxy',
        route: 'Middleman Blocked',
        durationMs: Date.now() - startMs,
        sizeBytes: Buffer.byteLength(body),
        requestHeaders: policy.redactedHeaders,
        responseHeaders: { 'content-type': 'application/json', 'x-prism-blocked': 'true' },
        responseBodySnippet: body,
        blocked: true,
        pluginTags: policy.tags,
      });
      return;
    }

    const reqBodyChunks: Buffer[] = [];
    let reqBodyBytes = 0;
    let bodyTooLarge = false;

    clientReq.on('error', () => {
      if (!clientRes.writableEnded) {
        clientRes.destroy();
      }
    });

    clientReq.on('data', (chunk: Buffer) => {
      reqBodyBytes += chunk.length;
      if (reqBodyBytes <= MAX_FORWARD_BODY_BYTES) {
        reqBodyChunks.push(chunk);
      } else if (!bodyTooLarge) {
        bodyTooLarge = true;
        reqBodyChunks.length = 0;
      }
    });

    clientReq.on('end', () => {
      if (clientRes.destroyed) return;
      if (bodyTooLarge) {
        if (!clientRes.headersSent) {
          clientRes.writeHead(413, { 'Content-Type': 'application/json' });
          clientRes.end(JSON.stringify({ error: 'Proxy request payload exceeds 5MB buffer limit' }));
        }
        return;
      }

      this.forwardBufferedHttpRequest({
        id,
        startMs,
        clientReq,
        clientRes,
        parsedUrl,
        profile,
        policy,
        rawReqBodyBuf: reqBodyChunks.length > 0 ? Buffer.concat(reqBodyChunks) : Buffer.alloc(0),
        ctx,
      });
    });
  }

  private forwardBufferedHttpRequest(params: {
    id: string;
    startMs: number;
    clientReq: http.IncomingMessage;
    clientRes: http.ServerResponse;
    parsedUrl: URL;
    profile: BrowserProfile;
    policy: ReturnType<typeof evaluateProxyHttpPolicies>;
    rawReqBodyBuf: Buffer;
    ctx: MitmHttpForwardContext;
  }): void {
    const { id, startMs, clientReq, clientRes, parsedUrl, profile, policy, rawReqBodyBuf, ctx } = params;
    const mrRules = this.getMatchReplaceRules();

    const rawBodyText = rawReqBodyBuf.length > 0 ? rawReqBodyBuf.toString('utf8') : '';
    const mrReqResult = applyRequestMatchReplace(
      { url: parsedUrl.toString(), headers: policy.forwardHeaders, body: rawBodyText },
      mrRules,
    );

    let effectiveUrl = parsedUrl;
    if (mrReqResult.url !== parsedUrl.toString()) {
      try {
        effectiveUrl = new URL(mrReqResult.url);
      } catch {
        effectiveUrl = parsedUrl;
      }
    }

    const reqBody =
      mrReqResult.body !== rawBodyText ? Buffer.from(mrReqResult.body, 'utf8') : rawReqBodyBuf;
    const reqBodySnippet =
      reqBody.length > 0 ? reqBody.subarray(0, 2048).toString('utf8').slice(0, 2000) : undefined;
    const mrTags = mrReqResult.appliedRules.map((name) => `M&R:${name}`);

    // Evaluate enabled Mock Rules before forwarding upstream
    const matchedMock = matchMockRule(
      effectiveUrl.toString(),
      clientReq.method || 'GET',
      this.getMockRules(),
    );
    if (matchedMock) {
      this.fulfillMockResponse({
        id,
        startMs,
        clientReq,
        clientRes,
        effectiveUrl,
        matchedMock,
        mrRules,
        mrReqResult,
        mrTags,
        policy,
        reqBodySnippet,
        ctx,
      });
      return;
    }

    const upstream = profile.upstreamProxy;
    if (!validateUpstreamProxy(upstream).valid) {
      clientRes.writeHead(502).end('Invalid upstream proxy settings. Check the active profile.');
      return;
    }

    const routePlan = buildProxyTargetRoute(effectiveUrl, upstream);
    const forwardHeaders: Record<string, string> = { ...mrReqResult.headers };
    const shouldBufferForBodyRewrite = this.hasActiveResponseBodyRewrite(effectiveUrl.toString(), mrRules);
    if (shouldBufferForBodyRewrite) {
      for (const k of Object.keys(forwardHeaders)) {
        if (k.toLowerCase() === 'accept-encoding') delete forwardHeaders[k];
      }
    }
    if (routePlan.proxyAuthorization) {
      forwardHeaders['proxy-authorization'] = routePlan.proxyAuthorization;
    }

    const safeLoggedHeaders = redactAuthorizationHeaders(forwardHeaders, policy.matchedOAuthHeaderName);

    const emitUpstreamError = (err: Error, pinTags: string[] = []) => {
      if (!clientRes.headersSent && !clientRes.destroyed) {
        clientRes.writeHead(502, { 'Content-Type': 'application/json' });
        clientRes.end(JSON.stringify({ error: `Proxy upstream error: ${err.message}` }));
      }
      this.emitTrafficAsync({
        id,
        timestamp: new Date().toISOString(),
        method: clientReq.method || 'GET',
        url: effectiveUrl.toString(),
        host: effectiveUrl.host,
        path: routePlan.destPath,
        status: 502,
        statusText: 'Bad Gateway',
        protocol: ctx.protocol,
        mitmInspected: ctx.mitmInspected,
        type: 'http',
        source: 'proxy',
        route: `${ctx.mitmInspected ? 'Middleman MITM' : routePlan.routeBase} (Failed)`,
        durationMs: Date.now() - startMs,
        sizeBytes: 0,
        requestHeaders: safeLoggedHeaders,
        responseHeaders: {},
        responseBodySnippet: err.message,
        pluginTags: [...policy.tags, ...mrTags, ...pinTags],
      });
    };

    const dispatchUpstreamRequest = (tunnelSocket?: net.Socket) => {
      const tlsSetup = createUpstreamTlsSetup({
        isHttpsTarget: routePlan.isHttpsTarget,
        useUpstream: routePlan.useUpstream,
        useTunnelForHttp: routePlan.useTunnelForHttp,
        upstreamProtocol: routePlan.upstreamProtocol,
        destHostname: routePlan.destHostname,
        targetHostname: routePlan.targetHostname,
        tlsFingerprint: profile.tlsFingerprint,
        upstreamCaPem: this.upstreamCaPem,
        tunnelSocket,
      });

      const transport = tlsSetup.useHttpsTransport ? https : http;
      const reqOptions: http.RequestOptions = {
        hostname: routePlan.targetHostname,
        port: routePlan.targetPort,
        method: clientReq.method,
        path: routePlan.requestPath,
        headers: forwardHeaders,
        ...tlsSetup.connectionOption,
      };

      const upstreamReq = transport.request(reqOptions, (upstreamRes) => {
        const rawRespHeaders = sanitizeHttpHeaders(upstreamRes.headers);
        const contentType = rawRespHeaders['content-type'] || '';
        const isText = /json|text|javascript|xml|html|css|svg/i.test(contentType);
        const bufferEntireBody = shouldBufferForBodyRewrite && isText;

        const initialMrHeaderRes = bufferEntireBody
          ? null
          : applyResponseMatchReplace(
              { url: effectiveUrl.toString(), headers: rawRespHeaders, body: '', isTextBody: false },
              mrRules,
            );

        const streamedHeaders = initialMrHeaderRes ? initialMrHeaderRes.headers : rawRespHeaders;
        const initialTags = [
          ...policy.tags,
          ...mrTags,
          ...(initialMrHeaderRes ? initialMrHeaderRes.appliedRules.map((n) => `M&R:${n}`) : []),
          ...tlsSetup.pinTags,
        ];

        if (!bufferEntireBody) {
          const headersToSend =
            ctx.protocol === 'h2' ? sanitizeHttp2ResponseHeaders(streamedHeaders) : streamedHeaders;
          if (initialTags.length > 0) {
            headersToSend['x-prism-tags'] = initialTags.join(', ');
          }
          if (!clientRes.writableEnded && !clientRes.destroyed) {
            clientRes.writeHead(upstreamRes.statusCode || 200, headersToSend);
          }
        }

        const respChunks: Buffer[] = [];
        let respCapturedBytes = 0;
        let totalBytes = 0;

        upstreamRes.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          const captureLimit = bufferEntireBody ? MAX_REWRITE_RESPONSE_BYTES : MAX_SNIPPET_CAPTURE_BYTES;
          if (respCapturedBytes < captureLimit) {
            const remaining = captureLimit - respCapturedBytes;
            respChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
            respCapturedBytes += Math.min(chunk.length, remaining);
          }
          if (!bufferEntireBody && !clientRes.writableEnded && !clientRes.destroyed) {
            clientRes.write(chunk);
          }
        });

        upstreamRes.on('error', () => {
          tlsSetup.cleanup();
          if (!clientRes.writableEnded) {
            clientRes.end();
          }
        });

        upstreamRes.on('end', () => {
          tlsSetup.cleanup();
          let finalHeaders = streamedHeaders;
          let finalTags = initialTags;
          let snippet = `[Binary ${totalBytes} bytes]`;

          if (bufferEntireBody) {
            const rawBuf = Buffer.concat(respChunks);
            const decodedBody = decodeCompressedBody(rawBuf, rawRespHeaders['content-encoding']);
            const mrResp = applyResponseMatchReplace(
              { url: effectiveUrl.toString(), headers: rawRespHeaders, body: decodedBody, isTextBody: true },
              mrRules,
            );
            finalHeaders = stripBodyLengthHeaders(mrResp.headers);
            finalTags = [
              ...policy.tags,
              ...mrTags,
              ...mrResp.appliedRules.map((n) => `M&R:${n}`),
              ...tlsSetup.pinTags,
            ];
            if (finalTags.length > 0) {
              finalHeaders['x-prism-tags'] = finalTags.join(', ');
            }
            const outBuf = mrResp.modified ? Buffer.from(mrResp.body, 'utf8') : rawBuf;
            finalHeaders['content-length'] = String(outBuf.length);
            totalBytes = outBuf.length;
            snippet = mrResp.body.slice(0, 4000);
            const outHeaders =
              ctx.protocol === 'h2' ? sanitizeHttp2ResponseHeaders(finalHeaders) : finalHeaders;
            if (!clientRes.writableEnded && !clientRes.destroyed) {
              clientRes.writeHead(upstreamRes.statusCode || 200, outHeaders);
              clientRes.end(outBuf);
            }
          } else {
            if (!clientRes.writableEnded && !clientRes.destroyed) {
              clientRes.end();
            }
            if (isText) {
              const decoded = decodeCompressedBody(
                Buffer.concat(respChunks),
                rawRespHeaders['content-encoding'],
              );
              snippet = decoded.slice(0, 4000);
            }
          }

          this.emitTrafficAsync({
            id,
            timestamp: new Date().toISOString(),
            method: clientReq.method || 'GET',
            url: effectiveUrl.toString(),
            host: effectiveUrl.host,
            path: routePlan.destPath,
            status: upstreamRes.statusCode || 200,
            statusText: upstreamRes.statusMessage || 'OK',
            protocol: ctx.protocol,
            mitmInspected: ctx.mitmInspected,
            type: 'http',
            source: 'proxy',
            route: ctx.mitmInspected ? `Middleman MITM (${ctx.protocol})` : routePlan.routeBase,
            durationMs: Date.now() - startMs,
            sizeBytes: totalBytes,
            requestHeaders: safeLoggedHeaders,
            responseHeaders: finalHeaders,
            requestBody: reqBodySnippet,
            responseBodySnippet: snippet,
            pluginTags: finalTags,
          });
        });
      });

      clientRes.once('close', () => {
        if (!clientRes.writableEnded) {
          upstreamReq.destroy();
          tlsSetup.cleanup();
        }
      });

      upstreamReq.on('error', (err) => {
        tlsSetup.cleanup();
        emitUpstreamError(err, tlsSetup.pinTags);
      });

      if (reqBody.length > 0) {
        upstreamReq.write(reqBody);
      }
      upstreamReq.end();
    };

    if (routePlan.useTunnelForHttp) {
      void openUpstreamProxyTunnel(upstream, routePlan.destHostname, routePlan.destPort)
        .then(({ socket, leftover }) => {
          if (clientRes.destroyed) {
            socket.destroy();
            return;
          }
          if (leftover.length > 0) {
            socket.unshift(leftover);
          }
          dispatchUpstreamRequest(socket);
        })
        .catch((err) => {
          emitUpstreamError(err instanceof Error ? err : new Error(String(err)));
        });
    } else {
      dispatchUpstreamRequest();
    }
  }

  private fulfillMockResponse(params: {
    id: string;
    startMs: number;
    clientReq: http.IncomingMessage;
    clientRes: http.ServerResponse;
    effectiveUrl: URL;
    matchedMock: MockRule;
    mrRules: MatchReplaceRule[];
    mrReqResult: ReturnType<typeof applyRequestMatchReplace>;
    mrTags: string[];
    policy: ReturnType<typeof evaluateProxyHttpPolicies>;
    reqBodySnippet?: string;
    ctx: MitmHttpForwardContext;
  }): void {
    const {
      id,
      startMs,
      clientReq,
      clientRes,
      effectiveUrl,
      matchedMock,
      mrRules,
      mrReqResult,
      mrTags,
      policy,
      reqBodySnippet,
      ctx,
    } = params;

    const delayMs = clampMockDelayMs(matchedMock.delayMs);
    const fulfill = () => {
      if (clientRes.writableEnded || clientRes.destroyed) return;
      const statusCode = clampMockStatusCode(matchedMock.statusCode);
      const mockHeaders = normalizeMockResponseHeaders(matchedMock.responseHeaders);
      const mrMockResp = applyResponseMatchReplace(
        {
          url: effectiveUrl.toString(),
          headers: mockHeaders,
          body: matchedMock.responseBody ?? '',
          isTextBody: true,
        },
        mrRules,
      );
      const allTags = [
        ...policy.tags,
        ...mrTags,
        ...mrMockResp.appliedRules.map((n) => `M&R:${n}`),
        `Mock:${matchedMock.name}`,
      ];
      if (allTags.length > 0) {
        mrMockResp.headers['x-prism-tags'] = allTags.join(', ');
      }
      const bodyStr = mrMockResp.body;
      const bodyBytes = Buffer.byteLength(bodyStr, 'utf8');
      clientRes.writeHead(statusCode, mrMockResp.headers);
      clientRes.end(bodyStr);

      this.emitTrafficAsync({
        id,
        timestamp: new Date().toISOString(),
        method: clientReq.method || 'GET',
        url: effectiveUrl.toString(),
        host: effectiveUrl.host,
        path: effectiveUrl.pathname + effectiveUrl.search,
        status: statusCode,
        statusText: getStatusTextForCode(statusCode),
        protocol: ctx.protocol,
        mitmInspected: ctx.mitmInspected,
        type: 'http',
        source: 'proxy',
        route: `Mock Rule · ${matchedMock.name}`,
        durationMs: Date.now() - startMs,
        sizeBytes: bodyBytes,
        requestHeaders: redactAuthorizationHeaders(mrReqResult.headers, policy.matchedOAuthHeaderName),
        responseHeaders: mrMockResp.headers,
        requestBody: reqBodySnippet,
        responseBodySnippet: bodyStr.slice(0, 4000),
        pluginTags: allTags,
      });
    };

    if (delayMs > 0) {
      const timer = setTimeout(fulfill, delayMs);
      clientRes.once('close', () => clearTimeout(timer));
    } else {
      fulfill();
    }
  }

  private handleConnectTunnel(req: http.IncomingMessage, clientSocket: net.Socket, head: Buffer): void {
    const startMs = Date.now();
    const id = `tun-${++requestCounter}`;
    const target = req.url || '';
    const parsedTarget = parseConnectTarget(target);
    if (!parsedTarget) {
      clientSocket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      clientSocket.destroy();
      return;
    }

    const { host: targetHost, port: targetPort } = parsedTarget;
    const profile = this.getProfile();
    if (!profile) {
      clientSocket.end('HTTP/1.1 423 Locked\r\nConnection: close\r\n\r\n');
      return;
    }
    const ruleOutcome = applyPluginNetworkRules(`https://${target}`, {}, this.getPlugins());

    if (ruleOutcome.blocked) {
      clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      clientSocket.destroy();
      this.emitTrafficAsync({
        id,
        timestamp: new Date().toISOString(),
        method: 'CONNECT',
        url: `https://${target}`,
        host: target,
        path: '/',
        status: 403,
        statusText: 'Tunnel Blocked',
        protocol: 'connect',
        type: 'connect',
        source: 'proxy',
        route: 'Middleman Blocked',
        durationMs: Date.now() - startMs,
        sizeBytes: 0,
        requestHeaders: redactAuthorizationHeaders(sanitizeHttpHeaders(req.headers)),
        responseHeaders: {},
        blocked: true,
        pluginTags: ruleOutcome.tags,
      });
      return;
    }

    // Explicit opt-in HTTPS MITM interception using dynamic leaf TLS cert signed by Local Root CA
    const mitmConfig = this.getMitmConfig();
    if (mitmConfig.mitmEnabled && this.ca) {
      startMitmConnectSession({
        id,
        startMs,
        target,
        targetHost,
        targetPort,
        req,
        clientSocket,
        head,
        ca: this.ca,
        mitmConfig,
        pluginTags: ruleOutcome.tags,
        onHttpRequest: (mitmReq, mitmRes, ctx) => this.handleHttpRequest(mitmReq, mitmRes, ctx),
        onWebSocketUpgrade: (mitmReq, mitmSock, mitmHead, mitmTarget) =>
          relayWebSocketUpgrade(mitmReq, mitmSock, mitmHead, {
            id: `ws-${++requestCounter}`,
            isTls: true,
            mitmTarget,
            wsProxyEnabled: this.getMitmConfig().wsProxyEnabled,
            upstreamCaPem: this.upstreamCaPem,
            emitTraffic: (entry) => this.emitTrafficAsync(entry),
          }),
        emitTraffic: (entry) => this.emitTrafficAsync(entry),
      });
      return;
    }

    const upstream = profile.upstreamProxy;
    if (!validateUpstreamProxy(upstream).valid) {
      clientSocket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
      return;
    }
    const useUpstream = upstream.enabled;
    const routeLabel = useUpstream
      ? `Middleman -> ${formatUpstreamProxyRouteLabel(upstream)}`
      : 'Middleman Tunnel';
    let totalBytes = 0;

    let logged = false;
    const finalizeLog = (status: number, statusText: string) => {
      if (logged) return;
      logged = true;
      this.emitTrafficAsync({
        id,
        timestamp: new Date().toISOString(),
        method: 'CONNECT',
        url: `https://${target}`,
        host: target,
        path: '/',
        status,
        statusText,
        protocol: 'connect',
        type: 'connect',
        source: 'proxy',
        route: routeLabel,
        durationMs: Date.now() - startMs,
        sizeBytes: totalBytes,
        requestHeaders: redactAuthorizationHeaders(sanitizeHttpHeaders(req.headers)),
        responseHeaders: { 'proxy-agent': 'PrismQA-Middleman' },
        pluginTags: ruleOutcome.tags,
      });
    };

    const bindTunnel = (serverSocket: net.Socket, leftover?: Buffer) => {
      if (clientSocket.destroyed) {
        serverSocket.destroy();
        return;
      }

      serverSocket.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
      });
      serverSocket.on('close', () => {
        finalizeLog(200, 'Tunnel Closed');
        if (!clientSocket.destroyed) clientSocket.destroy();
      });
      clientSocket.on('close', () => {
        finalizeLog(200, 'Tunnel Closed');
        if (!serverSocket.destroyed) serverSocket.destroy();
      });
      serverSocket.on('error', (err) => {
        finalizeLog(502, err.message);
        if (!clientSocket.destroyed) clientSocket.destroy();
      });
      clientSocket.on('error', () => {
        if (!serverSocket.destroyed) serverSocket.destroy();
      });

      clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: PrismQA-Middleman\r\n\r\n');
      if (leftover && leftover.length > 0) {
        totalBytes += leftover.length;
        clientSocket.write(leftover);
      }
      if (head.length > 0) {
        serverSocket.write(head);
      }
      serverSocket.pipe(clientSocket);
      clientSocket.pipe(serverSocket);
    };

    if (useUpstream) {
      void openUpstreamProxyTunnel(upstream, targetHost, targetPort)
        .then(({ socket, leftover }) => {
          bindTunnel(socket, leftover);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          finalizeLog(502, msg);
          if (!clientSocket.destroyed) {
            clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
            clientSocket.destroy();
          }
        });
      return;
    }

    const serverSocket = net.connect(targetPort, targetHost, () => {
      bindTunnel(serverSocket);
    });
    serverSocket.on('error', (err) => {
      finalizeLog(502, err.message);
      if (!clientSocket.destroyed) {
        clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        clientSocket.destroy();
      }
    });
    clientSocket.on('error', () => {
      if (!serverSocket.destroyed) serverSocket.destroy();
    });
  }
}
