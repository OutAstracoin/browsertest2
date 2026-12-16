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
  if (typeof token?.accessToken !== 'string' || typeof token.headerName !== 'string' ||
      typeof token.tokenType !== 'string' || typeof token.urlPattern !== 'string') {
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

export function redactAuthorizationHeaders(headers: Record<string, string>, tokenHeader?: string): Record<string, string> {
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

export type OAuthScopeSource = 'metadata' | 'jwt:scope' | 'jwt:scp' | 'jwt:permissions' | 'jwt:roles';
export type OAuthScopeRisk = 'standard' | 'write' | 'privileged';

export interface OAuthInspectedScope {
  name: string;
  sources: OAuthScopeSource[];
  resource?: string;
  action?: string;
  risk: OAuthScopeRisk;
  isWildcard: boolean;
}

export interface OAuthAuditNotice {
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
}

export interface OAuthScopeInspection {
  isJwt: boolean;
  algorithm?: string;
  subject?: string;
  issuer?: string;
  audience: string[];
  expiresAtIso?: string;
  isExpired: boolean;
  enabled: boolean;
  effectiveScopes: OAuthInspectedScope[];
  metadataScopes: string[];
  jwtScopes: string[];
  drift: {
    hasDrift: boolean;
    onlyInMetadata: string[];
    onlyInJwt: string[];
  };
  notices: OAuthAuditNotice[];
}

export interface OAuthPermissionCheckRow {
  permission: string;
  status: 'granted' | 'missing';
  matchType: 'exact' | 'wildcard' | 'none';
  matchedBy?: string;
}

export interface OAuthPermissionValidationResult {
  requiredPermissions: string[];
  checks: OAuthPermissionCheckRow[];
  grantedCount: number;
  missingCount: number;
  allGranted: boolean;
  effectiveStatus: 'empty' | 'pass' | 'fail' | 'expired';
  isExpired: boolean;
  enabled: boolean;
  summary: string;
}

export interface OAuthPermissionPreset {
  id: string;
  label: string;
  scopes: string;
}

export const OAUTH_PERMISSION_PRESETS: OAuthPermissionPreset[] = [
  { id: 'sandbox-rw', label: 'Sandbox R/W', scopes: 'sandbox:read sandbox:write' },
  { id: 'orders-api', label: 'Orders API', scopes: 'orders:read orders:write' },
  { id: 'openid-profile', label: 'OIDC Basic', scopes: 'openid profile email' },
  { id: 'admin-audit', label: 'Admin Audit', scopes: 'sandbox:read admin:audit admin:delete' },
];

export function parseScopeList(input: unknown): string[] {
  const rawTokens: string[] = [];
  if (typeof input === 'string') {
    for (const part of input.split(/[\s,;]+/)) {
      const clean = part.trim();
      if (clean) rawTokens.push(clean);
    }
  } else if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string') {
        for (const part of item.split(/[\s,;]+/)) {
          const clean = part.trim();
          if (clean) rawTokens.push(clean);
        }
      }
    }
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const token of rawTokens) {
    if (!seen.has(token)) {
      seen.add(token);
      deduped.push(token);
    }
  }
  return deduped;
}

const PRIVILEGED_SCOPE_RE =
  /(^|[:._/-])(admin|root|super|superuser|owner|delete|destroy|drop|manage|impersonate|billing|secret|iam)($|[:._/-])/i;
const WRITE_SCOPE_RE =
  /(^|[:._/-])(write|create|update|edit|modify|post|put|patch|publish|refund|export|execute|run)($|[:._/-])/i;

export function classifyOAuthScope(scopeName: string): {
  risk: OAuthScopeRisk;
  isWildcard: boolean;
  resource?: string;
  action?: string;
} {
  const trimmed = (scopeName || '').trim();
  const isWildcard =
    trimmed === '*' ||
    trimmed.toLowerCase() === 'all' ||
    trimmed.endsWith(':*') ||
    trimmed.endsWith('.*') ||
    trimmed.endsWith('/*');

  let resource: string | undefined;
  let action: string | undefined;
  const sepIdx = trimmed.search(/[:./]/);
  if (sepIdx > 0 && sepIdx < trimmed.length - 1) {
    resource = trimmed.slice(0, sepIdx);
    action = trimmed.slice(sepIdx + 1);
  }

  let risk: OAuthScopeRisk = 'standard';
  if (isWildcard || PRIVILEGED_SCOPE_RE.test(trimmed)) {
    risk = 'privileged';
  } else if (WRITE_SCOPE_RE.test(trimmed)) {
    risk = 'write';
  }

  return { risk, isWildcard, resource, action };
}

