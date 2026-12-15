import type {
  CertificatePinEvaluation,
  CertificatePinMode,
  CertificatePinRule,
  CertificatePinType,
  TlsFingerprintConfig,
  TlsPresetId,
} from './types';

export type TlsCipherStrength = 'recommended' | 'compatible' | 'legacy';

export interface TlsCipherSuiteInfo {
  name: string;
  ianaName: string;
  code: number;
  hexCode: string;
  protocol: 'TLSv1.3' | 'TLSv1.2';
  keyExchange: string;
  encryption: string;
  strength: TlsCipherStrength;
  aead: boolean;
}

export const TLS_CIPHER_CATALOG: TlsCipherSuiteInfo[] = [
  // TLS 1.3 AEAD Suites
  {
    name: 'TLS_AES_128_GCM_SHA256',
    ianaName: 'TLS_AES_128_GCM_SHA256',
    code: 4865,
    hexCode: '0x1301',
    protocol: 'TLSv1.3',
    keyExchange: 'TLS 1.3 Ephemeral',
    encryption: 'AES-128-GCM',
    strength: 'recommended',
    aead: true,
  },
  {
    name: 'TLS_AES_256_GCM_SHA384',
    ianaName: 'TLS_AES_256_GCM_SHA384',
    code: 4866,
    hexCode: '0x1302',
    protocol: 'TLSv1.3',
    keyExchange: 'TLS 1.3 Ephemeral',
    encryption: 'AES-256-GCM',
    strength: 'recommended',
    aead: true,
  },
  {
    name: 'TLS_CHACHA20_POLY1305_SHA256',
    ianaName: 'TLS_CHACHA20_POLY1305_SHA256',
    code: 4867,
    hexCode: '0x1303',
    protocol: 'TLSv1.3',
    keyExchange: 'TLS 1.3 Ephemeral',
    encryption: 'ChaCha20-Poly1305',
    strength: 'recommended',
    aead: true,
  },
  // TLS 1.2 Modern ECDHE AEAD Suites
  {
    name: 'ECDHE-ECDSA-AES128-GCM-SHA256',
    ianaName: 'TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256',
    code: 49195,
    hexCode: '0xc02b',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-ECDSA',
    encryption: 'AES-128-GCM',
    strength: 'recommended',
    aead: true,
  },
  {
    name: 'ECDHE-RSA-AES128-GCM-SHA256',
    ianaName: 'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256',
    code: 49199,
    hexCode: '0xc02f',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-RSA',
    encryption: 'AES-128-GCM',
    strength: 'recommended',
    aead: true,
  },
  {
    name: 'ECDHE-ECDSA-AES256-GCM-SHA384',
    ianaName: 'TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384',
    code: 49196,
    hexCode: '0xc02c',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-ECDSA',
    encryption: 'AES-256-GCM',
    strength: 'recommended',
    aead: true,
  },
  {
    name: 'ECDHE-RSA-AES256-GCM-SHA384',
    ianaName: 'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384',
    code: 49200,
    hexCode: '0xc030',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-RSA',
    encryption: 'AES-256-GCM',
    strength: 'recommended',
    aead: true,
  },
  {
    name: 'ECDHE-ECDSA-CHACHA20-POLY1305',
    ianaName: 'TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256',
    code: 52393,
    hexCode: '0xcca9',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-ECDSA',
    encryption: 'ChaCha20-Poly1305',
    strength: 'recommended',
    aead: true,
  },
  {
    name: 'ECDHE-RSA-CHACHA20-POLY1305',
    ianaName: 'TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256',
    code: 52392,
    hexCode: '0xcca8',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-RSA',
    encryption: 'ChaCha20-Poly1305',
    strength: 'recommended',
    aead: true,
  },
  // TLS 1.2 Compatible Suites
  {
    name: 'DHE-RSA-AES128-GCM-SHA256',
    ianaName: 'TLS_DHE_RSA_WITH_AES_128_GCM_SHA256',
    code: 158,
    hexCode: '0x009e',
    protocol: 'TLSv1.2',
    keyExchange: 'DHE-RSA',
    encryption: 'AES-128-GCM',
    strength: 'compatible',
    aead: true,
  },
  {
    name: 'DHE-RSA-AES256-GCM-SHA384',
    ianaName: 'TLS_DHE_RSA_WITH_AES_256_GCM_SHA384',
    code: 159,
    hexCode: '0x009f',
    protocol: 'TLSv1.2',
    keyExchange: 'DHE-RSA',
    encryption: 'AES-256-GCM',
    strength: 'compatible',
    aead: true,
  },
  {
    name: 'ECDHE-ECDSA-AES128-SHA256',
    ianaName: 'TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA256',
    code: 49187,
    hexCode: '0xc023',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-ECDSA',
    encryption: 'AES-128-CBC',
    strength: 'compatible',
    aead: false,
  },
  {
    name: 'ECDHE-RSA-AES128-SHA256',
    ianaName: 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA256',
    code: 49191,
    hexCode: '0xc027',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-RSA',
    encryption: 'AES-128-CBC',
    strength: 'compatible',
    aead: false,
  },
  {
    name: 'ECDHE-ECDSA-AES256-SHA384',
    ianaName: 'TLS_ECDHE_ECDSA_WITH_AES_256_CBC_SHA384',
    code: 49188,
    hexCode: '0xc024',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-ECDSA',
    encryption: 'AES-256-CBC',
    strength: 'compatible',
    aead: false,
  },
  {
    name: 'ECDHE-RSA-AES256-SHA384',
    ianaName: 'TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA384',
    code: 49192,
    hexCode: '0xc028',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-RSA',
    encryption: 'AES-256-CBC',
    strength: 'compatible',
    aead: false,
  },
  // TLS 1.2 Legacy Suites (for compatibility / downgrade testing only)
  {
    name: 'ECDHE-RSA-AES128-SHA',
    ianaName: 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA',
    code: 49171,
    hexCode: '0xc013',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-RSA',
    encryption: 'AES-128-CBC (SHA-1)',
    strength: 'legacy',
    aead: false,
  },
  {
    name: 'ECDHE-RSA-AES256-SHA',
    ianaName: 'TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA',
    code: 49172,
    hexCode: '0xc014',
    protocol: 'TLSv1.2',
    keyExchange: 'ECDHE-RSA',
    encryption: 'AES-256-CBC (SHA-1)',
    strength: 'legacy',
    aead: false,
  },
  {
    name: 'AES128-GCM-SHA256',
    ianaName: 'TLS_RSA_WITH_AES_128_GCM_SHA256',
    code: 156,
    hexCode: '0x009c',
    protocol: 'TLSv1.2',
    keyExchange: 'RSA (No PFS)',
    encryption: 'AES-128-GCM',
    strength: 'legacy',
    aead: true,
  },
  {
    name: 'AES256-GCM-SHA384',
    ianaName: 'TLS_RSA_WITH_AES_256_GCM_SHA384',
    code: 157,
    hexCode: '0x009d',
    protocol: 'TLSv1.2',
    keyExchange: 'RSA (No PFS)',
    encryption: 'AES-256-GCM',
    strength: 'legacy',
    aead: true,
  },
];

