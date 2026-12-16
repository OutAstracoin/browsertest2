import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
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
  applyPluginNetworkRules,
  buildProfileExtraHeaders,
  normalizeUpstreamProxyProtocol,
  validateUpstreamProxy,
} from '../src/shared/rules';
import { buildNodeTlsOptions, getActiveCertificatePins } from '../src/shared/tls';
import { createPinnedCheckServerIdentity } from './tlsPinning';
import {
  formatUpstreamProxyRouteLabel,
  openUpstreamProxyTunnel,
  upstreamProxyAuthorization,
  upstreamProxyHost,
} from './upstreamProxy';
import type {
  BrowserProfile,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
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
  private readonly clients = new Set<net.Socket>();
  private getProfile: () => BrowserProfile | null;
  private getPlugins: () => PluginDefinition[];
  private getOAuthTokens: () => OAuthTokenEntry[];
  private getMockRules: () => MockRule[];
  private getProxyHeaderRules: () => ProxyHeaderRule[];

  constructor(
    getProfile: () => BrowserProfile | null,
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
    this.server.on('connection', (socket) => {
      this.clients.add(socket);
      socket.once('close', () => this.clients.delete(socket));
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

  public disconnectClients(): void {
    // CONNECT sockets are detached from HTTP's normal keep-alive tracking.
    for (const socket of this.clients) socket.destroy();
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    this.disconnectClients();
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
    if (!profile) {
      clientRes.writeHead(423).end('Vault locked.');
      return;
    }
    const plugins = this.getPlugins();
    const baseHeaders = sanitizeHeaders(clientReq.headers);
    delete baseHeaders['proxy-connection'];
    delete baseHeaders['proxy-authorization'];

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
        requestHeaders: redactAuthorizationHeaders(ruleOutcome.headers, oauthOutcome.matchedToken?.headerName),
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
      if (clientRes.destroyed) return;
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
            requestHeaders: redactAuthorizationHeaders(ruleOutcome.headers, oauthOutcome.matchedToken?.headerName),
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
      if (!validateUpstreamProxy(upstream).valid) {
        clientRes.writeHead(502).end('Invalid upstream proxy settings. Check the active profile.');
        return;
      }
      const useUpstream = upstream.enabled;
      const upstreamProtocol = normalizeUpstreamProxyProtocol(upstream.protocol);
      const routeBase = useUpstream
        ? `Middleman -> ${formatUpstreamProxyRouteLabel(upstream)}`
        : 'Middleman Direct';

      const forwardHeaders: Record<string, string> = { ...ruleOutcome.headers };
      // Only this hop's configured proxy may receive its credentials.
      for (const name of Object.keys(forwardHeaders)) {
        if (name.toLowerCase() === 'proxy-authorization') delete forwardHeaders[name];
      }
      const destHostname = parsedUrl.hostname;
      const destPort = parsedUrl.port ? Number(parsedUrl.port) : parsedUrl.protocol === 'https:' ? 443 : 80;
      const destPath = parsedUrl.pathname + parsedUrl.search;
      const isHttpsTarget = parsedUrl.protocol === 'https:';
      const useTunnelForHttp =
        useUpstream &&
        (upstreamProtocol === 'socks4' || upstreamProtocol === 'socks5' || isHttpsTarget);

      let targetHostname = destHostname;
      let targetPort = destPort;
      let requestPath = destPath;

      if (useUpstream && !useTunnelForHttp) {
        targetHostname = upstreamProxyHost(upstream);
        targetPort = upstream.port;
        requestPath = parsedUrl.toString();
        const auth = upstreamProxyAuthorization(upstream);
        if (auth) forwardHeaders['proxy-authorization'] = auth;
      }

      const safeLoggedHeaders = redactAuthorizationHeaders(forwardHeaders, oauthOutcome.matchedToken?.headerName);
      const tlsOpts = isHttpsTarget ? buildNodeTlsOptions(profile.tlsFingerprint) : null;
      const activePins = isHttpsTarget ? getActiveCertificatePins(profile.tlsFingerprint) : [];
      const pinTags: string[] = [];
      const pinCheckIdentity =
        activePins.length > 0
          ? createPinnedCheckServerIdentity(activePins, (evaluation) => {
              if (evaluation.status === 'matched') {
                pinTags.push(`TLS-Pin:Matched(${evaluation.hostPattern})`);
              } else if (evaluation.status === 'mismatch-report-only') {
                pinTags.push(`TLS-Pin:ReportMismatch(${evaluation.hostPattern})`);
              } else if (evaluation.status === 'mismatch-enforced') {
                pinTags.push(`TLS-Pin:Blocked(${evaluation.hostPattern})`);
              }
            })
          : undefined;

      const emitUpstreamError = (err: Error) => {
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
          path: destPath,
          status: 502,
          statusText: 'Bad Gateway',
          type: 'http',
          source: 'proxy',
          route: `${routeBase} (Failed)`,
          durationMs: Date.now() - startMs,
          sizeBytes: 0,
          requestHeaders: safeLoggedHeaders,
          responseHeaders: {},
          responseBodySnippet: err.message,
          pluginTags: [...ruleOutcome.tags, ...pinTags],
        } satisfies NetworkLogEntry);
      };

      const dispatchUpstreamRequest = (tunnelSocket?: net.Socket) => {
        const useHttpsTransport = useTunnelForHttp
          ? isHttpsTarget
          : useUpstream
            ? upstreamProtocol === 'https'
            : isHttpsTarget;

        let customHttpsAgent: https.Agent | undefined;
        let tunneledConnSocket: net.Socket | undefined;

        if (tunnelSocket) {
          if (isHttpsTarget) {
            tunneledConnSocket = tls.connect({
              socket: tunnelSocket,
              servername: net.isIP(destHostname) ? undefined : destHostname,
              rejectUnauthorized: true,
              minVersion: tlsOpts?.minVersion,
              maxVersion: tlsOpts?.maxVersion,
              ciphers: tlsOpts?.ciphers,
              ecdhCurve: tlsOpts?.ecdhCurve,
              sigalgs: tlsOpts?.sigalgs,
              ALPNProtocols: tlsOpts?.ALPNProtocols,
              ...(pinCheckIdentity ? { checkServerIdentity: pinCheckIdentity } : {}),
            });
          } else {
            tunneledConnSocket = tunnelSocket;
          }
        } else if (useHttpsTransport) {
          const needsCustomAgent =
            (!useUpstream && Boolean((tlsOpts && (tlsOpts.ciphers || tlsOpts.minVersion)) || activePins.length > 0)) ||
            (useUpstream && upstreamProtocol === 'https');
          if (needsCustomAgent) {
            customHttpsAgent = new https.Agent({
              keepAlive: false,
              rejectUnauthorized: true,
              ...(!useUpstream
                ? {
                    minVersion: tlsOpts?.minVersion,
                    maxVersion: tlsOpts?.maxVersion,
                    ciphers: tlsOpts?.ciphers,
                    ecdhCurve: tlsOpts?.ecdhCurve,
                    sigalgs: tlsOpts?.sigalgs,
                    ALPNProtocols: tlsOpts?.ALPNProtocols,
                    ...(pinCheckIdentity ? { checkServerIdentity: pinCheckIdentity } : {}),
                  }
                : { servername: net.isIP(targetHostname) ? '' : targetHostname }),
            });
          }
        }

        const cleanupAgent = () => {
          if (customHttpsAgent) customHttpsAgent.destroy();
          if (tunneledConnSocket && !tunneledConnSocket.destroyed) {
            tunneledConnSocket.destroy();
          }
        };

        const transport = useHttpsTransport ? https : http;
        // Node creates a fresh agent for agent: false, bypassing the tunnel's createConnection.
        const reqOptions: http.RequestOptions = {
          hostname: targetHostname,
          port: targetPort,
          method: clientReq.method,
          path: requestPath,
          headers: forwardHeaders,
          ...(tunneledConnSocket
            ? { createConnection: () => tunneledConnSocket }
            : customHttpsAgent
              ? { agent: customHttpsAgent }
              : {}),
        };

        const upstreamReq = transport.request(reqOptions, (upstreamRes) => {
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
              path: destPath,
              status: upstreamRes.statusCode || 200,
              statusText: upstreamRes.statusMessage || 'OK',
              type: 'http',
              source: 'proxy',
              route: routeBase,
              durationMs: Date.now() - startMs,
              sizeBytes: totalBytes,
              requestHeaders: safeLoggedHeaders,
              responseHeaders: respHeaders,
              requestBody: reqBodySnippet,
              responseBodySnippet: snippet,
              pluginTags: [...ruleOutcome.tags, ...pinTags],
            } satisfies NetworkLogEntry);
          });
        });

        clientRes.once('close', () => {
          if (!clientRes.writableEnded) {
            upstreamReq.destroy();
            cleanupAgent();
          }
        });

        upstreamReq.on('error', (err) => {
          cleanupAgent();
          emitUpstreamError(err);
        });

        if (reqBody.length > 0) {
          upstreamReq.write(reqBody);
        }
        upstreamReq.end();
      };

      if (useTunnelForHttp) {
        void openUpstreamProxyTunnel(upstream, destHostname, destPort)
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
    if (!profile) {
      clientSocket.end('HTTP/1.1 423 Locked\r\nConnection: close\r\n\r\n');
      return;
    }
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
        requestHeaders: redactAuthorizationHeaders(sanitizeHeaders(req.headers)),
        responseHeaders: {},
        blocked: true,
        pluginTags: ruleOutcome.tags,
      } satisfies NetworkLogEntry);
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
        route: routeLabel,
        durationMs: Date.now() - startMs,
        sizeBytes: totalBytes,
        requestHeaders: redactAuthorizationHeaders(sanitizeHeaders(req.headers)),
        responseHeaders: { 'proxy-agent': 'PrismQA-Middleman' },
        pluginTags: ruleOutcome.tags,
      } satisfies NetworkLogEntry);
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

export { probeUpstreamProxyProtocol as testUpstreamProxyConnectivity } from './upstreamProxy';
