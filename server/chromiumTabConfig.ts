import { resolveProfileDeviceMetrics } from '../src/shared/devices';
import {
  buildExtensionInitScripts,
  buildPrivacyInitScript,
  buildProfileExtraHeaders,
  buildRuntimeTelemetryScript,
} from '../src/shared/rules';
import { resolveMaxAssetSizeBytes } from '../src/shared/scrapeAssets';
import { clampCpuThrottleRate, resolveCdpNetworkConditions } from '../src/shared/throttling';
import type {
  BrowserProfile,
  ChromiumExtension,
  CookieItem,
  MockRule,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  ScrapeConfig,
  ScriptMonitorConfig,
  StorageChangeRecord,
} from '../src/shared/types';
import type { CdpClient } from './cdpClient';

export interface TabInitScriptHandles {
  cdp: CdpClient;
  privacyInitScriptId: string | null;
  telemetryScriptId: string | null;
  extensionScriptId: string | null;
}

export interface TabPolicyConfig {
  profile: BrowserProfile;
  plugins: PluginDefinition[];
  scrapeConfig: ScrapeConfig;
  scriptMonitorConfig: ScriptMonitorConfig;
  interceptorEnabled: boolean;
  oauthTokens: OAuthTokenEntry[];
  mockRules: MockRule[];
  proxyHeaderRules: ProxyHeaderRule[];
  extensions: ChromiumExtension[];
}

/**
 * Constructs hardened headless Chromium CLI launch arguments for an isolated profile.
 */
export function buildChromiumLaunchArgs(params: {
  userDataDir: string;
  proxyPort: number;
  profile: Pick<BrowserProfile, 'viewportWidth' | 'viewportHeight' | 'webrtcMode'>;
}): string[] {
  const args = [
    '--headless',
    '--remote-debugging-port=0',
    `--user-data-dir=${params.userDataDir}`,
    `--proxy-server=http://127.0.0.1:${params.proxyPort}`,
    '--proxy-bypass-list=<-loopback>',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    `--window-size=${params.profile.viewportWidth},${params.profile.viewportHeight}`,
    '--mute-audio',
    'about:blank',
  ];

  if (params.profile.webrtcMode !== 'default') {
    args.push(
      '--webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    );
  }

  return args;
}

/**
 * Replaces a previously registered CDP `addScriptToEvaluateOnNewDocument` script cleanly.
 */
async function replaceDocumentInitScript(
  cdp: CdpClient,
  previousId: string | null,
  source: string | null,
): Promise<string | null> {
  if (previousId) {
    try {
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: previousId });
    } catch {
      // Ignore if script identifier was already cleared
    }
  }
  if (!source) return null;
  const added = await cdp.send<{ identifier?: string }>('Page.addScriptToEvaluateOnNewDocument', { source });
  return added?.identifier || null;
}

/**
 * Applies profile emulation metrics, User-Agent, timezone, throttling, init scripts,
 * CDP Fetch interception patterns, and response buffer sizing to a Chromium tab.
 */