export function matchGrantedScope(required: string, granted: string): 'exact' | 'wildcard' | null {
  const req = (required || '').trim();
  const gr = (granted || '').trim();
  if (!req || !gr) return null;
  if (gr === req) return 'exact';
  if (gr === '*' || gr.toLowerCase() === 'all') return 'wildcard';

  for (const delim of [':', '.', '/']) {
    const suffix = `${delim}*`;
    if (gr.endsWith(suffix)) {
      const prefix = gr.slice(0, -1); // includes delimiter, e.g. "sandbox:"
      const bareNamespace = gr.slice(0, -2); // e.g. "sandbox"
      if (req.startsWith(prefix) || req === bareNamespace) {
        return 'wildcard';
      }
    }
  }

  return null;
}

function extractAudience(aud: unknown): string[] {
  if (typeof aud === 'string' && aud.trim()) return [aud.trim()];
  if (Array.isArray(aud)) {
    return aud.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  return [];
}

export function inspectOAuthTokenScopes(entry: OAuthTokenEntry, nowMs = Date.now()): OAuthScopeInspection {
  const jwt = decodeJwtPreview(entry.accessToken, nowMs);
  const expired = isOAuthTokenExpired(entry, nowMs);
  const metadataScopes = parseScopeList(entry.scope);

  const scopeSources = new Map<string, Set<OAuthScopeSource>>();
  const addScopes = (list: string[], source: OAuthScopeSource) => {
    for (const s of list) {
      const existing = scopeSources.get(s) || new Set<OAuthScopeSource>();
      existing.add(source);
      scopeSources.set(s, existing);
    }
  };

  addScopes(metadataScopes, 'metadata');

  const jwtScopeSet = new Set<string>();
  const addJwtScopes = (list: string[], source: OAuthScopeSource) => {
    addScopes(list, source);
    for (const s of list) jwtScopeSet.add(s);
  };

  const payload = jwt.isJwt ? jwt.payload : undefined;
  if (payload) {
    addJwtScopes(parseScopeList(payload.scope), 'jwt:scope');
    addJwtScopes(parseScopeList(payload.scp), 'jwt:scp');
    addJwtScopes(parseScopeList(payload.permissions), 'jwt:permissions');
    addJwtScopes(parseScopeList(payload.roles), 'jwt:roles');
    const realmAccess = payload.realm_access;
    if (realmAccess && typeof realmAccess === 'object' && 'roles' in realmAccess) {
      addJwtScopes(parseScopeList((realmAccess as { roles?: unknown }).roles), 'jwt:roles');
    }
  }

  const jwtScopes = Array.from(jwtScopeSet);
  const metaSet = new Set(metadataScopes);
  const onlyInMetadata = jwtScopes.length > 0 ? metadataScopes.filter((s) => !jwtScopeSet.has(s)) : [];
  const onlyInJwt = metadataScopes.length > 0 ? jwtScopes.filter((s) => !metaSet.has(s)) : [];
  const hasDrift = onlyInMetadata.length > 0 || onlyInJwt.length > 0;

  const effectiveScopes: OAuthInspectedScope[] = Array.from(scopeSources.entries()).map(([name, sources]) => {
    const info = classifyOAuthScope(name);
    return {
      name,
      sources: Array.from(sources),
      resource: info.resource,
      action: info.action,
      risk: info.risk,
      isWildcard: info.isWildcard,
    };
  });

  const notices: OAuthAuditNotice[] = [];
  const algorithm = typeof jwt.header?.alg === 'string' ? jwt.header.alg : undefined;

  if (expired) {
    notices.push({
      severity: 'error',
      code: 'EXPIRED_TOKEN',
      message: 'Token is expired and will likely be rejected by protected endpoints.',
    });
  }

  if (algorithm && algorithm.toLowerCase() === 'none') {
    notices.push({
      severity: 'error',
      code: 'UNSIGNED_JWT',
      message: 'JWT header specifies alg="none" (unsigned token).',
    });
  }

  if (hasDrift) {
    notices.push({
      severity: 'warning',
      code: 'SCOPE_DRIFT',
      message: `Stored scope label differs from decoded JWT claims (${onlyInMetadata.length} metadata-only, ${onlyInJwt.length} JWT-only).`,
    });
  } else if (jwt.isJwt && jwtScopes.length === 0 && metadataScopes.length > 0) {
    notices.push({
      severity: 'info',
      code: 'JWT_WITHOUT_SCOPE_CLAIMS',
      message: 'JWT payload has no scope/scp/permissions claims; using stored vault scope metadata.',
    });
  }

  const wildcardScopes = effectiveScopes.filter((s) => s.isWildcard);
  if (wildcardScopes.length > 0) {
    notices.push({
      severity: 'warning',
      code: 'WILDCARD_SCOPE',
      message: `Broad wildcard scope granted (${wildcardScopes.map((s) => s.name).join(', ')}). Verify least-privilege policy.`,
    });
  }

  const privilegedNonWildcard = effectiveScopes.filter((s) => s.risk === 'privileged' && !s.isWildcard);
  if (privilegedNonWildcard.length > 0) {
    notices.push({
      severity: 'warning',
      code: 'PRIVILEGED_SCOPE',
      message: `Elevated/administrative permissions detected (${privilegedNonWildcard.map((s) => s.name).join(', ')}).`,
    });
  }

  if (effectiveScopes.length === 0) {
    notices.push({
      severity: 'info',
      code: 'NO_SCOPES_FOUND',
      message: 'No scopes declared in vault metadata or JWT claims.',
    });
  }

  if (!entry.enabled) {
    notices.push({
      severity: 'info',
      code: 'AUTO_INJECT_PAUSED',
      message: 'Auto-injection is currently paused for this credential.',
    });
  }

  const expiresAtIso = entry.expiresAt || jwt.expiresAtIso;

  return {
    isJwt: jwt.isJwt,
    algorithm,
    subject: typeof payload?.sub === 'string' ? payload.sub : undefined,
    issuer: typeof payload?.iss === 'string' ? payload.iss : undefined,
    audience: extractAudience(payload?.aud),
    expiresAtIso,
    isExpired: expired,
    enabled: entry.enabled,
    effectiveScopes,
    metadataScopes,
    jwtScopes,
    drift: {
      hasDrift,
      onlyInMetadata,
      onlyInJwt,
    },
    notices,
  };
}

export function validateOAuthPermissions(
  entry: OAuthTokenEntry,
  requiredInput: string | string[],
  nowMs = Date.now(),
): OAuthPermissionValidationResult {
  const inspection = inspectOAuthTokenScopes(entry, nowMs);
  const requiredPermissions = parseScopeList(requiredInput);
  const grantedNames = inspection.effectiveScopes.map((s) => s.name);

  if (requiredPermissions.length === 0) {
    return {
      requiredPermissions: [],
      checks: [],
      grantedCount: 0,
      missingCount: 0,
      allGranted: false,
      effectiveStatus: 'empty',
      isExpired: inspection.isExpired,
      enabled: entry.enabled,
      summary: 'Enter one or more required scopes to validate token permissions.',
    };
  }

  const checks: OAuthPermissionCheckRow[] = requiredPermissions.map((permission) => {
    let wildcardMatch: string | undefined;
    for (const granted of grantedNames) {
      const m = matchGrantedScope(permission, granted);
      if (m === 'exact') {
        return { permission, status: 'granted', matchType: 'exact', matchedBy: granted };
      }
      if (m === 'wildcard' && !wildcardMatch) {
        wildcardMatch = granted;
      }
    }
    if (wildcardMatch) {
      return { permission, status: 'granted', matchType: 'wildcard', matchedBy: wildcardMatch };
    }
    return { permission, status: 'missing', matchType: 'none' };
  });

  const grantedCount = checks.filter((c) => c.status === 'granted').length;
  const missingCount = checks.length - grantedCount;
  const allGranted = missingCount === 0;

  let effectiveStatus: OAuthPermissionValidationResult['effectiveStatus'];
  let summary: string;
  if (!allGranted) {
    effectiveStatus = 'fail';
    const missingNames = checks
      .filter((c) => c.status === 'missing')
      .map((c) => c.permission)
      .join(', ');
    summary = `Missing ${missingCount} of ${checks.length} required permission${checks.length === 1 ? '' : 's'}: ${missingNames}.`;
  } else if (inspection.isExpired) {
    effectiveStatus = 'expired';
    summary = `All ${grantedCount} required permissions match, but token is expired.`;
  } else {
    effectiveStatus = 'pass';
    summary = `All ${grantedCount} required permission${grantedCount === 1 ? '' : 's'} granted${entry.enabled ? '.' : ' (auto-inject paused).'}`;
  }

  return {
    requiredPermissions,
    checks,
    grantedCount,
    missingCount,
    allGranted,
    effectiveStatus,
    isExpired: inspection.isExpired,
    enabled: entry.enabled,
    summary,
  };
}

