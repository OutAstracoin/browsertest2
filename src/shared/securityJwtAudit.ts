import { maskOAuthToken } from './oauth';
import type { OAuthTokenEntry } from './types';

export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type SecurityCategory = 'owasp-top10' | 'cors-headers' | 'jwt-weakness' | 'cookies-storage';

export interface SecurityFinding {
  id: string;
  ruleId: string;
  title: string;
  severity: SecuritySeverity;
  category: SecurityCategory;
  owaspRef: string;
  endpoint: string;
  sourceType: 'network' | 'cookie' | 'oauth-token';
  sourceId?: string;
  description: string;
  evidence: string;
  remediation: string;
  occurrences: number;
}

export type AddSecurityFinding = (finding: Omit<SecurityFinding, 'id' | 'occurrences'>) => void;

export interface ParsedJwtStructure {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  hasSignature: boolean;
  maskedPreview: string;
}

const SENSITIVE_JWT_CLAIMS = new Set([
  'password',
  'passwd',
  'secret',
  'private_key',
  'privatekey',
  'api_key',
  'apikey',
  'ssn',
  'credit_card',
  'creditcard',
  'pin',
]);

export const JWT_TOKEN_REGEX = /\beyJ[A-Za-z0-9_-]{3,}\.eyJ[A-Za-z0-9_-]{3,}(?:\.[A-Za-z0-9_-]*)?\b/g;

function decodeBase64Url(segment: string): string {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function isLoopbackHost(hostOrUrl: string): boolean {
  const lower = (hostOrUrl || '').trim().toLowerCase();
  if (!lower) return false;
  let host = lower;
  try {
    if (lower.includes('://')) {
      host = new URL(lower).hostname.toLowerCase();
    } else {
      host = lower.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    }
  } catch {
    host = lower.replace(/:\d+$/, '');
  }
  return (
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.localhost')
  );
}

export function tryParseJwtForAudit(rawToken: string): ParsedJwtStructure | null {
  const clean = (rawToken || '').trim().replace(/^Bearer\s+/i, '');
  const parts = clean.split('.');
  if (parts.length < 2 || parts.length > 3 || !parts[0] || !parts[1]) {
    return null;
  }
  try {
    const header = JSON.parse(decodeBase64Url(parts[0])) as Record<string, unknown>;
    const payload = JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
    if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') {
      return null;
    }
    const hasSignature = parts.length === 3 && parts[2].trim().length > 0;
    return {
      header,
      payload,
      hasSignature,
      maskedPreview: `${parts[0].slice(0, 8)}...${maskOAuthToken(clean)}`,
    };
  } catch {
    return null;
  }
}

