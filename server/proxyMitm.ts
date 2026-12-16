import type http from 'node:http';
import http2 from 'node:http2';
import net from 'node:net';
import tls from 'node:tls';
import { redactAuthorizationHeaders } from '../src/shared/oauth';
import type { NetworkLogEntry, ProxyMitmConfig } from '../src/shared/types';
import { parseProxyRequestUrl, sanitizeHttpHeaders } from './proxyRequestPipeline';
import { buildWebSocketUpgradePayload } from './proxyTransport';
import type { LocalCertificateAuthority } from './tlsCa';

export interface MitmHttpForwardContext {
  overrideUrl?: string;
  protocol: 'http/1.1' | 'h2';
  mitmInspected: boolean;
}

export interface WebSocketRelayOptions {
  id: string;
  isTls: boolean;
  mitmTarget?: { host: string; port: number };
  wsProxyEnabled: boolean;
  upstreamCaPem?: string;
  emitTraffic: (entry: NetworkLogEntry) => void;
}

/**
 * Relays an HTTP/HTTPS WebSocket `Upgrade` handshake to the upstream origin
 * and logs connection metadata asynchronously.
 */
export function relayWebSocketUpgrade(
  req: http.IncomingMessage,
  clientSocket: net.Socket,
  head: Buffer,
  opts: WebSocketRelayOptions,
): void {
  if (!opts.wsProxyEnabled) {
    clientSocket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }

  const startMs = Date.now();
  const hostHeader =
    req.headers.host || (opts.mitmTarget ? `${opts.mitmTarget.host}:${opts.mitmTarget.port}` : '');
  const parsedUrl = parseProxyRequestUrl(
    opts.isTls ? `https://${hostHeader}${req.url || '/'}` : req.url || '/',
    hostHeader,
  );
  if (!parsedUrl) {
    clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return;
  }

  const wsProtocol = opts.isTls ? 'wss' : 'ws';
  const wsUrl = parsedUrl.toString().replace(/^http/i, 'ws');
  const targetHost = opts.mitmTarget?.host || parsedUrl.hostname;
  const targetPort =
    opts.mitmTarget?.port || (parsedUrl.port ? Number(parsedUrl.port) : opts.isTls ? 443 : 80);
  const reqPath = parsedUrl.pathname + parsedUrl.search;

  const rawHeaders = sanitizeHttpHeaders(req.headers);
  const upgradePayload = buildWebSocketUpgradePayload(reqPath, rawHeaders);

  const sock = opts.isTls
    ? tls.connect({
        host: targetHost,
        port: targetPort,
        servername: net.isIP(targetHost) ? undefined : targetHost,
        rejectUnauthorized: true,
        ...(opts.upstreamCaPem ? { ca: opts.upstreamCaPem } : {}),
      })
    : net.connect(targetPort, targetHost);

  let totalBytes = 0;
  let logged = false;
  const logWs = (status: number, statusText: string) => {
    if (logged) return;
    logged = true;
    opts.emitTraffic({
      id: opts.id,
      timestamp: new Date().toISOString(),
      method: 'GET',
      url: wsUrl,
      host: parsedUrl.host,
      path: reqPath,
      status,
      statusText,
      protocol: wsProtocol,
      mitmInspected: opts.isTls,
      type: 'http',
      source: 'proxy',
      route: opts.isTls ? 'Middleman MITM (wss)' : 'Middleman WS Proxy',
      durationMs: Date.now() - startMs,
      sizeBytes: totalBytes,
      requestHeaders: redactAuthorizationHeaders(rawHeaders),
      responseHeaders: { upgrade: 'websocket', connection: 'Upgrade' },
    });
  };

  sock.once(opts.isTls ? 'secureConnect' : 'connect', () => {
    sock.write(upgradePayload);
    if (head.length > 0) sock.write(head);
    sock.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
    });
    sock.pipe(clientSocket);
    clientSocket.pipe(sock);
    logWs(101, 'Switching Protocols');
  });

  sock.on('error', (err) => {
    logWs(502, err.message);
    if (!clientSocket.destroyed) {
      clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    }
  });
  clientSocket.on('error', () => {
    if (!sock.destroyed) sock.destroy();
  });
  clientSocket.on('close', () => {
    if (!sock.destroyed) sock.destroy();
  });
  sock.on('close', () => {
    if (!clientSocket.destroyed) clientSocket.destroy();
  });
}

