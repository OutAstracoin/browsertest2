import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import {
  clampMockDelayMs,
  clampMockStatusCode,
  getStatusTextForCode,
  matchMockRule,
  normalizeMockResponseHeaders,
} from '../src/shared/mockRules';
import { injectOAuthTokenHeader, redactAuthorizationHeaders } from '../src/shared/oauth';
import { applyProxyHeaderRules } from '../src/shared/proxyHeaders';
import { applyPluginNetworkRules, buildProfileExtraHeaders, validateUpstreamProxy } from '../src/shared/rules';
import { buildNodeTlsOptions, getActiveCertificatePins } from '../src/shared/tls';
import { createPinnedCheckServerIdentity } from './tlsPinning';
import type {
  BrowserProfile,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  UpstreamProxyConfig,
} from '../src/shared/types';

let requestCounter = 0;

function sanitizeHeaders(raw: http.IncomingHttpHeaders | Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

const MAX_FORWARD_BODY_BYTES = 5 * 1024 * 1024;
const MAX_SNIPPET_CAPTURE_BYTES = 8192;
const MAX_CONNECT_HANDSHAKE_BYTES = 16384;

export function parseConnectTarget(rawTarget: string): { host: string; port: number } | null {
  const trimmed = rawTarget.trim();
  if (!trimmed) return null;

  // Handle IPv6 bracketed literals like [::1]:443
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return null;
    const host = trimmed.slice(1, closeIdx);
    const rest = trimmed.slice(closeIdx + 1);
    const port = rest.startsWith(':') ? Number(rest.slice(1)) : 443;
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { host, port };
  }

  const lastColon = trimmed.lastIndexOf(':');
  const host = lastColon === -1 ? trimmed : trimmed.slice(0, lastColon);
  const port = lastColon === -1 ? 443 : Number(trimmed.slice(lastColon + 1));
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

export class MiddlemanProxyServer extends EventEmitter {
  private server: http.Server | null = null;
  private port = 0;
  private getProfile: () => BrowserProfile;
  private getPlugins: () => PluginDefinition[];
  private getOAuthTokens: () => OAuthTokenEntry[];
  private getMockRules: () => MockRule[];
  private getProxyHeaderRules: () => ProxyHeaderRule[];

  constructor(
    getProfile: () => BrowserProfile,
    getPlugins: () => PluginDefinition[],
    getOAuthTokens: () => OAuthTokenEntry[] = () => [],
    getMockRules: () => MockRule[] = () => [],
    getProxyHeaderRules: () => ProxyHeaderRule[] = () => [],
  ) {
    super();
    this.getProfile = getProfile;
    this.getPlugins = getPlugins;
    this.getOAuthTokens = getOAuthTokens;
    this.getMockRules = getMockRules;
    this.getProxyHeaderRules = getProxyHeaderRules;
  }

  public async start(): Promise<number> {
    if (this.server && this.port > 0) return this.port;

    this.server = http.createServer((req, res) => {
      this.handleHttpRequest(req, res);
    });

    this.server.on('connect', (req, clientSocket, head) => {
      this.handleConnectTunnel(req, clientSocket as net.Socket, head);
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

  public async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => {
      this.server!.close(() => resolve());
    });
    this.server = null;
    this.port = 0;
  }

  private handleHttpRequest(clientReq: http.IncomingMessage, clientRes: http.ServerResponse): void {
    const startMs = Date.now();
    const id = `px-${++requestCounter}`;
    const rawUrl = clientReq.url || '/';

    let parsedUrl: URL;
    try {
      if (/^https?:\/\//i.test(rawUrl)) {
        parsedUrl = new URL(rawUrl);
      } else {
        const host = clientReq.headers.host || '127.0.0.1:3000';
        parsedUrl = new URL(`http://${host}${rawUrl}`);
      }
    } catch {
      clientRes.writeHead(400, { 'Content-Type': 'text/plain' });
      clientRes.end('Malformed proxy request URL');
      return;
    }

    const profile = this.getProfile();
    const plugins = this.getPlugins();
    const baseHeaders = sanitizeHeaders(clientReq.headers);
    delete baseHeaders['proxy-connection'];

    // Apply profile custom headers & challenge staging bypass header
    const profileHeaders = buildProfileExtraHeaders(profile);
    const mergedHeaders: Record<string, string> = {
      ...baseHeaders,
      ...profileHeaders,
    };
    if (profile.userAgent) {
      mergedHeaders['user-agent'] = profile.userAgent;
    }

    const oauthTokens = this.getOAuthTokens();
    const oauthOutcome = injectOAuthTokenHeader(parsedUrl.toString(), mergedHeaders, oauthTokens);

    const persistentHeaderOutcome = applyProxyHeaderRules(
      parsedUrl.toString(),
      oauthOutcome.headers,
      this.getProxyHeaderRules(),
    );

    const ruleOutcome = applyPluginNetworkRules(parsedUrl.toString(), persistentHeaderOutcome.headers, plugins);
    if (oauthOutcome.matchedToken && !ruleOutcome.tags.includes(`OAuth:${oauthOutcome.matchedToken.name}`)) {
      ruleOutcome.tags.push(`OAuth:${oauthOutcome.matchedToken.name}`);
    }
    for (const hdrRule of persistentHeaderOutcome.matchedRules) {
      const tag = `Hdr:${hdrRule.name}`;
      if (!ruleOutcome.tags.includes(tag)) {
        ruleOutcome.tags.push(tag);
      }
    }
    if (ruleOutcome.blocked) {
      const durationMs = Date.now() - startMs;
      clientRes.writeHead(403, { 'Content-Type': 'application/json', 'X-Prism-Blocked': 'true' });
      const body = JSON.stringify({ error: 'Request blocked by PrismQA plugin rule', url: parsedUrl.toString() });
      clientRes.end(body);
      this.emit('traffic', {
        id,
        timestamp: new Date().toISOString(),
        method: clientReq.method || 'GET',
        url: parsedUrl.toString(),
        host: parsedUrl.host,
        path: parsedUrl.pathname + parsedUrl.search,
        status: 403,
        statusText: 'Blocked by Plugin',
        type: 'http',
        source: 'proxy',
        route: 'Middleman Blocked',
        durationMs,
        sizeBytes: Buffer.byteLength(body),
        requestHeaders: redactAuthorizationHeaders(ruleOutcome.headers),
        responseHeaders: { 'content-type': 'application/json', 'x-prism-blocked': 'true' },
        responseBodySnippet: body,
        blocked: true,
        pluginTags: ruleOutcome.tags,
      } satisfies NetworkLogEntry);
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
      if (bodyTooLarge) {
        if (!clientRes.headersSent) {
          clientRes.writeHead(413, { 'Content-Type': 'application/json' });
          clientRes.end(JSON.stringify({ error: 'Proxy request payload exceeds 5MB buffer limit' }));
        }
        return;
      }

      const reqBody = reqBodyChunks.length > 0 ? Buffer.concat(reqBodyChunks) : Buffer.alloc(0);
      const reqBodySnippet = reqBody.length > 0 ? reqBody.subarray(0, 2048).toString('utf8').slice(0, 2000) : undefined;

      // Evaluate enabled Mock Rules before forwarding upstream
      const matchedMock = matchMockRule(
        parsedUrl.toString(),
        clientReq.method || 'GET',
        this.getMockRules(),
      );
      if (matchedMock) {
        const delayMs = clampMockDelayMs(matchedMock.delayMs);
        const fulfillMock = () => {
          if (clientRes.writableEnded || clientRes.destroyed) return;
          const statusCode = clampMockStatusCode(matchedMock.statusCode);
          const mockHeaders = normalizeMockResponseHeaders(matchedMock.responseHeaders);
          if (ruleOutcome.tags.length > 0) {
            mockHeaders['x-prism-tags'] = ruleOutcome.tags.join(', ');
          }
          const bodyStr = matchedMock.responseBody ?? '';
          const bodyBytes = Buffer.byteLength(bodyStr, 'utf8');
          clientRes.writeHead(statusCode, mockHeaders);
          clientRes.end(bodyStr);

          this.emit('traffic', {
            id,
            timestamp: new Date().toISOString(),
            method: clientReq.method || 'GET',
            url: parsedUrl.toString(),
            host: parsedUrl.host,
            path: parsedUrl.pathname + parsedUrl.search,
            status: statusCode,
            statusText: getStatusTextForCode(statusCode),
            type: 'http',
            source: 'proxy',
            route: `Mock Rule · ${matchedMock.name}`,
            durationMs: Date.now() - startMs,
            sizeBytes: bodyBytes,
            requestHeaders: redactAuthorizationHeaders(ruleOutcome.headers),
            responseHeaders: mockHeaders,
            requestBody: reqBodySnippet,
            responseBodySnippet: bodyStr.slice(0, 4000),
            pluginTags: [...ruleOutcome.tags, `Mock:${matchedMock.name}`],
          } satisfies NetworkLogEntry);
        };
        if (delayMs > 0) {
          const timer = setTimeout(fulfillMock, delayMs);
          clientRes.once('close', () => clearTimeout(timer));
        } else {
          fulfillMock();
        }
        return;
      }

      const upstream = profile.upstreamProxy;
      const useUpstream = upstream.enabled && validateUpstreamProxy(upstream).valid;

      const forwardHeaders: Record<string, string> = { ...ruleOutcome.headers };
      let targetHostname = parsedUrl.hostname;
      let targetPort = parsedUrl.port ? Number(parsedUrl.port) : parsedUrl.protocol === 'https:' ? 443 : 80;
      let requestPath = parsedUrl.pathname + parsedUrl.search;
      const isHttpsTarget = !useUpstream && parsedUrl.protocol === 'https:';

      if (useUpstream) {
        targetHostname = upstream.host;
        targetPort = upstream.port;
        requestPath = parsedUrl.toString();
        if (upstream.username) {
          const token = Buffer.from(`${upstream.username}:${upstream.password || ''}`).toString('base64');
          forwardHeaders['proxy-authorization'] = `Basic ${token}`;
        }
      }

      const safeLoggedHeaders = redactAuthorizationHeaders(forwardHeaders);
      const tlsOpts = isHttpsTarget ? buildNodeTlsOptions(profile.tlsFingerprint) : null;
      const activePins = isHttpsTarget ? getActiveCertificatePins(profile.tlsFingerprint) : [];
      const pinTags: string[] = [];
      const needsCustomHttpsAgent =
        isHttpsTarget && Boolean((tlsOpts && (tlsOpts.ciphers || tlsOpts.minVersion)) || activePins.length > 0);
      const customHttpsAgent = needsCustomHttpsAgent
        ? new https.Agent({
            keepAlive: false,
            rejectUnauthorized: true,
            minVersion: tlsOpts?.minVersion,
            maxVersion: tlsOpts?.maxVersion,
            ciphers: tlsOpts?.ciphers,
            ecdhCurve: tlsOpts?.ecdhCurve,
            sigalgs: tlsOpts?.sigalgs,
            ALPNProtocols: tlsOpts?.ALPNProtocols,
            ...(activePins.length > 0
              ? {
                  checkServerIdentity: createPinnedCheckServerIdentity(activePins, (evaluation) => {
                    if (evaluation.status === 'matched') {
                      pinTags.push(`TLS-Pin:Matched(${evaluation.hostPattern})`);
                    } else if (evaluation.status === 'mismatch-report-only') {
                      pinTags.push(`TLS-Pin:ReportMismatch(${evaluation.hostPattern})`);
                    } else if (evaluation.status === 'mismatch-enforced') {
                      pinTags.push(`TLS-Pin:Blocked(${evaluation.hostPattern})`);
                    }
                  }),
                }
              : {}),
          })
        : undefined;

      const cleanupAgent = () => {
        if (customHttpsAgent) {
          customHttpsAgent.destroy();
        }
      };

      const transport = isHttpsTarget ? https : http;
      const upstreamReq = transport.request(
        {
          hostname: targetHostname,
          port: targetPort,
          method: clientReq.method,
          path: requestPath,
          headers: forwardHeaders,
          ...(customHttpsAgent ? { agent: customHttpsAgent } : {}),
        },
        (upstreamRes) => {
          const respHeaders = sanitizeHeaders(upstreamRes.headers);
          if (ruleOutcome.tags.length > 0) {
            respHeaders['x-prism-tags'] = ruleOutcome.tags.join(', ');
          }
          if (!clientRes.writableEnded && !clientRes.destroyed) {
            clientRes.writeHead(upstreamRes.statusCode || 200, respHeaders);
          }

          const respChunks: Buffer[] = [];
          let respCapturedBytes = 0;
          let totalBytes = 0;

          upstreamRes.on('data', (chunk: Buffer) => {
            totalBytes += chunk.length;
            if (respCapturedBytes < MAX_SNIPPET_CAPTURE_BYTES) {
              const remaining = MAX_SNIPPET_CAPTURE_BYTES - respCapturedBytes;
              respChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
              respCapturedBytes += Math.min(chunk.length, remaining);
            }
            if (!clientRes.writableEnded && !clientRes.destroyed) {
              clientRes.write(chunk);
            }
          });

          upstreamRes.on('error', () => {
            cleanupAgent();
            if (!clientRes.writableEnded) {
              clientRes.end();
            }
          });

          upstreamRes.on('end', () => {
            cleanupAgent();
            if (!clientRes.writableEnded && !clientRes.destroyed) {
              clientRes.end();
            }
            const contentType = respHeaders['content-type'] || '';
            const isText = /json|text|javascript|xml|html|css/i.test(contentType);
            const snippet = isText
              ? Buffer.concat(respChunks).toString('utf8').slice(0, 4000)
              : `[Binary ${totalBytes} bytes]`;

            this.emit('traffic', {
              id,
              timestamp: new Date().toISOString(),
              method: clientReq.method || 'GET',
              url: parsedUrl.toString(),
              host: parsedUrl.host,
              path: parsedUrl.pathname + parsedUrl.search,
              status: upstreamRes.statusCode || 200,
              statusText: upstreamRes.statusMessage || 'OK',
              type: 'http',
              source: 'proxy',
              route: useUpstream ? `Middleman -> ${upstream.host}:${upstream.port}` : 'Middleman Direct',
              durationMs: Date.now() - startMs,
              sizeBytes: totalBytes,
              requestHeaders: safeLoggedHeaders,
              responseHeaders: respHeaders,
              requestBody: reqBodySnippet,
              responseBodySnippet: snippet,
              pluginTags: [...ruleOutcome.tags, ...pinTags],
            } satisfies NetworkLogEntry);
          });
        },
      );

      clientRes.once('close', () => {
        if (!clientRes.writableEnded) {
          upstreamReq.destroy();
          cleanupAgent();
        }
      });

      upstreamReq.on('error', (err) => {
        cleanupAgent();
        if (!clientRes.headersSent && !clientRes.destroyed) {
          clientRes.writeHead(502, { 'Content-Type': 'application/json' });
          clientRes.end(JSON.stringify({ error: `Proxy upstream error: ${err.message}` }));
        }
        this.emit('traffic', {
          id,
          timestamp: new Date().toISOString(),
          method: clientReq.method || 'GET',
          url: parsedUrl.toString(),
          host: parsedUrl.host,
          path: parsedUrl.pathname + parsedUrl.search,
          status: 502,
          statusText: 'Bad Gateway',
          type: 'http',
          source: 'proxy',
          route: useUpstream ? `Middleman -> ${upstream.host}:${upstream.port} (Failed)` : 'Middleman Direct (Failed)',
          durationMs: Date.now() - startMs,
          sizeBytes: 0,
          requestHeaders: safeLoggedHeaders,
          responseHeaders: {},
          responseBodySnippet: err.message,
          pluginTags: [...ruleOutcome.tags, ...pinTags],
        } satisfies NetworkLogEntry);
      });

      if (reqBody.length > 0) {
        upstreamReq.write(reqBody);
      }
      upstreamReq.end();
    });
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
    const plugins = this.getPlugins();
    const ruleOutcome = applyPluginNetworkRules(`https://${target}`, {}, plugins);

    if (ruleOutcome.blocked) {
      clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      clientSocket.destroy();
      this.emit('traffic', {
        id,
        timestamp: new Date().toISOString(),
        method: 'CONNECT',
        url: `https://${target}`,
        host: target,
        path: '/',
        status: 403,
        statusText: 'Tunnel Blocked',
        type: 'connect',
        source: 'proxy',
        route: 'Middleman Blocked',
        durationMs: Date.now() - startMs,
        sizeBytes: 0,
        requestHeaders: sanitizeHeaders(req.headers),
        responseHeaders: {},
        blocked: true,
        pluginTags: ruleOutcome.tags,
      } satisfies NetworkLogEntry);
      return;
    }

    const upstream = profile.upstreamProxy;
    const useUpstream = upstream.enabled && validateUpstreamProxy(upstream).valid;
    let totalBytes = 0;

    const connectHost = useUpstream ? upstream.host : targetHost;
    const connectPort = useUpstream ? upstream.port : targetPort;

    const serverSocket = net.connect(connectPort, connectHost, () => {
      if (useUpstream) {
        let connectReq = `CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\nHost: ${targetHost}:${targetPort}\r\n`;
        if (upstream.username) {
          const auth = Buffer.from(`${upstream.username}:${upstream.password || ''}`).toString('base64');
          connectReq += `Proxy-Authorization: Basic ${auth}\r\n`;
        }
        connectReq += '\r\n';
        serverSocket.write(connectReq);
      } else {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: PrismQA-Middleman\r\n\r\n');
        if (head.length > 0) serverSocket.write(head);
        serverSocket.pipe(clientSocket);
        clientSocket.pipe(serverSocket);
      }
    });

    if (useUpstream) {
      let handshakeBuf = Buffer.alloc(0);
      const onHandshakeData = (chunk: Buffer) => {
        handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
        const headerEnd = handshakeBuf.indexOf('\r\n\r\n');
        if (headerEnd === -1) {
          if (handshakeBuf.length > MAX_CONNECT_HANDSHAKE_BYTES) {
            serverSocket.off('data', onHandshakeData);
            clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
            clientSocket.destroy();
            serverSocket.destroy();
          }
          return;
        }

        serverSocket.off('data', onHandshakeData);
        const headerText = handshakeBuf.subarray(0, headerEnd).toString('utf8');
        const statusLine = headerText.split('\r\n', 1)[0] || '';
        if (/^HTTP\/\d\.\d\s+200\b/i.test(statusLine)) {
          clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: PrismQA-Middleman\r\n\r\n');
          const remaining = handshakeBuf.subarray(headerEnd + 4);
          if (remaining.length > 0) clientSocket.write(remaining);
          if (head.length > 0) serverSocket.write(head);
          serverSocket.pipe(clientSocket);
          clientSocket.pipe(serverSocket);
        } else {
          clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
          clientSocket.destroy();
          serverSocket.destroy();
        }
      };
      serverSocket.on('data', onHandshakeData);
    }

    serverSocket.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
    });

    let logged = false;
    const finalizeLog = (status: number, statusText: string) => {
      if (logged) return;
      logged = true;
      this.emit('traffic', {
        id,
        timestamp: new Date().toISOString(),
        method: 'CONNECT',
        url: `https://${target}`,
        host: target,
        path: '/',
        status,
        statusText,
        type: 'connect',
        source: 'proxy',
        route: useUpstream ? `Middleman -> ${upstream.host}:${upstream.port}` : 'Middleman Tunnel',
        durationMs: Date.now() - startMs,
        sizeBytes: totalBytes,
        requestHeaders: sanitizeHeaders(req.headers),
        responseHeaders: { 'proxy-agent': 'PrismQA-Middleman' },
        pluginTags: ruleOutcome.tags,
      } satisfies NetworkLogEntry);
    };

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
  }
}

export async function testUpstreamProxyConnectivity(config: UpstreamProxyConfig): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  const check = validateUpstreamProxy(config);
  if (!check.valid) {
    return { ok: false, latencyMs: 0, message: check.error || 'Invalid configuration' };
  }
  if (!config.enabled) {
    return { ok: true, latencyMs: 0, message: 'Direct middleman routing is active (upstream proxy disabled).' };
  }
  const start = Date.now();
  return new Promise((resolve) => {
    const socket = net.connect({ host: config.host, port: config.port, timeout: 4000 }, () => {
      const latencyMs = Date.now() - start;
      socket.destroy();
      resolve({
        ok: true,
        latencyMs,
        message: `Connected to upstream proxy ${config.host}:${config.port} in ${latencyMs}ms.`,
      });
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ ok: false, latencyMs: Date.now() - start, message: 'Connection timed out after 4000ms.' });
    });
    socket.on('error', (err) => {
      resolve({ ok: false, latencyMs: Date.now() - start, message: `Connection failed: ${err.message}` });
    });
  });
}
