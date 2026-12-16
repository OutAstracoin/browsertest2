import {
  macroStepsToPlaywrightCode as renderPlaywrightCode,
  parseAutomationScript,
  stepsToAutomationScript,
} from './automationScript';
import {
  buildExtensionInitScripts,
  buildPrivacyInitScript,
  buildRuntimeTelemetryScript,
} from './browserScripts';
import { sanitizeUserAgent } from './devices';
import { isMetadataHost } from './networkSafety';
import { oauthHeaderError } from './oauth';
import { injectedHeaderError } from './proxyHeaders';
import type {
  BrowserProfile,
  ExportBundle,
  MacroStep,
  PluginDefinition,
  ScrapeConfig,
  ScriptMonitorConfig,
  UpstreamProxyConfig,
  WorkspaceSnapshot,
} from './types';

export {
  buildExtensionInitScripts,
  buildPrivacyInitScript,
  buildRuntimeTelemetryScript,
  parseAutomationScript,
  stepsToAutomationScript,
};

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}

export function normalizeNavigationUrl(
  rawInput: string,
  localOrigin = 'http://127.0.0.1:3000',
): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL cannot be empty.' };
  }

  // Block dangerous schemes upfront
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('file:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('chrome://') ||
    lower.startsWith('about:')
  ) {
    return { valid: false, error: 'Only http:// and https:// URLs are permitted.' };
  }

  let candidate = trimmed;
  if (trimmed.startsWith('/')) {
    candidate = `${localOrigin.replace(/\/$/, '')}${trimmed}`;
  } else if (!/^https?:\/\//i.test(trimmed)) {
    candidate = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Unsupported protocol; use http or https.' };
    }
    const hostname = parsed.hostname.toLowerCase();
    // Always block cloud metadata link-local addresses
    if (isMetadataHost(hostname)) {
      return { valid: false, error: 'Link-local metadata endpoints are blocked.' };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, error: 'Malformed URL.' };
  }
}

export const SUPPORTED_UPSTREAM_PROXY_PROTOCOLS = ['http', 'https', 'socks4', 'socks5'] as const;

export function normalizeUpstreamProxyProtocol(
  raw?: string | null,
): UpstreamProxyConfig['protocol'] {
  const lower = String(raw || '').trim().toLowerCase();
  if (lower === 'https' || lower === 'socks4' || lower === 'socks5' || lower === 'http') {
    return lower;
  }
  if (lower === 'socks4a') return 'socks4';
  if (lower === 'socks5h' || lower === 'socks') return 'socks5';
  return 'http';
}

