import type net from 'node:net';
import { normalizeUpstreamProxyProtocol, validateUpstreamProxy } from '../src/shared/rules';
import type { ProxyTestResult, UpstreamProxyConfig } from '../src/shared/types';
import {
  connectRawSocket,
  encodeIpv6ToBuffer,
  performHttpConnectHandshake,
  performSocks4Handshake,
  performSocks5AuthHandshake,
  performSocks5ConnectHandshake,
  SocketBufferedReader,
  upstreamProxyAuthorization,
  upstreamProxyHost,
} from './upstreamHandshakes';

export { encodeIpv6ToBuffer, upstreamProxyAuthorization, upstreamProxyHost };

export function formatUpstreamProxyRouteLabel(config: UpstreamProxyConfig): string {
  const proto = normalizeUpstreamProxyProtocol(config.protocol);
  return `${proto}://${config.host}:${config.port}`;
}

export async function openUpstreamProxyTunnel(
  config: UpstreamProxyConfig,
  destHost: string,
  destPort: number,
  options?: { timeoutMs?: number; tlsRejectUnauthorized?: boolean },
): Promise<{ socket: net.Socket; leftover: Buffer }> {
  const check = validateUpstreamProxy(config);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid upstream proxy configuration');
  }
  const cleanDestHost = destHost.trim();
  if (!cleanDestHost || /[\r\n\0\s]/.test(cleanDestHost)) {
    throw new Error('Invalid destination host for upstream proxy tunnel');
  }
  if (!Number.isInteger(destPort) || destPort < 1 || destPort > 65535) {
    throw new Error('Destination port must be an integer between 1 and 65535');
  }
  const protocol = normalizeUpstreamProxyProtocol(config.protocol);
  const timeoutMs = options?.timeoutMs ?? 8000;
  const deadlineMs = Date.now() + timeoutMs;

  const socket = await connectRawSocket(
    upstreamProxyHost(config),
    Number(config.port),
    protocol === 'https',
    timeoutMs,
    options?.tlsRejectUnauthorized ?? true,
  );

  const reader = new SocketBufferedReader(socket);
  try {
    if (protocol === 'http' || protocol === 'https') {
      await performHttpConnectHandshake(socket, reader, config, cleanDestHost, destPort, deadlineMs);
    } else if (protocol === 'socks4') {
      await performSocks4Handshake(socket, reader, config, cleanDestHost, destPort, deadlineMs);
    } else if (protocol === 'socks5') {
      await performSocks5ConnectHandshake(socket, reader, config, cleanDestHost, destPort, deadlineMs);
    }
    const leftover = reader.detach();
    return { socket, leftover };
  } catch (err) {
    reader.detach();
    if (!socket.destroyed) socket.destroy();
    throw err;
  }
}

export async function probeUpstreamProxyProtocol(
  config: UpstreamProxyConfig,
  options?: { timeoutMs?: number; tlsRejectUnauthorized?: boolean },
): Promise<ProxyTestResult> {
  const check = validateUpstreamProxy(config);
  if (!check.valid) {
    return { ok: false, latencyMs: 0, message: check.error || 'Invalid configuration' };
  }
  if (!config.enabled) {
    return {
      ok: true,
      latencyMs: 0,
      message: 'Direct middleman routing is active (upstream proxy disabled).',
    };
  }

  const protocol = normalizeUpstreamProxyProtocol(config.protocol);
  const timeoutMs = options?.timeoutMs ?? 4000;
  const start = Date.now();
  const deadlineMs = start + timeoutMs;

  let socket: net.Socket | null = null;
  let reader: SocketBufferedReader | null = null;
  try {
    socket = await connectRawSocket(
      upstreamProxyHost(config),
      Number(config.port),
      protocol === 'https',
      timeoutMs,
      options?.tlsRejectUnauthorized ?? true,
    );

    if (protocol === 'socks5') {
      reader = new SocketBufferedReader(socket);
      const { authMethod } = await performSocks5AuthHandshake(socket, reader, config, deadlineMs);
      const latencyMs = Date.now() - start;
      reader.detach();
      socket.destroy();
      const authNote = authMethod === 'userpass' ? ' (RFC 1929 auth verified)' : ' (no-auth accepted)';
      return {
        ok: true,
        latencyMs,
        message: `SOCKS5 handshake succeeded on ${config.host}:${config.port}${authNote} in ${latencyMs}ms.`,
      };
    }

    const latencyMs = Date.now() - start;
    socket.destroy();
    if (protocol === 'https') {
      return {
        ok: true,
        latencyMs,
        message: `HTTPS proxy TLS handshake succeeded on ${config.host}:${config.port} in ${latencyMs}ms.`,
      };
    }
    if (protocol === 'socks4') {
      return {
        ok: true,
        latencyMs,
        message: `SOCKS4/4a proxy TCP connection succeeded on ${config.host}:${config.port} in ${latencyMs}ms.`,
      };
    }
    return {
      ok: true,
      latencyMs,
      message: `HTTP proxy connection succeeded on ${config.host}:${config.port} in ${latencyMs}ms.`,
    };
  } catch (err) {
    if (reader) reader.detach();
    if (socket && !socket.destroyed) socket.destroy();
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs,
      message: `${protocol.toUpperCase()} proxy check failed: ${msg}`,
    };
  }
}
