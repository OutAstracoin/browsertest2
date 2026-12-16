import net from 'node:net';
import tls from 'node:tls';
import { normalizeUpstreamProxyProtocol, validateUpstreamProxy } from '../src/shared/rules';
import type { ProxyTestResult, UpstreamProxyConfig } from '../src/shared/types';

const MAX_CONNECT_HEADER_BYTES = 16384;

const SOCKS5_REPLY_ERRORS: Record<number, string> = {
  0x01: 'General SOCKS server failure',
  0x02: 'Connection not allowed by ruleset',
  0x03: 'Network unreachable',
  0x04: 'Host unreachable',
  0x05: 'Connection refused by destination host',
  0x06: 'TTL expired',
  0x07: 'Command not supported by SOCKS5 server',
  0x08: 'Address type not supported by SOCKS5 server',
};

const SOCKS4_REPLY_ERRORS: Record<number, string> = {
  0x5b: 'SOCKS4 request rejected or failed',
  0x5c: 'SOCKS4 failed because identd is unreachable on client',
  0x5d: 'SOCKS4 failed because client user ID did not match identd',
};

export function encodeIpv6ToBuffer(rawIp: string): Buffer | null {
  const clean = rawIp.replace(/^\[|\]$/g, '').split('%')[0];
  if (!net.isIPv6(clean)) return null;

  const parts = clean.split('::');
  if (parts.length > 2) return null;

  const parseSide = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(':');
    const words: number[] = [];
    for (const token of tokens) {
      if (token.includes('.')) {
        // IPv4-mapped suffix like ::ffff:127.0.0.1
        const octets = token.split('.').map(Number);
        if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
          return null;
        }
        words.push((octets[0] << 8) | octets[1]);
        words.push((octets[2] << 8) | octets[3]);
      } else {
        const val = parseInt(token, 16);
        if (!Number.isFinite(val) || val < 0 || val > 0xffff) return null;
        words.push(val);
      }
    }
    return words;
  };

  const left = parseSide(parts[0]);
  const right = parts.length === 2 ? parseSide(parts[1]) : [];
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 && missing !== 0) return null;
  if (parts.length === 2 && missing < 0) return null;

  const full = [...left, ...new Array<number>(missing).fill(0), ...right];
  if (full.length !== 8) return null;

  const buf = Buffer.alloc(16);
  for (let i = 0; i < 8; i++) {
    buf.writeUInt16BE(full[i], i * 2);
  }
  return buf;
}

class SocketBufferedReader {
  private socket: net.Socket;
  private buffer: Buffer = Buffer.alloc(0);
  private waiters: Array<() => void> = [];
  private closedError: Error | null = null;
  private detached = false;

  constructor(socket: net.Socket) {
    this.socket = socket;
    this.socket.on('data', this.onData);
    this.socket.on('error', this.onError);
    this.socket.on('close', this.onClose);
    this.socket.on('end', this.onEnd);
  }

  private wake() {
    const list = this.waiters.splice(0, this.waiters.length);
    for (const fn of list) fn();
  }

  private onData = (chunk: Buffer) => {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    this.wake();
  };

  private onError = (err: Error) => {
    this.closedError = err;
    this.wake();
  };

  private onClose = () => {
    if (!this.closedError) {
      this.closedError = new Error('Upstream proxy closed connection during handshake');
    }
    this.wake();
  };

  private onEnd = () => {
    if (!this.closedError) {
      this.closedError = new Error('Upstream proxy ended stream before handshake completed');
    }
    this.wake();
  };