export function parseUpstreamProxyUrl(raw: string): {
  valid: boolean;
  config?: Omit<UpstreamProxyConfig, 'enabled'>;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a proxy URL (e.g. socks5://user:pass@host:1080).' };
  }
  const withScheme = /^[a-z0-9+.-]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const schemeMatch = withScheme.match(/^([a-z0-9+.-]+):\/\//i);
  const rawScheme = (schemeMatch?.[1] || '').toLowerCase();
  const allowedSchemes = new Set(['http', 'https', 'socks4', 'socks4a', 'socks5', 'socks5h', 'socks']);
  if (!allowedSchemes.has(rawScheme)) {
    return { valid: false, error: 'Supported proxy schemes: http://, https://, socks4://, socks5://' };
  }
  const protocol = normalizeUpstreamProxyProtocol(rawScheme);

  try {
    // Parse authority using http:// substitute since Node/browser URL may treat socks* as opaque
    const normalizedForUrl = withScheme.replace(/^[a-z0-9+.-]+:\/\//i, 'http://');
    const parsed = new URL(normalizedForUrl);
    const host = parsed.hostname;
    const defaultPort = protocol === 'https' ? 8443 : protocol === 'http' ? 8080 : 1080;
    // URL drops :80 because the temporary parsing scheme is HTTP.
    const authority = normalizedForUrl.slice('http://'.length).split(/[/?#]/, 1)[0];
    const port = parsed.port ? Number(parsed.port) : /:0*80$/.test(authority) ? 80 : defaultPort;
    const username = parsed.username ? decodeURIComponent(parsed.username) : '';
    const password = parsed.password ? decodeURIComponent(parsed.password) : '';

    const candidate: UpstreamProxyConfig = {
      enabled: true,
      protocol,
      host,
      port,
      username,
      password,
    };
    const check = validateUpstreamProxy(candidate);
    if (!check.valid) {
      return { valid: false, error: check.error };
    }
    return {
      valid: true,
      config: {
        protocol,
        host,
        port,
        username,
        password,
      },
    };
  } catch {
    return { valid: false, error: 'Malformed proxy URL. Use scheme://[user:pass@]host:port' };
  }
}

// A one-run acknowledgement, separate from saved proxy settings. Change it if the data sharing changes.
export const PROXY_CHECK_CONSENT = 'httpbin.org:direct-https+proxy-http-https;proxycheck.io:direct-exit-ip-v1';

export function validateUpstreamProxy(config: UpstreamProxyConfig): { valid: boolean; error?: string } {
  if (!config || typeof config.enabled !== 'boolean' ||
      (config.protocol != null && typeof config.protocol !== 'string') ||
      (config.username != null && typeof config.username !== 'string') ||
      (config.password != null && typeof config.password !== 'string')) {
    return { valid: false, error: 'Invalid upstream proxy configuration.' };
  }
  const rawProto = String(config.protocol || 'http').trim().toLowerCase();
  if (
    rawProto !== 'http' &&
    rawProto !== 'https' &&
    rawProto !== 'socks4' &&
    rawProto !== 'socks5'
  ) {
    return {
      valid: false,
      error: 'Upstream proxy protocol must be http, https, socks4, or socks5.',
    };
  }
  if (!config.enabled) {
    return { valid: true };
  }
  const host = typeof config.host === 'string' ? config.host.trim().toLowerCase() : '';
  if (!host) {
    return { valid: false, error: 'Upstream proxy host is required when enabled.' };
  }
  if (isMetadataHost(host)) {
    return { valid: false, error: 'Blocked metadata address for upstream proxy.' };
  }
  if (!/^[a-z0-9.-]+$/.test(host) && !/^\[[0-9a-f:]+\]$/.test(host)) {
    return { valid: false, error: 'Invalid proxy hostname.' };
  }
  const port = typeof config.port === 'string' || typeof config.port === 'number' ? Number(config.port) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, error: 'Upstream proxy port must be between 1 and 65535.' };
  }
  if (config.username && /[\r\n\0]/.test(config.username)) {
    return { valid: false, error: 'Proxy username cannot contain newline or null characters.' };
  }
  if (config.password && /[\r\n\0]/.test(config.password)) {
    return { valid: false, error: 'Proxy password cannot contain newline or null characters.' };
  }
  if (rawProto === 'socks5') {
    const enc = new TextEncoder();
    if (config.username && enc.encode(config.username).length > 255) {
      return { valid: false, error: 'SOCKS5 username cannot exceed 255 bytes.' };
    }
    if (config.password && enc.encode(config.password).length > 255) {
      return { valid: false, error: 'SOCKS5 password cannot exceed 255 bytes.' };
    }
  }
  return { valid: true };
}

export interface EvaluatedPluginNetworkResult {
  blocked: boolean;
  headers: Record<string, string>;
  tags: string[];
}

export function applyPluginNetworkRules(
  url: string,
  baseHeaders: Record<string, string>,
  plugins: PluginDefinition[],
): EvaluatedPluginNetworkResult {
  const headers: Record<string, string> = { ...baseHeaders };
  const tags: string[] = [];
  let blocked = false;

  for (const plugin of plugins) {
    if (!plugin.enabled) continue;
    for (const rule of plugin.networkRules) {
      if (!rule.urlPattern || !url.includes(rule.urlPattern)) continue;
      if (rule.tagLabel && !tags.includes(rule.tagLabel)) {
        tags.push(rule.tagLabel);
      }
      if (rule.action === 'block') {
        blocked = true;
      } else if (rule.action === 'add-header' && rule.headerName &&
          !injectedHeaderError(rule.headerName, rule.headerValue ?? '')) {
        headers[rule.headerName.trim()] = rule.headerValue ?? '';
      } else if (rule.action === 'remove-header' && rule.headerName) {
        const targetLower = rule.headerName.toLowerCase();
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === targetLower) {
            delete headers[key];
          }
        }
      }
    }
  }

  return { blocked, headers, tags };
}

export function buildProfileExtraHeaders(profile: BrowserProfile): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const h of profile.customHeaders) {
    if (h.enabled && !injectedHeaderError(h.name, h.value)) {
      headers[h.name.trim()] = h.value;
    }
  }
  if (
    profile.challengeConfig.stagingBypassEnabled &&
    profile.challengeConfig.stagingBypassHeader.trim() &&
    profile.challengeConfig.stagingBypassToken.trim() &&
    !injectedHeaderError(profile.challengeConfig.stagingBypassHeader, profile.challengeConfig.stagingBypassToken)
  ) {
    headers[profile.challengeConfig.stagingBypassHeader.trim()] =
      profile.challengeConfig.stagingBypassToken.trim();
  }
  return headers;
}

