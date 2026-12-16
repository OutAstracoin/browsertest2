import type { TlsFingerprintConfig } from './types';
import {
  CIPHER_CODE_MAP,
  CURVE_CODE_MAP,
  TLS_CIPHER_CATALOG,
} from './tlsCatalog';
import { md5Hex, sha256Hex } from './tlsDigest';

export {
  evaluateCertificatePins,
  formatColonSha256Hex,
  getActiveCertificatePins,
  matchesPinHost,
  normalizePinHash,
  parseAndValidatePinHashes,
  sanitizeCertificatePins,
  validatePinHostPattern,
} from './certificatePinning';

export {
  TLS_CIPHER_BY_NAME,
  TLS_CIPHER_CATALOG,
  TLS_FINGERPRINT_PRESETS,
  type TlsCipherStrength,
  type TlsCipherSuiteInfo,
  type TlsPresetDefinition,
} from './tlsCatalog';

export { md5Hex, sha256Hex } from './tlsDigest';

export function parseCipherList(ciphers: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of (ciphers || '').split(':')) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export function serializeCipherList(list: string[]): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of list) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result.join(':');
}

export function toggleCipherInList(ciphers: string, cipherName: string): string {
  const list = parseCipherList(ciphers);
  const idx = list.indexOf(cipherName);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.push(cipherName);
  }
  return serializeCipherList(list);
}

export function moveCipherInList(ciphers: string, cipherName: string, direction: 'up' | 'down'): string {
  const list = parseCipherList(ciphers);
  const idx = list.indexOf(cipherName);
  if (idx < 0) return serializeCipherList(list);
  const target = direction === 'up' ? idx - 1 : idx + 1;
  if (target < 0 || target >= list.length) return serializeCipherList(list);
  const copy = [...list];
  [copy[idx], copy[target]] = [copy[target], copy[idx]];
  return serializeCipherList(copy);
}

export function getQuickCipherSelection(mode: 'tls13-only' | 'modern-aead' | 'tls12-aead'): {
  ciphers: string;
  minVersion: 'TLSv1.2' | 'TLSv1.3';
  maxVersion: 'TLSv1.2' | 'TLSv1.3';
} {
  if (mode === 'tls13-only') {
    return {
      ciphers: TLS_CIPHER_CATALOG.filter((c) => c.protocol === 'TLSv1.3')
        .map((c) => c.name)
        .join(':'),
      minVersion: 'TLSv1.3',
      maxVersion: 'TLSv1.3',
    };
  }
  if (mode === 'tls12-aead') {
    return {
      ciphers: TLS_CIPHER_CATALOG.filter((c) => c.protocol === 'TLSv1.2' && c.strength === 'recommended')
        .map((c) => c.name)
        .join(':'),
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.2',
    };
  }
  return {
    ciphers: TLS_CIPHER_CATALOG.filter((c) => c.strength === 'recommended')
      .map((c) => c.name)
      .join(':'),
    minVersion: 'TLSv1.2',
    maxVersion: 'TLSv1.3',
  };
}

export interface TlsFingerprintSummary {
  ja3String: string;
  ja3Hash: string;
  ja4String: string;
  cipherCount: number;
  curveCount: number;
  alpnSummary: string;
}