  public async readExact(length: number, deadlineMs: number): Promise<Buffer> {
    while (this.buffer.length < length) {
      if (this.closedError) throw this.closedError;
      const remaining = deadlineMs - Date.now();
      if (remaining <= 0) {
        throw new Error('Upstream proxy handshake timed out');
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Upstream proxy handshake timed out'));
        }, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const slice = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return slice;
  }

  public async readUntilDelimiter(delimiter: string, maxBytes: number, deadlineMs: number): Promise<Buffer> {
    const delimBuf = Buffer.from(delimiter, 'utf8');
    while (true) {
      const idx = this.buffer.indexOf(delimBuf);
      if (idx !== -1) {
        const end = idx + delimBuf.length;
        const slice = this.buffer.subarray(0, end);
        this.buffer = this.buffer.subarray(end);
        return slice;
      }
      if (this.buffer.length > maxBytes) {
        throw new Error('Upstream proxy handshake response exceeded header limit');
      }
      if (this.closedError) throw this.closedError;
      const remaining = deadlineMs - Date.now();
      if (remaining <= 0) {
        throw new Error('Upstream proxy handshake timed out');
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Upstream proxy handshake timed out'));
        }, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  public detach(): Buffer {
    if (!this.detached) {
      this.detached = true;
      this.socket.off('data', this.onData);
      this.socket.off('error', this.onError);
      this.socket.off('close', this.onClose);
      this.socket.off('end', this.onEnd);
    }
    const leftover = this.buffer;
    this.buffer = Buffer.alloc(0);
    return leftover;
  }
}

function connectRawSocket(
  host: string,
  port: number,
  useTls: boolean,
  timeoutMs: number,
  tlsRejectUnauthorized = true,
): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, sock?: net.Socket) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        if (sock && !sock.destroyed) sock.destroy();
        reject(err);
      } else if (sock) {
        resolve(sock);
      }
    };

    const socket: net.Socket = useTls
      ? tls.connect({
          host,
          port,
          servername: net.isIP(host) ? undefined : host,
          rejectUnauthorized: tlsRejectUnauthorized,
        })
      : net.connect({ host, port });

    const timer = setTimeout(() => {
      finish(new Error(`Connection to upstream proxy ${host}:${port} timed out after ${timeoutMs}ms`), socket);
    }, timeoutMs);

    socket.once('error', (err) => finish(err, socket));
    if (useTls) {
      (socket as tls.TLSSocket).once('secureConnect', () => finish(null, socket));
    } else {
      socket.once('connect', () => finish(null, socket));
    }
  });
}

export function upstreamProxyAuthorization(config: UpstreamProxyConfig): string | undefined {
  if (!config.username) return undefined;
  const credentials = Buffer.from(`${config.username}:${config.password || ''}`);
  return `Basic ${credentials.toString('base64')}`;
}

export function upstreamProxyHost(config: UpstreamProxyConfig): string {
  return config.host.trim().replace(/^\[|\]$/g, '');
}

async function performHttpConnectHandshake(
  socket: net.Socket,
  reader: SocketBufferedReader,
  config: UpstreamProxyConfig,
  destHost: string,
  destPort: number,
  deadlineMs: number,
): Promise<void> {
  const safeHost = net.isIPv6(destHost) ? `[${destHost}]` : destHost;
  let req = `CONNECT ${safeHost}:${destPort} HTTP/1.1\r\nHost: ${safeHost}:${destPort}\r\n`;
  const auth = upstreamProxyAuthorization(config);
  if (auth) req += `Proxy-Authorization: ${auth}\r\n`;
  req += '\r\n';
  socket.write(req);

  const headerBuf = await reader.readUntilDelimiter('\r\n\r\n', MAX_CONNECT_HEADER_BYTES, deadlineMs);
  const statusLine = headerBuf.toString('utf8').split('\r\n', 1)[0] || '';
  if (!/^HTTP\/\d\.\d\s+200\b/i.test(statusLine)) {
    const status = /^HTTP\/\d\.\d\s+\d{3}\b/i.exec(statusLine)?.[0];
    throw new Error(`Upstream proxy CONNECT rejected: ${status || 'Bad Gateway'}`);
  }
}

async function performSocks4Handshake(
  socket: net.Socket,
  reader: SocketBufferedReader,
  config: UpstreamProxyConfig,
  destHost: string,
  destPort: number,
  deadlineMs: number,
): Promise<void> {
  const cleanHost = destHost.replace(/^\[|\]$/g, '');
  if (net.isIPv6(cleanHost)) {
    throw new Error('SOCKS4/4a does not support IPv6 targets; switch proxy protocol to SOCKS5.');
  }

  const userBuf = Buffer.from(config.username || '', 'utf8');
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(destPort, 0);

  let packet: Buffer;
  if (net.isIPv4(cleanHost)) {
    const ipBytes = Buffer.from(cleanHost.split('.').map(Number));
    packet = Buffer.concat([
      Buffer.from([0x04, 0x01]),
      portBuf,
      ipBytes,
      userBuf,
      Buffer.from([0x00]),
    ]);
  } else {
    // SOCKS4a domain resolution extension (0.0.0.1 + null-terminated hostname)
    const hostBuf = Buffer.from(cleanHost, 'utf8');
    packet = Buffer.concat([
      Buffer.from([0x04, 0x01]),
      portBuf,
      Buffer.from([0x00, 0x00, 0x00, 0x01]),
      userBuf,
      Buffer.from([0x00]),
      hostBuf,
      Buffer.from([0x00]),
    ]);
  }

  socket.write(packet);

  const resp = await reader.readExact(8, deadlineMs);
  if (resp[0] !== 0x00) {
    throw new Error(`Invalid SOCKS4 reply version byte: 0x${resp[0].toString(16)}`);
  }
  if (resp[1] !== 0x5a) {
    const detail = SOCKS4_REPLY_ERRORS[resp[1]] || `SOCKS4 request failed (code 0x${resp[1].toString(16)})`;
    throw new Error(detail);
  }
}