export function macroStepsToPlaywrightCode(
  suiteName: string,
  targetUrl: string,
  steps: MacroStep[],
  profile: BrowserProfile,
): string {
  return renderPlaywrightCode(suiteName, targetUrl, steps, profile, buildProfileExtraHeaders(profile));
}

export function profileDirectoryName(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

// Keep directory comparisons portable across case-sensitive and Windows filesystems.
export function profileDirectoryKey(id: string): string {
  return profileDirectoryName(id).toLowerCase();
}

export function profileSettingsError(profile: BrowserProfile): string | undefined {
  if (typeof profile?.id !== 'string' || !profile.id.trim() ||
      typeof profile.name !== 'string' || !profile.name.trim()) return 'Profile id and name are required.';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(profile.id)) return 'Reserved profile directory name.';
  const userAgent = sanitizeUserAgent(profile.userAgent);
  if (!userAgent.valid) return userAgent.error;
  const proxy = validateUpstreamProxy(profile.upstreamProxy);
  if (!proxy.valid) return proxy.error;
  if (!Array.isArray(profile.fingerprint?.languages) ||
      !profile.fingerprint.languages.every((language) => typeof language === 'string') ||
      !Array.isArray(profile.customHeaders) || typeof profile.challengeConfig?.stagingBypassEnabled !== 'boolean') {
    return 'Invalid fingerprint, custom headers or challenge settings.';
  }
  const headers: Array<{ name: string; value: string; enabled: boolean }> = [...profile.customHeaders];
  const challenge = profile.challengeConfig;
  if (challenge.stagingBypassEnabled) {
    headers.push({ name: challenge.stagingBypassHeader, value: challenge.stagingBypassToken, enabled: true });
  }
  for (const header of headers) {
    if (typeof header?.name !== 'string' || typeof header.value !== 'string') return 'Invalid profile header.';
    if (!header.enabled) continue;
    const error = injectedHeaderError(header.name, header.value);
    if (error) return error;
  }
  return undefined;
}

export function validateWorkspaceImport(raw: unknown): {
  valid: boolean;
  snapshot?: WorkspaceSnapshot;
  encryptedBundle?: ExportBundle;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Import file must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  // Encrypted ExportBundle
  if (obj.encrypted === true) {
    if (!obj.ciphertext || typeof obj.ciphertext !== 'object') {
      return { valid: false, error: 'Encrypted bundle is missing its ciphertext.' };
    }
    const ct = obj.ciphertext as Record<string, unknown>;
    if (
      typeof ct.salt === 'string' &&
      typeof ct.iv === 'string' &&
      typeof ct.tag === 'string' &&
      typeof ct.data === 'string'
    ) {
      return {
        valid: true,
        encryptedBundle: obj as unknown as ExportBundle,
      };
    }
    return { valid: false, error: 'Encrypted bundle is missing required cipher fields.' };
  }

  // Plain ExportBundle wrapping payload or direct WorkspaceSnapshot
  const candidate = (obj.payload && typeof obj.payload === 'object'
    ? obj.payload
    : obj) as Record<string, unknown>;

  if (!Array.isArray(candidate.profiles) || candidate.profiles.length === 0) {
    return { valid: false, error: 'Configuration must include at least one browser profile.' };
  }
  const directories = new Set<string>();
  for (const profile of candidate.profiles as BrowserProfile[]) {
    const error = profileSettingsError(profile);
    if (error) return { valid: false, error };
    const key = profileDirectoryKey(profile.id);
    if (directories.has(key)) return { valid: false, error: 'Two profiles would share the same Chromium directory.' };
    directories.add(key);
  }

  const snapshot: WorkspaceSnapshot = {
    version: typeof candidate.version === 'number' ? candidate.version : 1,
    activeProfileId:
      typeof candidate.activeProfileId === 'string'
        ? candidate.activeProfileId
        : (candidate.profiles[0] as BrowserProfile).id,
    profiles: candidate.profiles as BrowserProfile[],
    suites: Array.isArray(candidate.suites) ? (candidate.suites as WorkspaceSnapshot['suites']) : [],
    plugins: Array.isArray(candidate.plugins) ? (candidate.plugins as WorkspaceSnapshot['plugins']) : [],
    recordings: Array.isArray(candidate.recordings) ? (candidate.recordings as WorkspaceSnapshot['recordings']) : [],
    ...(candidate.scrapeConfig ? { scrapeConfig: candidate.scrapeConfig as WorkspaceSnapshot['scrapeConfig'] } : {}),
    ...(candidate.scriptMonitorConfig ? { scriptMonitorConfig: candidate.scriptMonitorConfig as WorkspaceSnapshot['scriptMonitorConfig'] } : {}),
    ...(Array.isArray(candidate.extensions) ? { extensions: candidate.extensions as WorkspaceSnapshot['extensions'] } : {}),
    ...(Array.isArray(candidate.loadTestSuites) ? { loadTestSuites: candidate.loadTestSuites as WorkspaceSnapshot['loadTestSuites'] } : {}),
    ...(Array.isArray(candidate.loadTestHistory) ? { loadTestHistory: candidate.loadTestHistory as WorkspaceSnapshot['loadTestHistory'] } : {}),
    ...(candidate.interceptorConfig ? { interceptorConfig: candidate.interceptorConfig as WorkspaceSnapshot['interceptorConfig'] } : {}),
    ...(Array.isArray(candidate.oauthTokens) ? { oauthTokens: candidate.oauthTokens as WorkspaceSnapshot['oauthTokens'] } : {}),
    ...(Array.isArray(candidate.mockRules) ? { mockRules: candidate.mockRules as WorkspaceSnapshot['mockRules'] } : {}),
    ...(Array.isArray(candidate.proxyHeaderRules) ? { proxyHeaderRules: candidate.proxyHeaderRules as WorkspaceSnapshot['proxyHeaderRules'] } : {}),
    ...(Array.isArray(candidate.customDevicePresets) ? { customDevicePresets: candidate.customDevicePresets as WorkspaceSnapshot['customDevicePresets'] } : {}),
    ...(Array.isArray(candidate.matchReplaceRules) ? { matchReplaceRules: candidate.matchReplaceRules as WorkspaceSnapshot['matchReplaceRules'] } : {}),
    ...(Array.isArray(candidate.bcheckScripts) ? { bcheckScripts: candidate.bcheckScripts as WorkspaceSnapshot['bcheckScripts'] } : {}),
    ...(candidate.proxyMitmConfig ? { proxyMitmConfig: candidate.proxyMitmConfig as WorkspaceSnapshot['proxyMitmConfig'] } : {}),
  };

  for (const token of snapshot.oauthTokens ?? []) {
    const error = oauthHeaderError(token);
    if (error) return { valid: false, error };
  }
  return { valid: true, snapshot };
}