export interface MitmConnectOptions {
  id: string;
  startMs: number;
  target: string;
  targetHost: string;
  targetPort: number;
  req: http.IncomingMessage;
  clientSocket: net.Socket;
  head: Buffer;
  ca: LocalCertificateAuthority;
  mitmConfig: ProxyMitmConfig;
  pluginTags: string[];
  onHttpRequest: (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    ctx: MitmHttpForwardContext,
  ) => void;
  onWebSocketUpgrade: (
    req: http.IncomingMessage,
    socket: net.Socket,
    head: Buffer,
    mitmTarget: { host: string; port: number },
  ) => void;
  emitTraffic: (entry: NetworkLogEntry) => void;
}

/**
 * Terminates a CONNECT tunnel with a dynamically signed leaf TLS certificate
 * supporting HTTP/2 + HTTP/1.1 ALPN and WSS upgrades.
 */
export function startMitmConnectSession(opts: MitmConnectOptions): void {
  const {
    id,
    startMs,
    target,
    targetHost,
    targetPort,
    req,
    clientSocket,
    head,
    ca,
    mitmConfig,
    pluginTags,
    onHttpRequest,
    onWebSocketUpgrade,
    emitTraffic,
  } = opts;

  try {
    const leaf = ca.getLeafCertificate(targetHost);
    const fullChain = `${leaf.certPem}\n${ca.getRootCaPem()}`;
    const authority = targetPort === 443 ? targetHost : `${targetHost}:${targetPort}`;

    const mitmServer = http2.createSecureServer({
      allowHTTP1: true,
      key: leaf.keyPem,
      cert: fullChain,
      ALPNProtocols: mitmConfig.http2Enabled ? ['h2', 'http/1.1'] : ['http/1.1'],
    });

    mitmServer.on('request', (mitmReq, mitmRes) => {
      const isH2 = mitmReq.httpVersionMajor >= 2;
      const reqPath = mitmReq.url || '/';
      const fullUrl = `https://${authority}${reqPath}`;
      onHttpRequest(
        mitmReq as unknown as http.IncomingMessage,
        mitmRes as unknown as http.ServerResponse,
        {
          overrideUrl: fullUrl,
          protocol: isH2 ? 'h2' : 'http/1.1',
          mitmInspected: true,
        },
      );
    });

    mitmServer.on('upgrade', (mitmReq, mitmSock, mitmHead) => {
      onWebSocketUpgrade(mitmReq, mitmSock as net.Socket, mitmHead, {
        host: targetHost,
        port: targetPort,
      });
    });

    mitmServer.on('sessionError', () => {
      // Ignore client-aborted HTTP/2 session errors
    });

    mitmServer.on('tlsClientError', () => {
      if (!clientSocket.destroyed) clientSocket.destroy();
    });

    clientSocket.write(
      'HTTP/1.1 200 Connection Established\r\nProxy-Agent: PrismQA-Middleman-MITM\r\n\r\n',
    );
    if (head.length > 0) {
      clientSocket.unshift(head);
    }

    mitmServer.emit('connection', clientSocket);
  } catch (err) {
    emitTraffic({
      id,
      timestamp: new Date().toISOString(),
      method: 'CONNECT',
      url: `https://${target}`,
      host: target,
      path: '/',
      status: 502,
      statusText: `MITM Cert Error: ${err instanceof Error ? err.message : String(err)}`,
      protocol: 'connect',
      type: 'connect',
      source: 'proxy',
      route: 'Middleman MITM (Failed)',
      durationMs: Date.now() - startMs,
      sizeBytes: 0,
      requestHeaders: redactAuthorizationHeaders(sanitizeHttpHeaders(req.headers)),
      responseHeaders: {},
      pluginTags,
    });
    if (!clientSocket.destroyed) {
      clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      clientSocket.destroy();
    }
  }
}