export const TLS_CIPHER_BY_NAME: Record<string, TlsCipherSuiteInfo> = Object.fromEntries(
  TLS_CIPHER_CATALOG.map((suite) => [suite.name, suite]),
);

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

export interface TlsPresetDefinition {
  id: TlsPresetId;
  label: string;
  description: string;
  config: TlsFingerprintConfig;
}

export const TLS_FINGERPRINT_PRESETS: TlsPresetDefinition[] = [
  {
    id: 'native',
    label: 'Native Node.js TLS',
    description: 'Uses Node/OpenSSL default cipher suite & ALPN negotiation without ClientHello parameter overrides.',
    config: {
      enabled: false,
      preset: 'native',
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      ciphers: 'TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256',
      ecdhCurve: 'auto',
      sigalgs: 'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256',
      alpnProtocols: ['http/1.1'],
    },
  },
  {
    id: 'chrome-134',
    label: 'Chrome 134 (BoringSSL Profile)',
    description: 'Simulates Chrome 134 TLS 1.3 cipher ordering (AES-128-GCM first), X25519+P-256 curves, and h2/http1.1 ALPN.',
    config: {
      enabled: true,
      preset: 'chrome-134',
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      ciphers: 'TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305',
      ecdhCurve: 'X25519:P-256:P-384',
      sigalgs: 'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256:ecdsa_secp384r1_sha384:rsa_pss_rsae_sha384',
      alpnProtocols: ['h2', 'http/1.1'],
    },
  },
  {
    id: 'firefox-136',
    label: 'Firefox 136 (NSS Profile)',
    description: 'Simulates Firefox NSS preference (ChaCha20 ahead of AES-256-GCM) with extended NIST curve support.',
    config: {
      enabled: true,
      preset: 'firefox-136',
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      ciphers: 'TLS_AES_128_GCM_SHA256:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_256_GCM_SHA384:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305',
      ecdhCurve: 'X25519:P-256:P-384:P-521',
      sigalgs: 'ecdsa_secp256r1_sha256:ecdsa_secp384r1_sha384:rsa_pss_rsae_sha256:rsa_pkcs1_sha256',
      alpnProtocols: ['h2', 'http/1.1'],
    },
  },
  {
    id: 'safari-18',
    label: 'Safari 18 (SecureTransport Profile)',
    description: 'Simulates macOS/iOS Safari cipher ordering favoring AES-GCM suites with P-256/P-384 curves.',
    config: {
      enabled: true,
      preset: 'safari-18',
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.3',
      ciphers: 'TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES256-GCM-SHA384',
      ecdhCurve: 'X25519:P-256:P-384',
      sigalgs: 'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256:ecdsa_secp384r1_sha384',
      alpnProtocols: ['h2', 'http/1.1'],
    },
  },
];

// Standard IANA TLS cipher decimal codes (used for JA3) and hex codes (used for JA4)
const CIPHER_CODE_MAP: Record<string, number> = Object.fromEntries(
  TLS_CIPHER_CATALOG.map((suite) => [suite.name, suite.code]),
);

const CURVE_CODE_MAP: Record<string, number> = {
  X25519: 29,
  'P-256': 23,
  'P-384': 24,
  'P-521': 25,
  PRIME256V1: 23,
  SECP384R1: 24,
  SECP521R1: 25,
};

// Pure RFC 1321 MD5 implementation (browser & Node safe, zero dependencies)
export function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const rot = s[i];
      B = (B + ((F << rot) | (F >>> (32 - rot)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const outView = new DataView(new ArrayBuffer(16));
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += outView.getUint8(i).toString(16).padStart(2, '0');
  }
  return hex;
}

// Pure compact SHA-256 for JA4 truncated hashes (zero dependencies)
export function sha256Hex(input: string): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H).map((v) => v.toString(16).padStart(8, '0')).join('');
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

