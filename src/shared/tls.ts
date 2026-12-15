import type { TlsFingerprintConfig, TlsPresetId } from './types';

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
const CIPHER_CODE_MAP: Record<string, number> = {
  TLS_AES_128_GCM_SHA256: 4865,                 // 0x1301
  TLS_AES_256_GCM_SHA384: 4866,                 // 0x1302
  TLS_CHACHA20_POLY1305_SHA256: 4867,           // 0x1303
  'ECDHE-ECDSA-AES128-GCM-SHA256': 49195,       // 0xc02b
  'ECDHE-RSA-AES128-GCM-SHA256': 49199,         // 0xc02f
  'ECDHE-ECDSA-AES256-GCM-SHA384': 49196,       // 0xc02c
  'ECDHE-RSA-AES256-GCM-SHA384': 49200,         // 0xc030
  'ECDHE-ECDSA-CHACHA20-POLY1305': 52393,       // 0xcca9
  'ECDHE-RSA-CHACHA20-POLY1305': 52392,         // 0xcca8
  'ECDHE-RSA-AES128-SHA': 49171,                // 0xc013
  'ECDHE-RSA-AES256-SHA': 49172,                // 0xc014
  'AES128-GCM-SHA256': 156,                     // 0x009c
  'AES256-GCM-SHA384': 157,                     // 0x009d
};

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
