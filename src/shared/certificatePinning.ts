import type {
  CertificatePinEvaluation,
  CertificatePinMode,
  CertificatePinRule,
  CertificatePinType,
  TlsFingerprintConfig,
} from './types';

// ============================================================================
// Certificate Pinning Validation, Matching & Evaluation (Pure / Browser+Node)
// ============================================================================

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SHA256_BASE64_RE = /^[A-Za-z0-9+/]{43}=$/;
const SHA256_HEX_RE = /^[0-9a-fA-F]{64}$/;

function hex64ToBase64(hex64: string): string {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(hex64.slice(i * 2, i * 2 + 2), 16);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >>> 18) & 0x3f];
    out += BASE64_CHARS[(triplet >>> 12) & 0x3f];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triplet >>> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[triplet & 0x3f] : '=';
  }
  return out;
}

function base64ToHex64(b64: string): string | null {
  if (!SHA256_BASE64_RE.test(b64)) return null;
  const bytes = new Uint8Array(32);
  let byteIdx = 0;
  for (let i = 0; i < 44; i += 4) {
    const c0 = BASE64_CHARS.indexOf(b64[i]);
    const c1 = BASE64_CHARS.indexOf(b64[i + 1]);
    const c2 = b64[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(b64[i + 2]);
    const c3 = b64[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(b64[i + 3]);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return null;
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (byteIdx < 32) bytes[byteIdx++] = (triplet >>> 16) & 0xff;
    if (byteIdx < 32) bytes[byteIdx++] = (triplet >>> 8) & 0xff;
    if (byteIdx < 32) bytes[byteIdx++] = triplet & 0xff;
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function formatColonSha256Hex(hex64: string): string {
  const clean = hex64.replace(/:/g, '').toUpperCase();
  const pairs: string[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    pairs.push(clean.slice(i, i + 2));
  }
  return pairs.join(':');
}

export function validatePinHostPattern(raw: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = (raw || '').trim().toLowerCase().replace(/\.$/, '');
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Host pattern is required (e.g., api.example.com or *.example.com).' };
  }
  if (trimmed.length > 253 || /[\s/:?@#]/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error: 'Host pattern must be a bare hostname without scheme, port, or path (e.g., localhost or *.example.com).',
    };
  }
  if (trimmed.startsWith('*.')) {
    const suffix = trimmed.slice(2);
    const labels = suffix.split('.');
    if (labels.length < 2 || !labels.every((l) => DNS_LABEL_RE.test(l))) {
      return {
        valid: false,
        normalized: '',
        error: 'Wildcard host must specify at least two DNS labels (e.g., *.example.com).',
      };
    }
    return { valid: true, normalized: `*.${suffix}` };
  }
  if (trimmed.includes('*')) {
    return {
      valid: false,
      normalized: '',
      error: 'Wildcards are only supported as a leading label (e.g., *.example.com).',
    };
  }
  const labels = trimmed.split('.');
  if (!labels.every((l) => DNS_LABEL_RE.test(l))) {
    return { valid: false, normalized: '', error: 'Invalid hostname syntax.' };
  }
  return { valid: true, normalized: trimmed };
}

export function normalizePinHash(
  raw: string,
  pinType: CertificatePinType,
): { valid: boolean; normalized: string; error?: string } {
  let cleaned = (raw || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned) {
    return { valid: false, normalized: '', error: 'Pin hash cannot be empty.' };
  }

  if (pinType === 'spki-sha256') {
    cleaned = cleaned.replace(/^pin-sha256=/i, '').replace(/^sha256\//i, '').replace(/^["']|["']$/g, '').trim();
    if (SHA256_BASE64_RE.test(cleaned)) {
      return { valid: true, normalized: `sha256/${cleaned}` };
    }
    const hexCandidate = cleaned.replace(/^sha256:/i, '').replace(/:/g, '');
    if (SHA256_HEX_RE.test(hexCandidate)) {
      return { valid: true, normalized: `sha256/${hex64ToBase64(hexCandidate)}` };
    }
    return {
      valid: false,
      normalized: '',
      error: 'SPKI SHA-256 pin must be a 44-char base64 digest (sha256/...) or 64-char hex SHA-256 digest.',
    };
  }

  // cert-sha256
  cleaned = cleaned.replace(/^sha256[:/]/i, '').trim();
  const hexOnly = cleaned.replace(/:/g, '');
  if (SHA256_HEX_RE.test(hexOnly)) {
    return { valid: true, normalized: formatColonSha256Hex(hexOnly) };
  }
  if (SHA256_BASE64_RE.test(cleaned)) {
    const converted = base64ToHex64(cleaned);
    if (converted) {
      return { valid: true, normalized: formatColonSha256Hex(converted) };
    }
  }
  return {
    valid: false,
    normalized: '',
    error: 'Certificate SHA-256 pin must be a 64-char hex digest (with or without colons) or 44-char base64 SHA-256.',
  };
}

export function parseAndValidatePinHashes(
  input: string | string[],
  pinType: CertificatePinType,
): { valid: boolean; hashes: string[]; errors: string[] } {
  const tokens = Array.isArray(input)
    ? input.flatMap((entry) => String(entry || '').split(/[\n,;]+/))
    : String(input || '').split(/[\n,;]+/);
  const trimmedTokens = tokens.map((t) => t.trim()).filter(Boolean);
  if (trimmedTokens.length === 0) {
    return { valid: false, hashes: [], errors: ['At least one SHA-256 pin hash is required.'] };
  }
  const seen = new Set<string>();
  const hashes: string[] = [];
  const errors: string[] = [];
  for (const token of trimmedTokens) {
    const res = normalizePinHash(token, pinType);
    if (!res.valid) {
      errors.push(`"${token.slice(0, 28)}": ${res.error}`);
    } else if (!seen.has(res.normalized)) {
      seen.add(res.normalized);
      hashes.push(res.normalized);
    }
  }
  return { valid: errors.length === 0 && hashes.length > 0, hashes, errors };
}

export function matchesPinHost(hostname: string, hostPattern: string): boolean {
  const host = (hostname || '').trim().toLowerCase().replace(/\.$/, '');
  const pat = (hostPattern || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || !pat) return false;
  if (pat.startsWith('*.')) {
    const suffix = pat.slice(2);
    return host.length > suffix.length + 1 && host.endsWith(`.${suffix}`);
  }
  return host === pat;
}

export function sanitizeCertificatePins(raw: unknown): CertificatePinRule[] {
  if (!Array.isArray(raw)) return [];
  const out: CertificatePinRule[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<CertificatePinRule> | null;
    if (!item || typeof item !== 'object') continue;
    const hostCheck = validatePinHostPattern(String(item.hostPattern || ''));
    if (!hostCheck.valid) continue;
    const pinType: CertificatePinType = item.pinType === 'cert-sha256' ? 'cert-sha256' : 'spki-sha256';
    const mode: CertificatePinMode = item.mode === 'report-only' ? 'report-only' : 'enforce';
    const hashCheck = parseAndValidatePinHashes(Array.isArray(item.hashes) ? item.hashes : [], pinType);
    if (!hashCheck.valid || hashCheck.hashes.length === 0) continue;
    const id = typeof item.id === 'string' && item.id.trim() && !seenIds.has(item.id.trim())
      ? item.id.trim()
      : `pin-${i + 1}`;
    seenIds.add(id);
    out.push({
      id,
      hostPattern: hostCheck.normalized,
      pinType,
      hashes: hashCheck.hashes,
      mode,
      enabled: item.enabled !== false,
      note: typeof item.note === 'string' && item.note.trim() ? item.note.trim().slice(0, 160) : undefined,
      createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString(),
    });
  }
  return out;
}

export function getActiveCertificatePins(config?: TlsFingerprintConfig): CertificatePinRule[] {
  if (!config || !Array.isArray(config.certificatePins)) return [];
  return sanitizeCertificatePins(config.certificatePins).filter((rule) => rule.enabled && rule.hashes.length > 0);
}

export function evaluateCertificatePins(
  hostname: string,
  peerFingerprints: { certSha256Hex: string; spkiSha256Base64: string },
  pins: CertificatePinRule[],
): CertificatePinEvaluation {
  const cleanHost = (hostname || '').trim().toLowerCase().replace(/\.$/, '');
  const matchingRules = sanitizeCertificatePins(pins)
    .filter((rule) => rule.enabled && matchesPinHost(cleanHost, rule.hostPattern))
    // Evaluate exact host rules before wildcard rules for clear diagnostics
    .sort((a, b) => Number(a.hostPattern.startsWith('*.')) - Number(b.hostPattern.startsWith('*.')));

  if (matchingRules.length === 0) {
    return {
      hostname: cleanHost,
      status: 'no-pin',
      matched: true,
      enforcedFailure: false,
      reason: `No active certificate pin configured for ${cleanHost || 'host'}.`,
    };
  }

  const peerCertNormalized = normalizePinHash(peerFingerprints.certSha256Hex, 'cert-sha256').normalized;
  const peerSpkiNormalized = normalizePinHash(peerFingerprints.spkiSha256Base64, 'spki-sha256').normalized;

  let firstReportMismatch: CertificatePinEvaluation | null = null;
  let firstMatch: CertificatePinEvaluation | null = null;

  for (const rule of matchingRules) {
    const peerDigest = rule.pinType === 'spki-sha256' ? peerSpkiNormalized : peerCertNormalized;
    const matchedHash = rule.hashes.find((h) => h === peerDigest);
    if (matchedHash) {
      if (!firstMatch) {
        firstMatch = {
          hostname: cleanHost,
          status: 'matched',
          matched: true,
          enforcedFailure: false,
          ruleId: rule.id,
          hostPattern: rule.hostPattern,
          pinType: rule.pinType,
          mode: rule.mode,
          matchedHash,
          reason: `Peer certificate matched ${rule.pinType} pin for ${rule.hostPattern}.`,
        };
      }
      continue;
    }

    if (rule.mode === 'enforce') {
      return {
        hostname: cleanHost,
        status: 'mismatch-enforced',
        matched: false,
        enforcedFailure: true,
        ruleId: rule.id,
        hostPattern: rule.hostPattern,
        pinType: rule.pinType,
        mode: rule.mode,
        reason: `Certificate pin mismatch (enforced) for ${cleanHost} against rule ${rule.hostPattern} (${rule.pinType}).`,
      };
    }

    if (!firstReportMismatch) {
      firstReportMismatch = {
        hostname: cleanHost,
        status: 'mismatch-report-only',
        matched: false,
        enforcedFailure: false,
        ruleId: rule.id,
        hostPattern: rule.hostPattern,
        pinType: rule.pinType,
        mode: rule.mode,
        reason: `Certificate pin mismatch (report-only) for ${cleanHost} against rule ${rule.hostPattern} (${rule.pinType}).`,
      };
    }
  }

  if (firstReportMismatch) {
    return firstReportMismatch;
  }

  return (
    firstMatch || {
      hostname: cleanHost,
      status: 'no-pin',
      matched: true,
      enforcedFailure: false,
      reason: `No active certificate pin configured for ${cleanHost || 'host'}.`,
    }
  );
}