export function shouldScrapeUrl(rawUrl: string, config: ScrapeConfig): boolean {
  if (!config.enabled) return false;
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === 'about:blank') return false;

  let hostname = '';
  try {
    hostname = new URL(trimmed).hostname.toLowerCase();
  } catch {
    hostname = '';
  }
  const lowerUrl = trimmed.toLowerCase();

  for (const rule of config.excludedUrlRules) {
    if (!rule.enabled || !rule.pattern.trim()) continue;
    const pat = rule.pattern.trim().toLowerCase();
    // Wildcard domain or URL match (e.g. *.example.com or example.com)
    if (pat.startsWith('*.')) {
      const bare = pat.slice(2);
      if (hostname === bare || hostname.endsWith(`.${bare}`)) return false;
    } else if (hostname && (hostname === pat || hostname.endsWith(`.${pat}`))) {
      return false;
    } else if (lowerUrl.includes(pat)) {
      return false;
    }
  }
  return true;
}

export function shouldBlockScriptUrl(rawUrl: string, config: ScriptMonitorConfig): boolean {
  if (!config.enabled || !rawUrl) return false;
  const lower = rawUrl.toLowerCase();
  for (const pat of config.blockedUrlPatterns) {
    const clean = pat.trim().toLowerCase();
    if (clean && lower.includes(clean)) {
      return true;
    }
  }
  return false;
}

export function sanitizeLogFileName(name: string): string {
  const base = (name || 'session-scrape-log.txt')
    .replace(/\.\.+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[._-]+/, '');
  const nonEmpty = base || 'session-scrape-log.txt';
  return nonEmpty.endsWith('.txt') ? nonEmpty : `${nonEmpty}.txt`;
}

export function formatExternalScrapeLogLine(entry: {
  timestamp: string;
  category: string;
  url: string;
  summary: string;
  detail?: string;
}): string {
  const cleanSummary = entry.summary.replace(/\r?\n/g, ' ').slice(0, 600);
  const cleanDetail = entry.detail ? ` | Detail: ${entry.detail.replace(/\r?\n/g, ' ').slice(0, 1200)}` : '';
  return `[${entry.timestamp}] [${entry.category}] [${entry.url}] ${cleanSummary}${cleanDetail}`;
}