export function computeTlsFingerprintSummary(config: TlsFingerprintConfig): TlsFingerprintSummary {
  const cipherNames = (config.ciphers || '')
    .split(':')
    .map((c) => c.trim())
    .filter(Boolean);
  const cipherIds = cipherNames.map((name, idx) => CIPHER_CODE_MAP[name] ?? 49152 + idx);

  const curveNames = (config.ecdhCurve || 'X25519:P-256')
    .split(':')
    .map((c) => c.trim().toUpperCase())
    .filter((c) => c && c !== 'AUTO');
  const curveIds = curveNames.length > 0
    ? curveNames.map((name, idx) => CURVE_CODE_MAP[name] ?? 29 + idx)
    : [29, 23];

  const tlsVersionJa3 = config.maxVersion === 'TLSv1.3' ? '771' : '771'; // TLS 1.2 legacy record version in ClientHello (0x0303 = 771)
  // Standard TLS extensions present in browser ClientHello (server_name=0, ec_point_formats=11, supported_groups=10, alpn=16, sig_algs=13, supported_versions=43)
  const extIds = config.maxVersion === 'TLSv1.3'
    ? [0, 23, 65281, 10, 11, 35, 16, 13, 43, 51, 45]
    : [0, 23, 65281, 10, 11, 35, 16, 13];

  const ja3String = [
    tlsVersionJa3,
    cipherIds.join('-'),
    extIds.join('-'),
    curveIds.join('-'),
    '0',
  ].join(',');
  const ja3Hash = md5Hex(ja3String);

  // JA4 format: t<ver><sni><cipher_cnt><ext_cnt><alpn>_<cipher_hash_12>_<ext_hash_12>
  const ja4Ver = config.maxVersion === 'TLSv1.3' ? '13' : '12';
  const cCount = String(Math.min(99, cipherIds.length)).padStart(2, '0');
  const eCount = String(Math.min(99, extIds.length)).padStart(2, '0');
  const firstAlpn = (config.alpnProtocols?.[0] || 'http/1.1').toLowerCase();
  const alpnCode = firstAlpn === 'h2' ? 'h2' : firstAlpn.startsWith('http/1') ? 'h1' : firstAlpn.slice(0, 2).padEnd(2, '0');

  const sortedCipherHex = [...cipherIds]
    .sort((a, b) => a - b)
    .map((id) => id.toString(16).padStart(4, '0'))
    .join(',');
  const sortedExtHex = [...extIds]
    .filter((id) => id !== 0 && id !== 16)
    .sort((a, b) => a - b)
    .map((id) => id.toString(16).padStart(4, '0'))
    .join(',');
  const sigAlgInput = (config.sigalgs || '').trim();

  const cipherHash12 = sha256Hex(sortedCipherHex).slice(0, 12);
  const extHash12 = sha256Hex(`${sortedExtHex}_${sigAlgInput}`).slice(0, 12);
  const ja4String = `t${ja4Ver}d${cCount}${eCount}${alpnCode}_${cipherHash12}_${extHash12}`;

  return {
    ja3String,
    ja3Hash,
    ja4String,
    cipherCount: cipherIds.length,
    curveCount: curveIds.length,
    alpnSummary: (config.alpnProtocols || ['http/1.1']).join(', '),
  };
}

export function buildNodeTlsOptions(config?: TlsFingerprintConfig): {
  rejectUnauthorized: true;
  minVersion?: 'TLSv1.2' | 'TLSv1.3';
  maxVersion?: 'TLSv1.2' | 'TLSv1.3';
  ciphers?: string;
  ecdhCurve?: string;
  sigalgs?: string;
  ALPNProtocols?: string[];
} {
  if (!config || !config.enabled || config.preset === 'native') {
    return { rejectUnauthorized: true };
  }
  const minVersion = config.minVersion === 'TLSv1.3' ? 'TLSv1.3' : 'TLSv1.2';
  const maxVersion = config.maxVersion === 'TLSv1.2' && minVersion === 'TLSv1.2' ? 'TLSv1.2' : 'TLSv1.3';

  return {
    rejectUnauthorized: true,
    minVersion,
    maxVersion,
    ...(config.ciphers.trim() ? { ciphers: config.ciphers.trim() } : {}),
    ...(config.ecdhCurve.trim() && config.ecdhCurve.trim().toLowerCase() !== 'auto'
      ? { ecdhCurve: config.ecdhCurve.trim() }
      : {}),
    ...(config.sigalgs.trim() ? { sigalgs: config.sigalgs.trim() } : {}),
    ...(Array.isArray(config.alpnProtocols) && config.alpnProtocols.length > 0
      ? { ALPNProtocols: config.alpnProtocols.filter((p) => p.trim().length > 0) }
      : {}),
  };
}
