import type http from 'node:http';
import type http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { buildNodeTlsOptions, getActiveCertificatePins } from '../src/shared/tls';
import type { TlsFingerprintConfig, UpstreamProxyProtocol } from '../src/shared/types';
import { createPinnedCheckServerIdentity } from './tlsPinning';

const HTTP2_HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade',
  'te',
]);

/**
 * Parses an HTTP CONNECT authority string (`host:port`, `host`, or `[::1]:443`).
 */
export function parseConnectTarget(rawTarget: string): { host: string; port: number } | null {
  const trimmed = rawTarget.trim();
  if (!trimmed) return null;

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

/**
 * Decodes gzip, deflate, or brotli response payloads into UTF-8 text with raw fallback.
 */
export function decodeCompressedBody(raw: Buffer, contentEncoding?: string): string {
  const enc = (contentEncoding || '').toLowerCase().trim();
  try {
    if (enc === 'gzip') return zlib.gunzipSync(raw).toString('utf8');
    if (enc === 'deflate') return zlib.inflateSync(raw).toString('utf8');
    if (enc === 'br') return zlib.brotliDecompressSync(raw).toString('utf8');
  } catch {
    // Fallback to raw UTF-8 if stream wasn't actually compressed
  }
  return raw.toString('utf8');
}

export function stripHttp2PseudoHeaders(headers: http2.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key.startsWith(':') || value === undefined) continue;
    out[key] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return out;
}

export function sanitizeHttp2ResponseHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower.startsWith(':') || HTTP2_HOP_BY_HOP_HEADERS.has(lower)) continue;
    out[lower] = value;
  }
  return out;
}

/**
 * Removes `transfer-encoding` and `content-length` headers (case-insensitively)
 * prior to setting an exact rewritten `content-length`.
 */
export function stripBodyLengthHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'transfer-encoding' || lower === 'content-length') continue;
    out[key] = value;
  }
  return out;
}

/**
 * Serializes a client WebSocket upgrade request while stripping proxy hop-by-hop headers.
 */
export function buildWebSocketUpgradePayload(
  reqPath: string,
  rawHeaders: Record<string, string>,
): string {
  const headerLines = [`GET ${reqPath} HTTP/1.1`];
  for (const [key, value] of Object.entries(rawHeaders)) {
    const lower = key.toLowerCase();
    if (lower === 'proxy-connection' || lower === 'proxy-authorization') continue;
    headerLines.push(`${key}: ${value}`);
  }
  return `${headerLines.join('\r\n')}\r\n\r\n`;
}

export interface UpstreamTlsSetup {
  useHttpsTransport: boolean;
  connectionOption: Pick<http.RequestOptions, 'agent' | 'createConnection'>;
  pinTags: string[];
  cleanup: () => void;
}

/**
 * Builds the TLS socket or custom HTTPS agent for an outgoing proxy request,
 * applying the active profile's TLS fingerprint, certificate pins, and optional CA bundle.
 */
export function createUpstreamTlsSetup(params: {
  isHttpsTarget: boolean;
  useUpstream: boolean;
  useTunnelForHttp: boolean;
  upstreamProtocol: UpstreamProxyProtocol;
  destHostname: string;
  targetHostname: string;
  tlsFingerprint?: TlsFingerprintConfig;
  upstreamCaPem?: string;
  tunnelSocket?: net.Socket;
}): UpstreamTlsSetup {
  const {
    isHttpsTarget,
    useUpstream,
    useTunnelForHttp,
    upstreamProtocol,
    destHostname,
    targetHostname,
    tlsFingerprint,
    upstreamCaPem,
    tunnelSocket,
  } = params;

  const pinTags: string[] = [];
  const tlsOpts = isHttpsTarget ? buildNodeTlsOptions(tlsFingerprint) : null;
  const activePins = isHttpsTarget ? getActiveCertificatePins(tlsFingerprint) : [];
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
        ...(upstreamCaPem ? { ca: upstreamCaPem } : {}),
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
      Boolean(upstreamCaPem) ||
      (!useUpstream && Boolean((tlsOpts && (tlsOpts.ciphers || tlsOpts.minVersion)) || activePins.length > 0)) ||
      (useUpstream && upstreamProtocol === 'https');
    if (needsCustomAgent) {
      customHttpsAgent = new https.Agent({
        keepAlive: false,
        rejectUnauthorized: true,
        ...(upstreamCaPem ? { ca: upstreamCaPem } : {}),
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

  const connectionOption: Pick<http.RequestOptions, 'agent' | 'createConnection'> = tunneledConnSocket
    ? { createConnection: () => tunneledConnSocket! }
    : customHttpsAgent
      ? { agent: customHttpsAgent }
      : {};

  return {
    useHttpsTransport,
    connectionOption,
    pinTags,
    cleanup: () => {
      if (customHttpsAgent) customHttpsAgent.destroy();
      if (tunneledConnSocket && !tunneledConnSocket.destroyed) {
        tunneledConnSocket.destroy();
      }
    },
  };
}
