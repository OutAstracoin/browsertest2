import { injectedHeaderError } from './proxyHeaders';
import type { OAuthTokenEntry } from './types';

export interface JwtPreviewResult {
  isJwt: boolean;
  header?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  expiresAtIso?: string;
  isExpired?: boolean;
  error?: string;
}

function decodeBase64UrlToUtf8(segment: string): string {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function decodeJwtPreview(rawToken: string, nowMs = Date.now()): JwtPreviewResult {
  const trimmed = (rawToken || '').trim().replace(/^Bearer\s+/i, '');
  const parts = trimmed.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) {
    return { isJwt: false };
  }
  try {
    const header = JSON.parse(decodeBase64UrlToUtf8(parts[0])) as Record<string, unknown>;
    const payload = JSON.parse(decodeBase64UrlToUtf8(parts[1])) as Record<string, unknown>;
    let expiresAtIso: string | undefined;
    let isExpired: boolean | undefined;
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      const expMs = payload.exp * 1000;
      expiresAtIso = new Date(expMs).toISOString();
      isExpired = expMs <= nowMs;
    }
    return {
      isJwt: true,
      header,
      payload,
      expiresAtIso,
      isExpired,
    };
  } catch (err) {
    return {
      isJwt: false,
      error: err instanceof Error ? err.message : 'Invalid JWT base64url segment',
    };
  }
}

export function maskOAuthToken(rawToken: string): string {
  const clean = (rawToken || '').trim();
  if (!clean) return '***';
  if (clean.length <= 6) return '***' + clean.slice(-2);
  return `***${clean.slice(-4)}`;
}

export function isOAuthTokenExpired(entry: OAuthTokenEntry, nowMs = Date.now()): boolean {
  if (entry.expiresAt) {
    const ts = Date.parse(entry.expiresAt);
    if (!Number.isNaN(ts)) {
      return ts <= nowMs;
    }
  }
  const jwt = decodeJwtPreview(entry.accessToken, nowMs);
  return Boolean(jwt.isExpired);
}

export function matchesOAuthUrlPattern(rawUrl: string, pattern: string): boolean {
  const cleanPat = (pattern || '').trim().toLowerCase();
  if (!cleanPat || cleanPat === '*' || cleanPat === '<all_urls>') {
    return true;
  }
  const lowerUrl = (rawUrl || '').toLowerCase();
  if (!lowerUrl) return false;

  let hostAndPort = '';
  let hostname = '';
  try {
    const parsed = new URL(rawUrl);
    hostAndPort = parsed.host.toLowerCase();
    hostname = parsed.hostname.toLowerCase();
  } catch {
    hostAndPort = '';
    hostname = '';
  }

  if (cleanPat.startsWith('*.')) {
    const bare = cleanPat.slice(2);
    return hostname === bare || hostname.endsWith(`.${bare}`) || hostAndPort.endsWith(`.${bare}`);
  }
  if (hostname && (hostname === cleanPat || hostAndPort === cleanPat)) {
    return true;
  }
  if (cleanPat.includes('*')) {
    const escaped = cleanPat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`, 'i').test(lowerUrl) || new RegExp(escaped, 'i').test(lowerUrl);
  }
  return lowerUrl.includes(cleanPat);
}

export function oauthHeaderError(token: OAuthTokenEntry): string | undefined {
  if (
    typeof token?.accessToken !== 'string' ||
    typeof token.headerName !== 'string' ||
    typeof token.tokenType !== 'string' ||
    typeof token.urlPattern !== 'string'
  ) {
    return 'Invalid OAuth header configuration.';
  }
  return injectedHeaderError(token.headerName.trim() || 'Authorization', `${token.tokenType} ${token.accessToken}`);
}

export function findMatchingOAuthToken(url: string, tokens: OAuthTokenEntry[]): OAuthTokenEntry | null {
  for (const token of tokens) {
    if (!token?.enabled || oauthHeaderError(token) || !token.accessToken.trim()) continue;
    if (matchesOAuthUrlPattern(url, token.urlPattern)) {
      return token;
    }
  }
  return null;
}

export function redactAuthorizationHeaders(
  headers: Record<string, string>,
  tokenHeader?: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  const customHeader = tokenHeader?.trim().toLowerCase();
  for (const [k, v] of Object.entries(headers || {})) {
    const lower = k.toLowerCase();
    if (lower === 'authorization' || lower === 'proxy-authorization') {
      const str = String(v || '');
      if (str.startsWith('[REDACTED')) {
        out[k] = str;
      } else {
        const spaceIdx = str.indexOf(' ');
        if (spaceIdx > 0) {
          const scheme = str.slice(0, spaceIdx);
          const secret = str.slice(spaceIdx + 1);
          out[k] = `[REDACTED ${scheme} ${maskOAuthToken(secret)}]`;
        } else {
          out[k] = `[REDACTED ${maskOAuthToken(str)}]`;
        }
      }
    } else if (lower === customHeader) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = String(v);
    }
  }
  return out;
}

export function injectOAuthTokenHeader(
  url: string,
  baseHeaders: Record<string, string>,
  tokens: OAuthTokenEntry[],
): {
  headers: Record<string, string>;
  loggedHeaders: Record<string, string>;
  matchedToken: OAuthTokenEntry | null;
} {
  const matchedToken = findMatchingOAuthToken(url, tokens);
  const headers: Record<string, string> = { ...baseHeaders };

  if (matchedToken) {
    const targetHeader = (matchedToken.headerName || 'Authorization').trim() || 'Authorization';
    const targetLower = targetHeader.toLowerCase();
    const existingKey = Object.keys(headers).find((k) => k.toLowerCase() === targetLower);
    const scheme = (matchedToken.tokenType || 'Bearer').trim();
    const fullHeaderValue = scheme ? `${scheme} ${matchedToken.accessToken.trim()}` : matchedToken.accessToken.trim();

    // Replace stale credentials, including differently cased copies of the same header.
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === targetLower) delete headers[key];
    }
    headers[existingKey || targetHeader] = fullHeaderValue;
  }

  return {
    headers,
    loggedHeaders: redactAuthorizationHeaders(headers, matchedToken?.headerName),
    matchedToken,
  };
}