export async function applyTabProfileAndPolicies(
  tab: TabInitScriptHandles,
  config: TabPolicyConfig,
): Promise<void> {
  const { profile, plugins, scrapeConfig, scriptMonitorConfig } = config;
  const metrics = resolveProfileDeviceMetrics(profile);

  await tab.cdp.send('Emulation.setDeviceMetricsOverride', {
    width: metrics.width,
    height: metrics.height,
    deviceScaleFactor: metrics.deviceScaleFactor,
    mobile: metrics.isMobile,
    screenWidth: metrics.width,
    screenHeight: metrics.height,
  });

  try {
    await tab.cdp.send('Emulation.setTouchEmulationEnabled', {
      enabled: metrics.hasTouch,
      maxTouchPoints: metrics.hasTouch ? 5 : 0,
    });
  } catch {
    // Ignore if touch emulation is unsupported
  }

  await tab.cdp.send('Emulation.setUserAgentOverride', {
    userAgent: profile.userAgent,
    platform: profile.fingerprint.platform,
    acceptLanguage: profile.fingerprint.languages.join(','),
  });

  try {
    await tab.cdp.send('Emulation.setTimezoneOverride', {
      timezoneId: profile.fingerprint.timezone || 'UTC',
    });
  } catch {
    // Ignore duplicate timezone
  }

  await tab.cdp.send('Network.setExtraHTTPHeaders', {
    headers: buildProfileExtraHeaders(profile),
  });

  try {
    await tab.cdp.send('Emulation.setCPUThrottlingRate', {
      rate: clampCpuThrottleRate(profile.throttling?.cpuRate),
    });
  } catch {
    // Ignore if CPU throttling unsupported in older target
  }

  const netConditions = resolveCdpNetworkConditions(profile.throttling, profile.offlineMode);
  await tab.cdp.send('Network.emulateNetworkConditions', netConditions);

  tab.privacyInitScriptId = await replaceDocumentInitScript(
    tab.cdp,
    tab.privacyInitScriptId,
    buildPrivacyInitScript(profile, plugins),
  );

  tab.telemetryScriptId = await replaceDocumentInitScript(
    tab.cdp,
    tab.telemetryScriptId,
    buildRuntimeTelemetryScript(scrapeConfig, scriptMonitorConfig),
  );

  tab.extensionScriptId = await replaceDocumentInitScript(
    tab.cdp,
    tab.extensionScriptId,
    buildExtensionInitScripts(config.extensions) || null,
  );

  // Enable or disable CDP Fetch for Request Interceptor, Mock Rules, OAuth Vault, Persistent Headers, or Script URL blocking
  const hasActiveOAuth = config.oauthTokens.some((t) => t.enabled && t.accessToken.trim().length > 0);
  const hasActiveMock = config.mockRules.some((r) => r.enabled && r.urlPattern.trim().length > 0);
  const hasActiveProxyHeaders = config.proxyHeaderRules.some((r) => r.enabled && r.name.trim().length > 0);
  try {
    if (config.interceptorEnabled || hasActiveOAuth || hasActiveMock || hasActiveProxyHeaders) {
      await tab.cdp.send('Fetch.enable', {
        patterns: [{ urlPattern: '*', requestStage: 'Request' }],
      });
    } else if (scriptMonitorConfig.enabled && scriptMonitorConfig.blockedUrlPatterns.length > 0) {
      await tab.cdp.send('Fetch.enable', {
        patterns: [{ urlPattern: '*', requestStage: 'Request', resourceType: 'Script' }],
      });
    } else {
      await tab.cdp.send('Fetch.disable');
    }
  } catch {
    // Ignore if Fetch wasn't enabled
  }

  // Keep CDP Network response body buffer large enough for the user's configured max-per-asset MB limit
  try {
    const configuredMaxBytes = resolveMaxAssetSizeBytes(scrapeConfig);
    const maxResourceBufferSize = Math.min(256 * 1024 * 1024, Math.max(10 * 1024 * 1024, configuredMaxBytes));
    const maxTotalBufferSize = Math.min(512 * 1024 * 1024, Math.max(50 * 1024 * 1024, maxResourceBufferSize * 2));
    await tab.cdp.send('Network.enable', {
      maxResourceBufferSize,
      maxTotalBufferSize,
    });
  } catch {
    // Ignore if tab is closing
  }
}

/**
 * Pure diff computing cookie set/update/remove telemetry records from consecutive snapshots.
 */
export function diffCookiesToStorageChanges(
  cookies: readonly CookieItem[],
  previousMap: ReadonlyMap<string, string>,
  currentUrl: string,
  nextSeq: () => number,
  now = new Date().toISOString(),
): { nextMap: Map<string, string>; changes: StorageChangeRecord[] } {
  const nextMap = new Map<string, string>();
  const changes: StorageChangeRecord[] = [];

  for (const c of cookies) {
    const k = `${c.domain}|${c.path}|${c.name}`;
    nextMap.set(k, c.value);
    const prevVal = previousMap.get(k);
    if (prevVal === undefined || prevVal !== c.value) {
      changes.push({
        id: `ck-${nextSeq()}`,
        timestamp: now,
        storageType: 'cookie',
        operation: 'set',
        url: currentUrl,
        key: c.name,
        oldValue: prevVal,
        newValue: c.value,
        detail: `domain=${c.domain} path=${c.path}`,
      });
    }
  }

  for (const [k, prevVal] of previousMap.entries()) {
    if (!nextMap.has(k)) {
      const [, , name] = k.split('|');
      changes.push({
        id: `ck-${nextSeq()}`,
        timestamp: now,
        storageType: 'cookie',
        operation: 'remove',
        url: currentUrl,
        key: name || k,
        oldValue: prevVal,
      });
    }
  }

  return { nextMap, changes };
}
