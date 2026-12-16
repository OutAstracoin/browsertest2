import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import tls from 'node:tls';
import { normalizeUpstreamProxyProtocol, PROXY_CHECK_CONSENT, validateUpstreamProxy } from '../src/shared/rules';
import type { ProxyTestResult, UpstreamProxyConfig } from '../src/shared/types';
import { classifyAnonymity, parseProxyEcho, parseProxyNetwork } from './proxyClassification';
import { openUpstreamProxyTunnel, upstreamProxyAuthorization, upstreamProxyHost } from './upstreamProxy';

// Only server code can supply endpoints or a local test CA. Never take these from a profile or request.
interface DiagnosticServices {
  echo: URL;
  httpEcho: URL;
  network: URL;
  timeoutMs: number;
  ca?: string;
}

const services: DiagnosticServices = {
  echo: new URL('https://httpbin.org/get?show_env=1'),
  httpEcho: new URL('http://httpbin.org/get?show_env=1'),
  network: new URL('https://proxycheck.io/v3/'),
  timeoutMs: 8000,
};

function getJson(secure: boolean, options: https.RequestOptions): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = secure ? https.request : http.request;
    const req = request(options, (res) => {
      res.on('error', reject);
      if (res.statusCode !== 200) {
        res.destroy();
        reject(new Error('Diagnostic service unavailable.'));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 64 * 1024) {
          res.destroy(new Error('Diagnostic response too large.'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new Error('Invalid diagnostic response.'));
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function requestDiagnostic(
  url: URL,
  { timeoutMs, ca }: DiagnosticServices,
  proxy?: UpstreamProxyConfig,
): Promise<unknown> {
  const secure = url.protocol === 'https:';
  const port = Number(url.port || (secure ? 443 : 80));
  const headers: http.OutgoingHttpHeaders = {
    Host: url.host, Accept: 'application/json', 'Accept-Encoding': 'identity', 'Cache-Control': 'no-store', Connection: 'close',
  };
  const options: https.RequestOptions = {
    hostname: url.hostname, port, path: url.pathname + url.search, headers,
    signal: AbortSignal.timeout(timeoutMs), rejectUnauthorized: true, ca,
  };
  if (!proxy) return getJson(secure, { ...options, agent: false });

  const protocol = normalizeUpstreamProxyProtocol(proxy.protocol);
  if (!secure && (protocol === 'http' || protocol === 'https')) {
    // Ordinary HTTP forwarding exposes headers that would be hidden inside a CONNECT tunnel.
    const auth = upstreamProxyAuthorization(proxy);
    if (auth) headers['Proxy-Authorization'] = auth;
    const hostname = upstreamProxyHost(proxy);
    return getJson(protocol === 'https', {
      ...options, agent: false, hostname, port: Number(proxy.port), path: url.href,
      // The Host header identifies the destination, but TLS must authenticate the proxy.
      servername: isIP(hostname) ? '' : hostname,
    });
  }

  const { socket, leftover } = await openUpstreamProxyTunnel(proxy, url.hostname, port, { timeoutMs });
  try {
    if (leftover.length) throw new Error('Unexpected data before diagnostic request.');
    // Omit agent entirely. Node ignores createConnection when an agent (even false) is supplied.
    return await getJson(secure, {
      ...options,
      createConnection: () => secure
        ? tls.connect({ socket, servername: url.hostname, ca, rejectUnauthorized: true })
        : socket,
    });
  } finally {
    socket.destroy();
  }
}

async function readEcho(url: URL, endpoints: DiagnosticServices, proxy?: UpstreamProxyConfig) {
  const target = new URL(url);
  target.searchParams.set('probe', randomUUID());
  return parseProxyEcho(await requestDiagnostic(target, endpoints, proxy));
}

function failureMessage(error: unknown): string {
  // CONNECT status text and response bodies are controlled by the proxy.
  const message = error instanceof Error ? error.message : '';
  if (/CONNECT rejected: HTTP\/\d\.\d 407\b|SOCKS5 .*authentication/i.test(message)) {
    return 'Proxy authentication failed. Check the username and password.';
  }
  if (/timed out|aborted|ETIMEDOUT/i.test(message)) return 'The proxied HTTPS check timed out.';
  if (/certificate|CERT_|tls/i.test(message)) return 'Could not verify the TLS connection to the proxy or echo service.';
  return 'Could not verify an HTTPS exit through this proxy. Check the connection and echo service availability.';
}

export async function checkProxyDiagnostics(
  config: UpstreamProxyConfig,
  consent: unknown,
  endpoints: DiagnosticServices = services,
): Promise<ProxyTestResult> {
  if (consent !== PROXY_CHECK_CONSENT) {
    return { ok: false, latencyMs: 0, message: 'Confirm sharing IPs with httpbin.org and proxycheck.io for this check.' };
  }
  const check = validateUpstreamProxy(config);
  if (!check.valid || !config.enabled) {
    return { ok: false, latencyMs: 0, message: check.error || 'Enable an upstream proxy to check its type.' };
  }

  const started = Date.now();
  let secure;
  try {
    secure = await readEcho(endpoints.echo, endpoints, config);
    if (secure.origins.length !== 1) throw new Error('Ambiguous HTTPS exit.');
  } catch (error) {
    return { ok: false, latencyMs: Date.now() - started, message: failureMessage(error) };
  }

  const latencyMs = Date.now() - started;
  const [exitIp] = secure.origins;
  const lookup = new URL(endpoints.network);
  lookup.pathname += exitIp;
  lookup.searchParams.set('tag', '0');
  const [direct, forwarded, network] = await Promise.all([
    readEcho(endpoints.echo, endpoints).catch(() => null),
    readEcho(endpoints.httpEcho, endpoints, config).catch(() => null),
    requestDiagnostic(lookup, endpoints).then((data) => parseProxyNetwork(data, exitIp)).catch(() => null),
  ]);
  const warnings: string[] = [];
  if (!network) warnings.push('Network lookup unavailable or rate-limited.');
  if (!forwarded) warnings.push('Only the HTTPS route was observed.');
  else if (!forwarded.origins.includes(exitIp)) warnings.push('HTTP and HTTPS reported different IPs. Network type applies to HTTPS.');
  if (forwarded?.headers.has('proxy-authorization')) warnings.push('The HTTP echo received a proxy authorization header.');
  return {
    ok: true, latencyMs, message: `HTTPS exit verified in ${latencyMs} ms.`,
    diagnostics: {
      exitIp, httpObserved: Boolean(forwarded), warnings,
      ...(network ?? { networkType: 'unknown', detections: [] }),
      ...classifyAnonymity(direct, secure, forwarded),
    },
  };
}