async function performSocks5AuthHandshake(
  socket: net.Socket,
  reader: SocketBufferedReader,
  config: UpstreamProxyConfig,
  deadlineMs: number,
): Promise<{ authMethod: 'none' | 'userpass' }> {
  const hasAuth = Boolean(config.username && config.username.length > 0);
  const greeting = hasAuth
    ? Buffer.from([0x05, 0x02, 0x00, 0x02])
    : Buffer.from([0x05, 0x01, 0x00]);
  socket.write(greeting);

  const choice = await reader.readExact(2, deadlineMs);
  if (choice[0] !== 0x05) {
    throw new Error(`Upstream proxy is not a SOCKS5 server (version byte 0x${choice[0].toString(16)}).`);
  }
  const method = choice[1];
  if (method === 0xff) {
    throw new Error('SOCKS5 proxy rejected authentication methods (check username/password).');
  }
  if (method === 0x00) {
    return { authMethod: 'none' };
  }
  if (method === 0x02) {
    if (!hasAuth) {
      throw new Error('SOCKS5 proxy requires username/password authentication.');
    }
    const userBuf = Buffer.from(config.username || '', 'utf8');
    const passBuf = Buffer.from(config.password || '', 'utf8');
    if (userBuf.length > 255 || passBuf.length > 255) {
      throw new Error('SOCKS5 username and password must each be <= 255 bytes.');
    }
    const authReq = Buffer.concat([
      Buffer.from([0x01, userBuf.length]),
      userBuf,
      Buffer.from([passBuf.length]),
      passBuf,
    ]);
    socket.write(authReq);

    const authResp = await reader.readExact(2, deadlineMs);
    if (authResp[1] !== 0x00) {
      throw new Error('SOCKS5 username/password authentication failed.');
    }
    return { authMethod: 'userpass' };
  }

  throw new Error(`Unsupported SOCKS5 authentication method selected: 0x${method.toString(16)}`);
}

async function performSocks5ConnectHandshake(
  socket: net.Socket,
  reader: SocketBufferedReader,
  config: UpstreamProxyConfig,
  destHost: string,
  destPort: number,
  deadlineMs: number,
): Promise<void> {
  await performSocks5AuthHandshake(socket, reader, config, deadlineMs);

  const cleanHost = destHost.replace(/^\[|\]$/g, '');
  let addrPart: Buffer;
  if (net.isIPv4(cleanHost)) {
    addrPart = Buffer.concat([Buffer.from([0x01]), Buffer.from(cleanHost.split('.').map(Number))]);
  } else if (net.isIPv6(cleanHost)) {
    const ipv6Buf = encodeIpv6ToBuffer(cleanHost);
    if (!ipv6Buf) throw new Error(`Invalid IPv6 destination host: ${destHost}`);
    addrPart = Buffer.concat([Buffer.from([0x04]), ipv6Buf]);
  } else {
    const hostBuf = Buffer.from(cleanHost, 'utf8');
    if (hostBuf.length > 255) {
      throw new Error('SOCKS5 destination hostname exceeds 255 bytes.');
    }
    addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
  }

  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(destPort, 0);

  const connectReq = Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]);
  socket.write(connectReq);

  const header = await reader.readExact(4, deadlineMs);
  if (header[0] !== 0x05) {
    throw new Error(`Invalid SOCKS5 reply version: 0x${header[0].toString(16)}`);
  }
  if (header[1] !== 0x00) {
    const msg = SOCKS5_REPLY_ERRORS[header[1]] || `SOCKS5 CONNECT failed (code 0x${header[1].toString(16)})`;
    throw new Error(msg);
  }

  const atyp = header[3];
  if (atyp === 0x01) {
    await reader.readExact(4 + 2, deadlineMs);
  } else if (atyp === 0x04) {
    await reader.readExact(16 + 2, deadlineMs);
  } else if (atyp === 0x03) {
    const lenBuf = await reader.readExact(1, deadlineMs);
    await reader.readExact(lenBuf[0] + 2, deadlineMs);
  } else {
    throw new Error(`Unsupported SOCKS5 reply address type: 0x${atyp.toString(16)}`);
  }
}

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
