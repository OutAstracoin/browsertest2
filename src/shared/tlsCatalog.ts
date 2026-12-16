import type { TlsFingerprintConfig, TlsPresetId } from './types';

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
export const CIPHER_CODE_MAP: Record<string, number> = Object.fromEntries(
  TLS_CIPHER_CATALOG.map((suite) => [suite.name, suite.code]),
);

export const CURVE_CODE_MAP: Record<string, number> = {
  X25519: 29,
  'P-256': 23,
  'P-384': 24,
  'P-521': 25,
  PRIME256V1: 23,
  SECP384R1: 24,
  SECP521R1: 25,
};
