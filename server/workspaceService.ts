import {
  createDefaultExtensions,
  createDefaultInterceptorConfig,
  createDefaultMockRules,
  createDefaultOAuthTokens,
  createDefaultProxyHeaderRules,
  createDefaultScrapeConfig,
  createDefaultScriptMonitorConfig,
  createInitialWorkspaceSnapshot,
  normalizeWorkspaceSnapshot,
} from '../src/shared/defaults';
import type {
  BrowserProfile,
  ChromiumExtension,
  ConsoleLogEntry,
  DevicePreset,
  FuzzRunSummary,
  InterceptedRequest,
  LoadTestRunSummary,
  MessagingRecord,
  MockRule,
  NetworkLogEntry,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyHeaderRule,
  RequestInterceptorConfig,
  ScrapeConfig,
  ScrapeZipExportOptions,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  ScriptCompilationEvent,
  ScriptMonitorConfig,
  StorageChangeRecord,
  VaultStateSummary,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from '../src/shared/types';
import type { ChromiumEngine } from './chromium';
import type { ExtensionStore } from './extensions';
import type { ApiFuzzRunner } from './fuzzer';
import type { LoadTestRunner } from './loadTester';
import type { ScrapeLogger } from './scraper';
import type { EncryptedVaultStore } from './vault';

export interface WorkspaceBootstrapPayload {
  vault: VaultStateSummary;
  proxyPort: number;
  browser: ReturnType<ChromiumEngine['getStatus']>;
  workspace: WorkspaceSnapshot | null;
  pendingIntercepts: InterceptedRequest[];
  networkLogs: NetworkLogEntry[];
  consoleLogs: ConsoleLogEntry[];
  scrapedNetwork: ScrapedNetworkRecord[];
  storageChanges: StorageChangeRecord[];
  messagingRecords: MessagingRecord[];
  scriptEvents: ScriptCompilationEvent[];
  scrapedAssets: ScrapedAssetRecord[];
  wsFrames: WebSocketFrameEntry[];
  wsConnections: WebSocketConnectionInfo[];
  activeLoadTest: LoadTestRunSummary | null;
  activeFuzzRun: FuzzRunSummary | null;
}

export interface PolicySyncTargets {
  chromium: Pick<ChromiumEngine, 'updateRuntimePolicies'>;
  extensionStore?: Pick<ExtensionStore, 'syncAll'>;
}

export interface BootstrapPayloadSources {
  proxyPort: number;
  chromium: Pick<ChromiumEngine, 'getStatus' | 'getPendingIntercepts'>;
  scrapeLogger: Pick<
    ScrapeLogger,
    'scrapedNetwork' | 'storageChanges' | 'messagingRecords' | 'scriptEvents' | 'scrapedAssets'
  >;
  loadTester: Pick<LoadTestRunner, 'getLatestSummary'>;
  fuzzRunner: Pick<ApiFuzzRunner, 'getLatestSummary'>;
  networkBuffer: NetworkLogEntry[];
  consoleBuffer: ConsoleLogEntry[];
  wsFramesBuffer: WebSocketFrameEntry[];
  wsConnectionsMap: Map<string, WebSocketConnectionInfo>;
}

/**
 * Pure helper to upsert an item by `id` into an immutable array.
 */
export function upsertItemById<T extends { id: string }>(
  list: T[] | undefined,
  item: T,
  position: 'prepend' | 'append' = 'prepend',
): T[] {
  const safeList = list || [];
  const exists = safeList.some((existing) => existing.id === item.id);
  if (exists) {
    return safeList.map((existing) => (existing.id === item.id ? item : existing));
  }
  return position === 'prepend' ? [item, ...safeList] : [...safeList, item];
}

/**
 * Pure helper to parse ScrapeZipExportOptions from query parameters (`0` / `false` disables).
 */
export function parseScrapeZipOptionsFromQuery(query: Record<string, unknown>): ScrapeZipExportOptions {
  const parseFlag = (value: unknown): boolean => value !== '0' && value !== 'false';
  return {
    includeAssets: parseFlag(query.assets),
    includeNetwork: parseFlag(query.network),
    includeStorage: parseFlag(query.storage),
    includeMessaging: parseFlag(query.messaging),
    includeScripts: parseFlag(query.scripts),
    includeLogFile: parseFlag(query.logFile),
  };
}

/**
 * Pure helper to normalize partial ScrapeZipExportOptions from JSON request bodies.
 */
export function normalizeScrapeZipOptions(raw?: Partial<ScrapeZipExportOptions>): ScrapeZipExportOptions {
  return {
    includeAssets: raw?.includeAssets !== false,
    includeNetwork: raw?.includeNetwork !== false,
    includeStorage: raw?.includeStorage !== false,
    includeMessaging: raw?.includeMessaging !== false,
    includeScripts: raw?.includeScripts !== false,
    includeLogFile: raw?.includeLogFile !== false,
  };
}

/**
 * Cohesive repository/application service over EncryptedVaultStore that centralizes
 * snapshot normalization, policy selectors, immutable mutations, and Chromium policy sync.
 */
export class WorkspaceService {
  private readonly vault: Pick<EncryptedVaultStore, 'getSnapshot' | 'getSummary' | 'updateSnapshot'>;
  private fallbackSnapshot: WorkspaceSnapshot;

  constructor(vault: Pick<EncryptedVaultStore, 'getSnapshot' | 'getSummary' | 'updateSnapshot'>) {
    this.vault = vault;
    this.fallbackSnapshot = normalizeWorkspaceSnapshot(vault.getSnapshot() || createInitialWorkspaceSnapshot());
  }

  public getActiveSnapshot(): WorkspaceSnapshot {
    const fromVault = this.vault.getSnapshot();
    if (fromVault) {
      const normalized = normalizeWorkspaceSnapshot(fromVault);
      this.fallbackSnapshot = normalized;
      return normalized;
    }
    return this.fallbackSnapshot;
  }

  public getActiveProfile(): BrowserProfile {
    const snap = this.getActiveSnapshot();
    return (
      snap.profiles.find((p) => p.id === snap.activeProfileId) ||
      snap.profiles[0] ||
      createInitialWorkspaceSnapshot().profiles[0]
    );
  }

  public getPlugins(): PluginDefinition[] {
    return this.getActiveSnapshot().plugins;
  }

  public getScrapeConfig(): ScrapeConfig {
    return this.getActiveSnapshot().scrapeConfig || createDefaultScrapeConfig();
  }

  public getScriptConfig(): ScriptMonitorConfig {
    return this.getActiveSnapshot().scriptMonitorConfig || createDefaultScriptMonitorConfig();
  }

  public getInterceptorConfig(): RequestInterceptorConfig {
    return this.getActiveSnapshot().interceptorConfig || createDefaultInterceptorConfig();
  }

  public getOAuthTokens(): OAuthTokenEntry[] {
    return this.getActiveSnapshot().oauthTokens || createDefaultOAuthTokens();
  }

  public getMockRules(): MockRule[] {
    return this.getActiveSnapshot().mockRules || createDefaultMockRules();
  }

  public getProxyHeaderRules(): ProxyHeaderRule[] {
    return this.getActiveSnapshot().proxyHeaderRules || createDefaultProxyHeaderRules();
  }

  public getExtensions(): ChromiumExtension[] {
    return this.getActiveSnapshot().extensions || createDefaultExtensions();
  }

  public getCustomDevicePresets(): DevicePreset[] {
    return this.getActiveSnapshot().customDevicePresets || [];
  }

  public mutate(updater: (current: WorkspaceSnapshot) => WorkspaceSnapshot): WorkspaceSnapshot {
    const next = this.vault.updateSnapshot((raw) => updater(normalizeWorkspaceSnapshot(raw)));
    const normalized = normalizeWorkspaceSnapshot(next);
    this.fallbackSnapshot = normalized;
    return normalized;
  }

  /**
   * Synchronizes every runtime policy from the workspace snapshot into Chromium & ExtensionStore,
   * ensuring unlock/reset/import never omit any policy subsystem (such as proxyHeaderRules).
   */
  public async syncAllRuntimePolicies(
    targets: PolicySyncTargets,
    snapshot?: WorkspaceSnapshot,
  ): Promise<void> {
    const snap = normalizeWorkspaceSnapshot(snapshot || this.getActiveSnapshot());
    if (targets.extensionStore) {
      targets.extensionStore.syncAll(snap.extensions || []);
    }
    await targets.chromium.updateRuntimePolicies({
      scrapeConfig: snap.scrapeConfig,
      scriptMonitorConfig: snap.scriptMonitorConfig,
      interceptorConfig: snap.interceptorConfig,
      oauthTokens: snap.oauthTokens,
      mockRules: snap.mockRules,
      proxyHeaderRules: snap.proxyHeaderRules,
      extensions: snap.extensions,
    });
  }

  public buildStatePayload(
    proxyPort: number,
    chromium: Pick<ChromiumEngine, 'getStatus' | 'getPendingIntercepts'>,
  ) {
    const vaultSummary = this.vault.getSummary();
    return {
      vault: vaultSummary,
      proxyPort,
      browser: chromium.getStatus(),
      workspace: vaultSummary.unlocked ? this.getActiveSnapshot() : null,
      pendingIntercepts: chromium.getPendingIntercepts(),
    };
  }

  /**
   * Single source of truth for full state hydration (shared by WebSocket `init` and `GET /api/state`).
   */
  public buildBootstrapPayload(sources: BootstrapPayloadSources): WorkspaceBootstrapPayload {
    return {
      ...this.buildStatePayload(sources.proxyPort, sources.chromium),
      networkLogs: sources.networkBuffer.slice(0, 120),
      consoleLogs: sources.consoleBuffer.slice(0, 120),
      scrapedNetwork: sources.scrapeLogger.scrapedNetwork.slice(0, 120),
      storageChanges: sources.scrapeLogger.storageChanges.slice(0, 120),
      messagingRecords: sources.scrapeLogger.messagingRecords.slice(0, 120),
      scriptEvents: sources.scrapeLogger.scriptEvents.slice(0, 120),
      scrapedAssets: sources.scrapeLogger.scrapedAssets.slice(0, 150),
      wsFrames: sources.wsFramesBuffer.slice(0, 150),
      wsConnections: Array.from(sources.wsConnectionsMap.values()),
      activeLoadTest: sources.loadTester.getLatestSummary(),
      activeFuzzRun: sources.fuzzRunner.getLatestSummary(),
    };
  }
}