export function collectJwtFindings(
  parsed: ParsedJwtStructure,
  sourceLabel: string,
  sourceType: 'network' | 'cookie' | 'oauth-token',
  sourceId: string | undefined,
  nowMs: number,
  addFinding: AddSecurityFinding,
): void {
  const algRaw = typeof parsed.header.alg === 'string' ? parsed.header.alg.trim() : '';
  const algLower = algRaw.toLowerCase();

  if (!algRaw || algLower === 'none' || !parsed.hasSignature) {
    addFinding({
      ruleId: 'JWT-ALG-NONE',
      title: 'Unsigned or "alg: none" JWT Token Detected',
      severity: 'critical',
      category: 'jwt-weakness',
      owaspRef: 'API2:2023 Broken Authentication',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'A JWT uses alg="none" or omits a cryptographic signature segment, allowing arbitrary token forgery if verification is lax.',
      evidence: `Header: ${JSON.stringify(parsed.header)} · Token: ${parsed.maskedPreview}`,
      remediation:
        'Enforce strong asymmetric verification (RS256/EdDSA) on the server, explicitly reject alg="none", and configure an algorithm allowlist.',
    });
  }

  const exp = typeof parsed.payload.exp === 'number' && Number.isFinite(parsed.payload.exp) ? parsed.payload.exp : null;
  const iat = typeof parsed.payload.iat === 'number' && Number.isFinite(parsed.payload.iat) ? parsed.payload.iat : null;

  if (exp === null) {
    addFinding({
      ruleId: 'JWT-NO-EXP',
      title: 'JWT Missing Expiration ("exp") Claim',
      severity: 'high',
      category: 'jwt-weakness',
      owaspRef: 'API2:2023 Broken Authentication',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'The JWT payload lacks an "exp" timestamp claim, meaning leaked tokens remain valid indefinitely unless explicitly revoked.',
      evidence: `Claims keys: [${Object.keys(parsed.payload).join(', ')}] · Token: ${parsed.maskedPreview}`,
      remediation:
        'Always sign access tokens with a short-lived "exp" claim (e.g., 5–15 minutes) and rotate refresh tokens securely.',
    });
  } else {
    const expMs = exp * 1000;
    if (expMs <= nowMs) {
      addFinding({
        ruleId: 'JWT-EXPIRED',
        title: 'Expired JWT Token Observed',
        severity: 'medium',
        category: 'jwt-weakness',
        owaspRef: 'A07:2021 Identification & Auth Failures',
        endpoint: sourceLabel,
        sourceType,
        sourceId,
        description:
          'An expired JWT is actively stored or circulating in test requests/responses.',
        evidence: `Expired at ${new Date(expMs).toISOString()} · Token: ${parsed.maskedPreview}`,
        remediation:
          'Rotate or refresh the expired bearer token and confirm protected APIs reject expired signatures with HTTP 401.',
      });
    } else {
      const ttlSec = iat !== null ? exp - iat : exp - nowMs / 1000;
      if (ttlSec > 30 * 24 * 3600) {
        addFinding({
          ruleId: 'JWT-LONG-TTL',
          title: 'Excessive JWT Token Lifetime (> 30 Days)',
          severity: 'low',
          category: 'jwt-weakness',
          owaspRef: 'API2:2023 Broken Authentication',
          endpoint: sourceLabel,
          sourceType,
          sourceId,
          description:
            'The JWT expiration window exceeds 30 days, widening the blast radius if a client token is compromised.',
          evidence: `TTL approx. ${Math.round(ttlSec / 86400)} day(s) · Token: ${parsed.maskedPreview}`,
          remediation:
            'Reduce access token TTL to <= 1 hour and rely on revocable refresh flows for persistent sessions.',
        });
      }
    }
  }

  if (/^HS(256|384|512)$/i.test(algRaw) && !parsed.header.kid) {
    addFinding({
      ruleId: 'JWT-SYMMETRIC-NO-KID',
      title: `Symmetric JWT (${algRaw}) Without Key ID ("kid")`,
      severity: 'low',
      category: 'jwt-weakness',
      owaspRef: 'A02:2021 Cryptographic Failures',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'Token uses symmetric HMAC signing without a "kid" header parameter, complicating zero-downtime key rotation and increasing brute-force risk if weak secrets are used.',
      evidence: `alg=${algRaw}, kid=<missing> · Token: ${parsed.maskedPreview}`,
      remediation:
        'Prefer asymmetric RS256/ES256 with JWKS discovery or enforce a high-entropy 256+ bit HMAC secret alongside explicit "kid" rotation.',
    });
  }

  const exposedKeys = Object.keys(parsed.payload).filter((k) => SENSITIVE_JWT_CLAIMS.has(k.toLowerCase()));
  if (exposedKeys.length > 0) {
    addFinding({
      ruleId: 'JWT-SENSITIVE-CLAIMS',
      title: 'Sensitive Claims Stored Inside Unencrypted JWT Payload',
      severity: 'high',
      category: 'jwt-weakness',
      owaspRef: 'A02:2021 Cryptographic Failures',
      endpoint: sourceLabel,
      sourceType,
      sourceId,
      description:
        'Standard JWS JWT payloads are Base64URL-encoded—not encrypted—and anyone holding the token can decode these sensitive fields.',
      evidence: `Exposed claim keys: ${exposedKeys.join(', ')} · Token: ${parsed.maskedPreview}`,
      remediation:
        'Remove secrets, passwords, or PII from JWT claims; keep only opaque subject identifiers or switch to JWE encryption.',
    });
  }
}

export function auditOAuthVaultTokens(
  oauthTokens: OAuthTokenEntry[],
  nowMs: number,
  addFinding: AddSecurityFinding,
): void {
  for (const tok of oauthTokens) {
    const label = `OAuth Vault: ${tok.name}`;
    const parsedJwt = tryParseJwtForAudit(tok.accessToken);
    if (parsedJwt) {
      collectJwtFindings(parsedJwt, label, 'oauth-token', tok.id, nowMs, addFinding);
    }
    const cleanPattern = (tok.urlPattern || '').trim().toLowerCase();
    if (tok.enabled && (cleanPattern === '*' || cleanPattern === '<all_urls>')) {
      addFinding({
        ruleId: 'JWT-WILDCARD-SCOPE',
        title: `OAuth Vault Token "${tok.name}" Uses Wildcard URL Pattern ("${tok.urlPattern}")`,
        severity: 'medium',
        category: 'jwt-weakness',
        owaspRef: 'A02:2021 Cryptographic Failures',
        endpoint: label,
        sourceType: 'oauth-token',
        sourceId: tok.id,
        description:
          'Enabled auto-injection rule matches every outbound host (*), risking accidental bearer token leakage to third-party origins.',
        evidence: `urlPattern="${tok.urlPattern}" · Token: ${maskOAuthToken(tok.accessToken)}`,
        remediation: 'Restrict urlPattern to the exact API host (e.g. api.staging.internal or 127.0.0.1:3000).',
      });
    } else if (tok.enabled && cleanPattern.startsWith('http://') && !isLoopbackHost(cleanPattern)) {
      addFinding({
        ruleId: 'SEC-HTTP-01',
        title: `OAuth Vault Token "${tok.name}" Targets Plaintext HTTP Origin`,
        severity: 'high',
        category: 'owasp-top10',
        owaspRef: 'A02:2021 Cryptographic Failures',
        endpoint: label,
        sourceType: 'oauth-token',
        sourceId: tok.id,
        description:
          'Sending Authorization headers over unencrypted external HTTP allows trivial passive interception.',
        evidence: `urlPattern="${tok.urlPattern}" · Token: ${maskOAuthToken(tok.accessToken)}`,
        remediation: 'Update the target endpoint and token pattern to https://.',
      });
    }
  }
}
