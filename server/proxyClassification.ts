import { isIP } from 'node:net';
import type { ProxyDiagnostics, ProxyNetworkType } from '../src/shared/types';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeIp(value: string): string | undefined {
  const ip = value.trim().replace(/^\[|\]$/g, '');
  if (ip.includes('%')) return undefined;
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6) return undefined;
  const normalized = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(normalized);
  if (!mapped) return normalized;
  const high = parseInt(mapped[1], 16);
  const low = parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

interface Echo {
  origins: string[];
  headers: Map<string, string>;
}

export function parseProxyEcho(raw: unknown): Echo {
  if (!isRecord(raw) || typeof raw.origin !== 'string' || !isRecord(raw.headers)) {
    throw new Error('Invalid IP echo response.');
  }
  const origins = raw.origin.split(',').map(normalizeIp);
  if (!origins.every((ip): ip is string => Boolean(ip))) throw new Error('Invalid IP address in echo response.');
  const headers = new Map<string, string>();
  for (const [name, value] of Object.entries(raw.headers)) {
    if (typeof value !== 'string') throw new Error('Invalid echo header.');
    headers.set(name.toLowerCase(), value);
  }
  if (!headers.size) throw new Error('Missing echo headers.');
  return { origins, headers };
}

const proxyHeaders = [
  'forwarded', 'forwarded-for', 'via', 'x-via', 'x-forwarded-for', 'x-forwarded-host',
  'x-real-ip', 'client-ip', 'x-client-ip', 'x-original-forwarded-for', 'true-client-ip',
  'x-proxy-id', 'proxy-agent', 'proxy-connection', 'x-proxyuser-ip', 'proxy-authorization',
];

function containsIp(value: string, ip: string): boolean {
  return value.split(/[\s,;="'()\[\]]+/).some((part) =>
    normalizeIp(part.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')) === ip,
  );
}

export function classifyAnonymity(
  direct: Echo | null,
  secure: Echo,
  forwarded: Echo | null,
): Pick<ProxyDiagnostics, 'anonymity' | 'evidence'> {
  if (!direct || direct.origins.length !== 1) {
    return { anonymity: 'unknown', evidence: 'A single direct IP was unavailable for comparison.' };
  }
  const [directIp] = direct.origins;
  const signals = new Set<string>();
  for (const echo of forwarded ? [secure, forwarded] : [secure]) {
    if (echo.origins.includes(directIp)) {
      return { anonymity: 'transparent', evidence: 'The direct public IP was visible in the proxied origin.' };
    }
    if (Array.from(echo.headers.values()).some((value) => containsIp(value, directIp))) {
      return { anonymity: 'transparent', evidence: 'A request header exposed the direct public IP.' };
    }
    if (echo.origins.length > 1) signals.add('multiple origin addresses');
    for (const name of proxyHeaders) {
      const value = echo.headers.get(name);
      if (!value || value === direct.headers.get(name)) continue;
      // The echo service itself adds an X-Forwarded-For entry for the peer.
      if ((name === 'x-forwarded-for' || name === 'x-real-ip') &&
          normalizeIp(value) === echo.origins[0] && normalizeIp(direct.headers.get(name) ?? '') === directIp) continue;
      signals.add(name);
    }
  }
  if (signals.size) {
    return { anonymity: 'anonymous', evidence: `Direct IP hidden. Observed ${[...signals].join(', ')}.` };
  }
  if (!forwarded) {
    return { anonymity: 'unknown', evidence: 'HTTPS hid the direct IP. HTTP forwarding could not be checked.' };
  }
  return { anonymity: 'elite', evidence: 'IP changed. No additional proxy headers or direct IP were observed.' };
}

function label(value: unknown): string | undefined {
  return typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 100) || undefined : undefined;
}

export function parseProxyNetwork(raw: unknown, exitIp: string): Pick<
  ProxyDiagnostics, 'networkType' | 'provider' | 'asn' | 'country' | 'detections'
> {
  if (!isRecord(raw) || (raw.status !== 'ok' && raw.status !== 'warning')) {
    throw new Error('Network lookup unavailable.');
  }
  const record = Object.entries(raw).find(([key]) => normalizeIp(key) === exitIp)?.[1];
  if (!isRecord(record) || !isRecord(record.network)) throw new Error('No matching exit IP in lookup.');
  const { network, location, detections } = record;
  const type = label(network.type)?.toLowerCase();
  const networkType: ProxyNetworkType =
    type === 'residential' || type === 'business' || type === 'wireless' || type === 'hosting' ? type : 'unknown';
  return {
    networkType,
    provider: label(network.provider) || label(network.organisation),
    asn: label(network.asn),
    country: isRecord(location) ? label(location.country_name) || label(location.country_code) : undefined,
    detections: ['proxy', 'vpn', 'tor', 'hosting'].filter((flag) => isRecord(detections) && detections[flag] === true),
  };
}
