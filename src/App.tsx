import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserViewport } from './components/BrowserViewport';
import { InspectorPanel } from './components/InspectorPanel';
import { PopoutViewportShell } from './components/PopoutViewportShell';
import type { TlsProbeResult } from './components/PrivacyPanel';
import { SidebarNav } from './components/SidebarNav';
import { TopBar, type WorkbenchTab } from './components/TopBar';
import { VaultLockScreen } from './components/VaultLockScreen';
import { useWorkbenchSocket, type BrowserRuntimeStatus, type ScreencastFrame } from './hooks/useWorkbenchSocket';
import {
  createDefaultExtensions,
  createDefaultInterceptorConfig,
  createDefaultLoadTestSuites,
  createDefaultMockRules,
  createDefaultOAuthTokens,
  createDefaultProxyHeaderRules,
  createDefaultScrapeConfig,
  createDefaultScriptMonitorConfig,
  createInitialWorkspaceSnapshot,
  normalizeWorkspaceSnapshot,
} from './shared/defaults';
import { extractGraphQLTraffic } from './shared/graphql';
import { buildHarArchive } from './shared/har';
import { buildMultiRequestShellScript, buildPostmanCollection } from './shared/requestExport';
import { runSecurityVulnerabilityScan } from './shared/securityScan';
import type {
  AutomationSuite,
  BrowserProfile,
  ChromiumExtension,
  ConsoleLogEntry,
  CookieItem,
  ExportBundle,
  FuzzRunConfig,
  FuzzRunSummary,
  InterceptedRequest,
  InterceptorResolution,
  LoadTestConfig,
  LoadTestRunSummary,
  LoadTestSuite,
  MacroStep,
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
  SessionRecordingMeta,
  StorageChangeRecord,
  ThrottlingConfig,
  TlsFingerprintConfig,
  VaultStateSummary,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from './shared/types';
import { apiJson, triggerClientDownload } from './utils/apiClient';
import { loadOfflineWorkspace, saveOfflineWorkspace } from './utils/offlineDb';

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  retries = 2,
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  });
}

interface PanelErrorBoundaryProps {
  resetKey: string;
  children: React.ReactNode;
}

interface PanelErrorBoundaryState {
  error: Error | null;
}

class PanelErrorBoundary extends React.Component<PanelErrorBoundaryProps, PanelErrorBoundaryState> {
  public override state: PanelErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): PanelErrorBoundaryState {
    return { error };
  }

  public override componentDidUpdate(prevProps: PanelErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  public override render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="panel-chrome p-6 border-2 border-red-500/40 bg-[var(--surface)] space-y-3 font-mono text-xs"
        >
          <div className="font-bold text-red-400">Workbench module failed to load</div>
          <div className="text-[var(--ink-muted)] break-all">{this.state.error.message}</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]"
            >
              Retry Module
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 border border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ApiFuzzerPanel = lazyWithRetry(() =>
  import('./components/ApiFuzzerPanel').then((m) => ({ default: m.ApiFuzzerPanel })),
);
const AutomationPanel = lazyWithRetry(() =>
  import('./components/AutomationPanel').then((m) => ({ default: m.AutomationPanel })),
);
const ExportImportPanel = lazyWithRetry(() =>
  import('./components/ExportImportPanel').then((m) => ({ default: m.ExportImportPanel })),
);
const ExtensionsPanel = lazyWithRetry(() =>
  import('./components/ExtensionsPanel').then((m) => ({ default: m.ExtensionsPanel })),
);
const GraphQLInspectorPanel = lazyWithRetry(() =>
  import('./components/GraphQLInspectorPanel').then((m) => ({ default: m.GraphQLInspectorPanel })),
);
const HarDiffPanel = lazyWithRetry(() =>
  import('./components/HarDiffPanel').then((m) => ({ default: m.HarDiffPanel })),
);
const LoadTestPanel = lazyWithRetry(() =>
  import('./components/LoadTestPanel').then((m) => ({ default: m.LoadTestPanel })),
);
const MockRulesPanel = lazyWithRetry(() =>
  import('./components/MockRulesPanel').then((m) => ({ default: m.MockRulesPanel })),
);
const OAuthVaultPanel = lazyWithRetry(() =>
  import('./components/OAuthVaultPanel').then((m) => ({ default: m.OAuthVaultPanel })),
);
const PluginsPanel = lazyWithRetry(() =>
  import('./components/PluginsPanel').then((m) => ({ default: m.PluginsPanel })),
);
const PrivacyPanel = lazyWithRetry(() =>
  import('./components/PrivacyPanel').then((m) => ({ default: m.PrivacyPanel })),
);
const ProfilesVaultPanel = lazyWithRetry(() =>
  import('./components/ProfilesVaultPanel').then((m) => ({ default: m.ProfilesVaultPanel })),
);
const RecordingsPanel = lazyWithRetry(() =>
  import('./components/RecordingsPanel').then((m) => ({ default: m.RecordingsPanel })),
);
const ScraperPanel = lazyWithRetry(() =>
  import('./components/ScraperPanel').then((m) => ({ default: m.ScraperPanel })),
);
const ScriptGuardPanel = lazyWithRetry(() =>
  import('./components/ScriptGuardPanel').then((m) => ({ default: m.ScriptGuardPanel })),
);
const SecurityScanPanel = lazyWithRetry(() =>
  import('./components/SecurityScanPanel').then((m) => ({ default: m.SecurityScanPanel })),
);
const WebSocketInspectorPanel = lazyWithRetry(() =>
  import('./components/WebSocketInspectorPanel').then((m) => ({ default: m.WebSocketInspectorPanel })),
);

const PanelLoadingFallback: React.FC = () => (
  <div className="panel-chrome p-6 font-mono text-xs text-[var(--ink-muted)]" role="status">
    Loading workbench module...
  </div>
);

export default function App() {
  const isPopout = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('popout') === '1';
  }, []);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('prismqa_theme');
    return saved ? saved === 'dark' : true;
  });
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('browser');
  const [vault, setVault] = useState<VaultStateSummary>({
    initialized: true,
    unlocked: true,
    hasCustomPassphrase: false,
    algorithm: 'AES-256-GCM + scrypt',
    lastSavedAt: null,
  });
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => createInitialWorkspaceSnapshot());
  const [proxyPort, setProxyPort] = useState<number>(0);
  const [browserStatus, setBrowserStatus] = useState<BrowserRuntimeStatus>({
    running: false,
    currentUrl: '/sandbox/shop',
    profileId: workspace.activeProfileId,
    isMacroRecording: false,
    isAutomationRunning: false,
    challengePaused: false,
    tabs: [],
  });
  const [latestFrame, setLatestFrame] = useState<ScreencastFrame | null>(null);
  const [networkLogs, setNetworkLogs] = useState<NetworkLogEntry[]>([]);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogEntry[]>([]);
  const [scrapedNetwork, setScrapedNetwork] = useState<ScrapedNetworkRecord[]>([]);
  const [storageChanges, setStorageChanges] = useState<StorageChangeRecord[]>([]);
  const [messagingRecords, setMessagingRecords] = useState<MessagingRecord[]>([]);
  const [scrapedAssets, setScrapedAssets] = useState<ScrapedAssetRecord[]>([]);
  const [scriptEvents, setScriptEvents] = useState<ScriptCompilationEvent[]>([]);
  const [wsFrames, setWsFrames] = useState<WebSocketFrameEntry[]>([]);
  const [wsConnections, setWsConnections] = useState<WebSocketConnectionInfo[]>([]);
  const [activeLoadTest, setActiveLoadTest] = useState<LoadTestRunSummary | null>(null);
  const [activeFuzzRun, setActiveFuzzRun] = useState<FuzzRunSummary | null>(null);
  const [pendingIntercepts, setPendingIntercepts] = useState<InterceptedRequest[]>([]);
  const [cookies, setCookies] = useState<CookieItem[]>([]);
  const [recordedSteps, setRecordedSteps] = useState<MacroStep[]>([]);
  const [lastStepStatus, setLastStepStatus] = useState<{ stepId: string; status: string; description: string } | null>(
    null,
  );
  const [challengePaused, setChallengePaused] = useState<{ selector: string; url: string } | null>(null);
  const [offlineSyncTime, setOfflineSyncTime] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Video Recording state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recordingStartRef = useRef<number>(0);
  const [isVideoRecording, setIsVideoRecording] = useState(false);
  const [recordingDurationSec, setRecordingDurationSec] = useState(0);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('prismqa_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMsg(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const syncOfflineMirror = useCallback((ws: WorkspaceSnapshot) => {
    void saveOfflineWorkspace(ws)
      .then(() => setOfflineSyncTime(new Date().toISOString()))
      .catch(() => {});
  }, []);

  const applyWorkspaceSnapshot = useCallback(
    (raw: WorkspaceSnapshot) => {
      const norm = normalizeWorkspaceSnapshot(raw);
      setWorkspace(norm);
      syncOfflineMirror(norm);
      return norm;
    },
    [syncOfflineMirror],
  );

  const refreshCookies = useCallback(async () => {
    try {
      const res = await apiJson<{ cookies: CookieItem[] }>('/api/cookies');
      setCookies(res.cookies);
    } catch {
      // Ignore if Chromium is still booting
    }
  }, []);

  const { sendMouse, sendKey } = useWorkbenchSocket({
    onInit: (data) => {
      setVault(data.vault);
      setProxyPort(data.proxyPort);
      setBrowserStatus(data.browser);
      if (data.workspace) {
        applyWorkspaceSnapshot(data.workspace);
      }
      setNetworkLogs(data.networkLogs || []);
      setConsoleLogs(data.consoleLogs || []);
      if (data.scrapedNetwork) setScrapedNetwork(data.scrapedNetwork);
      if (data.storageChanges) setStorageChanges(data.storageChanges);
      if (data.messagingRecords) setMessagingRecords(data.messagingRecords);
      if (data.scrapedAssets) setScrapedAssets(data.scrapedAssets);
      if (data.scriptEvents) setScriptEvents(data.scriptEvents);
      if (data.wsFrames) setWsFrames(data.wsFrames);
      if (data.wsConnections) setWsConnections(data.wsConnections);
      if (data.activeLoadTest !== undefined) setActiveLoadTest(data.activeLoadTest);
      if (data.activeFuzzRun !== undefined) setActiveFuzzRun(data.activeFuzzRun);
      if (data.pendingIntercepts) setPendingIntercepts(data.pendingIntercepts);
      void refreshCookies();
    },
    onStateSync: (data) => {
      setVault(data.vault);
      setProxyPort(data.proxyPort);
      setBrowserStatus(data.browser);
      if (data.workspace) {
        applyWorkspaceSnapshot(data.workspace);
      }
      if (data.pendingIntercepts) setPendingIntercepts(data.pendingIntercepts);
    },
    onFrame: (frame) => {
      setLatestFrame(frame);
    },
    onNavigated: (url) => {
      setBrowserStatus((prev) => ({ ...prev, currentUrl: url }));
      void refreshCookies();
    },
    onTabs: (tabInfo) => {
      setBrowserStatus((prev) => ({ ...prev, activeTabId: tabInfo.activeTabId, tabs: tabInfo.tabs }));
    },
    onNetwork: (entry) => {
      setNetworkLogs((prev) => [entry, ...prev].slice(0, 200));
    },
    onConsole: (entry) => {
      setConsoleLogs((prev) => [entry, ...prev].slice(0, 200));
    },
    onScrapeNetwork: (entry) => {
      setScrapedNetwork((prev) => [entry, ...prev].slice(0, 200));
    },
    onScrapeStorage: (entry) => {
      setStorageChanges((prev) => [entry, ...prev].slice(0, 200));
    },
    onScrapeMessaging: (entry) => {
      setMessagingRecords((prev) => [entry, ...prev].slice(0, 200));
    },
    onScrapeAsset: (entry) => {
      setScrapedAssets((prev) => [entry, ...prev.filter((a) => a.id !== entry.id)].slice(0, 200));
    },
    onScriptEvent: (entry) => {
      setScriptEvents((prev) => [entry, ...prev].slice(0, 250));
    },
    onWsFrame: (frame) => {
      setWsFrames((prev) => [frame, ...prev].slice(0, 300));
    },
    onWsConnection: (conn) => {
      setWsConnections((prev) => {
        const rest = prev.filter((c) => c.id !== conn.id);
        return [conn, ...rest].slice(0, 60);
      });
    },
    onLoadTestProgress: (summary) => {
      setActiveLoadTest(summary);
    },
    onFuzzProgress: (summary) => {
      setActiveFuzzRun(summary);
    },
    onInterceptsChanged: (items) => {
      setPendingIntercepts(items);
    },
    onMacroRecorded: (step) => {
      setRecordedSteps((prev) => [...prev, step]);
    },
    onAutomationStep: (status) => {
      setLastStepStatus(status);
    },
    onChallengePaused: (info) => {
      setChallengePaused(info);
    },
    onChallengeResumed: () => {
      setChallengePaused(null);
    },
  });

  // Fallback load from encrypted IndexedDB if server is unreachable
  useEffect(() => {
    apiJson<{
      vault: VaultStateSummary;
      proxyPort: number;
      browser: BrowserRuntimeStatus;
      workspace: WorkspaceSnapshot | null;
      networkLogs: NetworkLogEntry[];
      consoleLogs: ConsoleLogEntry[];
      scrapedNetwork?: ScrapedNetworkRecord[];
      storageChanges?: StorageChangeRecord[];
      messagingRecords?: MessagingRecord[];
      scrapedAssets?: ScrapedAssetRecord[];
      scriptEvents?: ScriptCompilationEvent[];
      wsFrames?: WebSocketFrameEntry[];
      wsConnections?: WebSocketConnectionInfo[];
      activeLoadTest?: LoadTestRunSummary | null;
      activeFuzzRun?: FuzzRunSummary | null;
      pendingIntercepts?: InterceptedRequest[];
    }>('/api/state')
      .then((data) => {
        setVault(data.vault);
        setProxyPort(data.proxyPort);
        setBrowserStatus(data.browser);
        if (data.workspace) {
          applyWorkspaceSnapshot(data.workspace);
        }
        if (data.networkLogs) setNetworkLogs(data.networkLogs);
        if (data.consoleLogs) setConsoleLogs(data.consoleLogs);
        if (data.scrapedNetwork) setScrapedNetwork(data.scrapedNetwork);
        if (data.storageChanges) setStorageChanges(data.storageChanges);
        if (data.messagingRecords) setMessagingRecords(data.messagingRecords);
        if (data.scrapedAssets) setScrapedAssets(data.scrapedAssets);
        if (data.scriptEvents) setScriptEvents(data.scriptEvents);
        if (data.wsFrames) setWsFrames(data.wsFrames);
        if (data.wsConnections) setWsConnections(data.wsConnections);
        if (data.activeLoadTest !== undefined) setActiveLoadTest(data.activeLoadTest);
        if (data.activeFuzzRun !== undefined) setActiveFuzzRun(data.activeFuzzRun);
        if (data.pendingIntercepts) setPendingIntercepts(data.pendingIntercepts);
      })
      .catch(async () => {
        const cached = await loadOfflineWorkspace();
        if (cached) {
          setWorkspace(normalizeWorkspaceSnapshot(cached.snapshot));
          setOfflineSyncTime(cached.savedAt);
          showToast('Loaded workspace from encrypted offline IndexedDB cache.');
        }
      });
  }, [applyWorkspaceSnapshot, showToast]);

  useEffect(() => {
    if (!isVideoRecording) {
      setRecordingDurationSec(0);
      return;
    }
    const timerId = window.setInterval(() => {
      setRecordingDurationSec(Math.floor((Date.now() - recordingStartRef.current) / 1000));
    }, 500);

    return () => {
      window.clearInterval(timerId);
    };
  }, [isVideoRecording]);

  const activeProfile = useMemo(() => {
    return workspace.profiles.find((p) => p.id === workspace.activeProfileId) || workspace.profiles[0];
  }, [workspace]);

  const scrapeConfig = workspace.scrapeConfig || createDefaultScrapeConfig();
  const scriptMonitorConfig = workspace.scriptMonitorConfig || createDefaultScriptMonitorConfig();
  const extensions = workspace.extensions || createDefaultExtensions();
  const loadTestSuites = workspace.loadTestSuites || createDefaultLoadTestSuites();
  const loadTestHistory = workspace.loadTestHistory || [];
  const interceptorConfig = workspace.interceptorConfig || createDefaultInterceptorConfig();
  const oauthTokens = workspace.oauthTokens || createDefaultOAuthTokens();
  const mockRules = workspace.mockRules || createDefaultMockRules();
  const proxyHeaderRules = workspace.proxyHeaderRules || createDefaultProxyHeaderRules();
  const graphqlOperations = useMemo(() => extractGraphQLTraffic(networkLogs), [networkLogs]);
  const securityFindingsCount = useMemo(
    () => runSecurityVulnerabilityScan({ networkLogs, cookies, oauthTokens }).summary.totalFindings,
    [networkLogs, cookies, oauthTokens],
  );

  const handleDownloadHar = useCallback(
    (includeSavedSessions = true) => {
      const archive = buildHarArchive({
        networkLogs,
        activeProfile,
        profiles: workspace.profiles,
        liveCookies: cookies,
        currentUrl: browserStatus.currentUrl,
        includeSavedSessions,
      });
      triggerClientDownload(
        JSON.stringify(archive, null, 2),
        `prismqa-session-${new Date().toISOString().replace(/[:.]/g, '-')}.har`,
        'application/har+json',
      );
      showToast(`Exported HAR 1.2 archive (${archive.log.entries.length} HTTP entries).`);
    },
    [networkLogs, activeProfile, workspace.profiles, cookies, browserStatus.currentUrl, showToast],
  );

  const handleDownloadPostman = useCallback(
    (entries: NetworkLogEntry[]) => {
      const collection = buildPostmanCollection(entries, `PrismQA · ${activeProfile.name}`);
      triggerClientDownload(
        JSON.stringify(collection, null, 2),
        `prismqa-postman-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
        'application/json',
      );
      showToast(`Exported Postman v2.1 collection (${collection.item.length} requests).`);
    },
    [activeProfile.name, showToast],
  );

  const handleDownloadShellScript = useCallback(
    (entries: NetworkLogEntry[]) => {
      const script = buildMultiRequestShellScript(entries, {
        title: `PrismQA Replay · ${activeProfile.name}`,
      });
      triggerClientDownload(
        script,
        `prismqa-replay-${new Date().toISOString().replace(/[:.]/g, '-')}.sh`,
        'text/x-shellscript',
      );
      showToast(`Exported multi-request bash script (${entries.length} cURL calls).`);
    },
    [activeProfile.name, showToast],
  );

  const handleChangeThrottling = useCallback(
    async (throttling: ThrottlingConfig) => {
      setWorkspace((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === prev.activeProfileId
            ? { ...p, throttling, offlineMode: throttling.networkPreset === 'offline' }
            : p,
        ),
      }));
      try {
        const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/browser/throttling', {
          method: 'POST',
          body: JSON.stringify(throttling),
        });
        applyWorkspaceSnapshot(res.workspace);
        showToast(
          `Throttling updated: Net ${throttling.networkPreset.toUpperCase()} · CPU ${throttling.cpuRate}x`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to apply throttling');
      }
    },
    [applyWorkspaceSnapshot, showToast],
  );

  const handleClearWsFrames = useCallback(async () => {
    try {
      await apiJson('/api/ws-frames/clear', { method: 'POST' });
      setWsFrames([]);
      setWsConnections([]);
      showToast('Cleared WebSocket frames.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear WebSocket frames');
    }
  }, [showToast]);

  const handleToggleVideoRecording = async () => {
    if (isVideoRecording) {
      setIsVideoRecording(false);
      try {
        const res = await apiJson<{ workspace: WorkspaceSnapshot; recording: SessionRecordingMeta }>(
          '/api/recordings/stop',
          { method: 'POST' },
        );
        applyWorkspaceSnapshot(res.workspace);
        showToast(`Saved session video (${Math.max(1, Math.round(res.recording.sizeBytes / 1024))} KB).`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to stop recording');
      }
      return;
    }

    recordingStartRef.current = Date.now();
    try {
      await apiJson<{ recordingId: string }>('/api/recordings/start', { method: 'POST' });
      setIsVideoRecording(true);
      showToast('Session video recording started.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to start recording');
    }
  };

  const handleNavigate = async (url: string) => {
    try {
      const res = await apiJson<{ url: string; browser: BrowserRuntimeStatus }>('/api/browser/navigate', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      setBrowserStatus(res.browser);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Navigation error');
    }
  };

  const handleBrowserAction = async (
    action: 'back' | 'forward' | 'reload' | 'restart' | 'resume-challenge' | 'stop-automation',
  ) => {
    try {
      const res = await apiJson<{ browser: BrowserRuntimeStatus }>('/api/browser/action', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setBrowserStatus(res.browser);
      if (action === 'resume-challenge' || action === 'stop-automation') {
        setChallengePaused(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Browser action error');
    }
  };

  const handleCreateTab = async (url = '/sandbox/shop') => {
    try {
      const res = await apiJson<{ browser: BrowserRuntimeStatus }>('/api/tabs', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      setBrowserStatus(res.browser);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to open new tab');
    }
  };

  const handleActivateTab = async (tabId: string) => {
    try {
      const res = await apiJson<{ browser: BrowserRuntimeStatus }>(`/api/tabs/${encodeURIComponent(tabId)}/activate`, {
        method: 'POST',
      });
      setBrowserStatus(res.browser);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to switch tab');
    }
  };

  const handleCloseTab = async (tabId: string) => {
    try {
      const res = await apiJson<{ browser: BrowserRuntimeStatus }>(`/api/tabs/${encodeURIComponent(tabId)}`, {
        method: 'DELETE',
      });
      setBrowserStatus(res.browser);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot close tab');
    }
  };

  const handleToggleMacroRecord = async () => {
    try {
      const next = !browserStatus.isMacroRecording;
      const res = await apiJson<{ browser: BrowserRuntimeStatus }>('/api/browser/macro-recording', {
        method: 'POST',
        body: JSON.stringify({ enabled: next }),
      });
      setBrowserStatus(res.browser);
      showToast(next ? 'Macro recording active — interact with the browser viewport.' : 'Macro recording stopped.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to toggle macro recording');
    }
  };

  const handleSaveProfile = async (updated: BrowserProfile) => {
    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify(updated),
    });
    applyWorkspaceSnapshot(res.workspace);
  };

  const handleSaveCurrentSession = async () => {
    try {
      const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
        `/api/profiles/${encodeURIComponent(activeProfile.id)}/save-session`,
        { method: 'POST' },
      );
      applyWorkspaceSnapshot(res.workspace);
      showToast('Captured live cookies & storage snapshot into profile.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save session snapshot');
    }
  };

  const handleActivateProfile = async (profileId: string) => {
    try {
      const res = await apiJson<{ workspace: WorkspaceSnapshot; browser: BrowserRuntimeStatus }>(
        '/api/profiles/activate',
        {
          method: 'POST',
          body: JSON.stringify({ profileId }),
        },
      );
      applyWorkspaceSnapshot(res.workspace);
      setBrowserStatus(res.browser);
      void refreshCookies();
      showToast('Switched active Chromium profile.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to switch profile');
    }
  };

  if (!vault.unlocked) {
    return (
      <VaultLockScreen
        vault={vault}
        onUnlock={async (passphrase) => {
          const res = await apiJson<{ vault: VaultStateSummary; workspace: WorkspaceSnapshot }>('/api/vault/unlock', {
            method: 'POST',
            body: JSON.stringify({ passphrase }),
          });
          setVault(res.vault);
          if (res.workspace) {
            applyWorkspaceSnapshot(res.workspace);
          }
        }}
        onReset={async () => {
          const res = await apiJson<{ vault: VaultStateSummary; workspace: WorkspaceSnapshot }>('/api/vault/reset', {
            method: 'POST',
          });
          setVault(res.vault);
          applyWorkspaceSnapshot(res.workspace);
        }}
      />
    );
  }

  if (isPopout) {
    return (
      <PopoutViewportShell
        activeProfile={activeProfile}
        proxyPort={proxyPort}
        browserStatus={browserStatus}
        latestFrame={latestFrame}
        challengePaused={challengePaused}
        canvasRef={canvasRef}
        isVideoRecording={isVideoRecording}
        recordingDurationSec={recordingDurationSec}
        onToggleVideoRecording={() => void handleToggleVideoRecording()}
        onNavigate={(url) => void handleNavigate(url)}
        onBrowserAction={(act) => void handleBrowserAction(act)}
        onCreateTab={(url) => void handleCreateTab(url)}
        onActivateTab={(id) => void handleActivateTab(id)}
        onCloseTab={(id) => void handleCloseTab(id)}
        onToggleMacroRecord={() => void handleToggleMacroRecord()}
        onSaveSession={() => void handleSaveCurrentSession()}
        onChangeViewport={(width, height) =>
          void handleSaveProfile({ ...activeProfile, viewportWidth: width, viewportHeight: height }).catch((err) =>
            showToast(err instanceof Error ? err.message : 'Failed to update viewport'),
          )
        }
        onChangeThrottling={(t) => void handleChangeThrottling(t)}
        sendMouse={sendMouse}
        sendKey={sendKey}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isVideoRecording={isVideoRecording}
        recordingDurationSec={recordingDurationSec}
        onToggleVideoRecording={() => void handleToggleVideoRecording()}
      />

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <SidebarNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          profiles={workspace.profiles}
          activeProfile={activeProfile}
          onActivateProfile={(id) => void handleActivateProfile(id)}
          proxyPort={proxyPort}
          vault={vault}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onToggleOfflineMode={() =>
            void handleSaveProfile({ ...activeProfile, offlineMode: !activeProfile.offlineMode })
              .then(() =>
                showToast(
                  !activeProfile.offlineMode
                    ? 'Offline Mode enabled in Chromium & IndexedDB cache.'
                    : 'Online Mode restored.',
                ),
              )
              .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to toggle offline mode'))
          }
          networkCount={networkLogs.length}
          mockRulesCount={mockRules.filter((r) => r.enabled).length}
          graphqlCount={graphqlOperations.length}
          wsFramesCount={wsFrames.length}
          oauthTokensCount={oauthTokens.length}
          securityFindingsCount={securityFindingsCount}
          fuzzAnomaliesCount={activeFuzzRun?.anomalies || 0}
          scrapeCount={scrapedNetwork.length + storageChanges.length + messagingRecords.length + scrapedAssets.length}
          scriptEventsCount={scriptEvents.length}
          extensionsCount={extensions.filter((e) => e.enabled).length}
          loadTestCount={loadTestHistory.length}
          recordingsCount={workspace.recordings.length}
        />

        <main className="flex-1 p-4 overflow-auto space-y-4 bg-[var(--bg-canvas)]">
          {toastMsg && (
            <div
              role="status"
              className="px-4 py-2.5 border-2 border-[var(--accent)] bg-[var(--surface)] font-mono text-xs font-medium text-[var(--ink)]"
            >
              {toastMsg}
            </div>
          )}

          {activeTab === 'browser' && (
            <div className="space-y-4">
              <BrowserViewport
                profile={activeProfile}
                browserStatus={browserStatus}
                latestFrame={latestFrame}
                challengePaused={challengePaused}
                canvasRef={canvasRef}
                onNavigate={(url) => void handleNavigate(url)}
                onBrowserAction={(act) => void handleBrowserAction(act)}
                onCreateTab={(url) => void handleCreateTab(url)}
                onActivateTab={(id) => void handleActivateTab(id)}
                onCloseTab={(id) => void handleCloseTab(id)}
                onToggleMacroRecord={() => void handleToggleMacroRecord()}
                onSaveSession={() => void handleSaveCurrentSession()}
                onChangeViewport={(width, height) =>
                  void handleSaveProfile({ ...activeProfile, viewportWidth: width, viewportHeight: height }).catch(
                    (err) => showToast(err instanceof Error ? err.message : 'Failed to update viewport'),
                  )
                }
                onChangeThrottling={(t) => void handleChangeThrottling(t)}
                sendMouse={sendMouse}
                sendKey={sendKey}
              />

              <InspectorPanel
                networkLogs={networkLogs}
                graphqlOperations={graphqlOperations}
                wsFrames={wsFrames}
                wsConnections={wsConnections}
                consoleLogs={consoleLogs}
                cookies={cookies}
                proxyPort={proxyPort}
                upstreamLabel={
                  activeProfile.upstreamProxy.enabled
                    ? `Upstream ${activeProfile.upstreamProxy.protocol || 'http'}://${activeProfile.upstreamProxy.host}:${activeProfile.upstreamProxy.port}`
                    : 'Direct Route'
                }
                interceptorConfig={interceptorConfig}
                pendingIntercepts={pendingIntercepts}
                proxyHeaderRules={proxyHeaderRules}
                onSaveProxyHeader={async (rule: Partial<ProxyHeaderRule>) => {
                  const res = await apiJson<{ workspace: WorkspaceSnapshot; rule: ProxyHeaderRule }>(
                    '/api/proxy-headers',
                    {
                      method: 'POST',
                      body: JSON.stringify(rule),
                    },
                  );
                  applyWorkspaceSnapshot(res.workspace);
                  showToast(
                    res.rule.enabled
                      ? `Persistent header "${res.rule.name}" active for ${res.rule.scope === 'all' ? 'all proxy requests' : res.rule.domainPattern}.`
                      : `Paused persistent header "${res.rule.name}".`,
                  );
                }}
                onDeleteProxyHeader={async (id: string) => {
                  const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                    `/api/proxy-headers/${encodeURIComponent(id)}`,
                    { method: 'DELETE' },
                  );
                  applyWorkspaceSnapshot(res.workspace);
                  showToast('Deleted persistent proxy header rule.');
                }}
                onBulkProxyHeaders={async (action: 'enable-all' | 'disable-all' | 'clear') => {
                  const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/proxy-headers/bulk', {
                    method: 'POST',
                    body: JSON.stringify({ action }),
                  });
                  applyWorkspaceSnapshot(res.workspace);
                  showToast(
                    action === 'clear'
                      ? 'Cleared all persistent proxy header rules.'
                      : action === 'enable-all'
                        ? 'Enabled all persistent proxy header rules.'
                        : 'Paused all persistent proxy header rules.',
                  );
                }}
                onVerifyProxyHeaders={() => {
                  void handleNavigate('/sandbox/privacy-probe');
                  showToast('Navigated to Privacy & Header Echo Probe — inspect Network tab to verify injected headers.');
                }}
                onUpdateInterceptorConfig={async (cfg: RequestInterceptorConfig) => {
                  const prevEnabled = interceptorConfig.enabled;
                  const res = await apiJson<{ workspace: WorkspaceSnapshot; pendingIntercepts: InterceptedRequest[] }>(
                    '/api/interceptor/config',
                    {
                      method: 'POST',
                      body: JSON.stringify(cfg),
                    },
                  );
                  applyWorkspaceSnapshot(res.workspace);
                  setPendingIntercepts(res.pendingIntercepts || []);
                  if (cfg.enabled !== prevEnabled) {
                    showToast(
                      cfg.enabled
                        ? 'Request Interceptor enabled — matching requests will pause for inspection.'
                        : 'Request Interceptor disabled — queued requests forwarded.',
                    );
                  }
                }}
                onResolveIntercept={async (requestId: string, resolution: InterceptorResolution) => {
                  const res = await apiJson<{ pendingIntercepts: InterceptedRequest[] }>(
                    `/api/interceptor/resolve/${encodeURIComponent(requestId)}`,
                    {
                      method: 'POST',
                      body: JSON.stringify(resolution),
                    },
                  );
                  setPendingIntercepts(res.pendingIntercepts || []);
                }}
                onForwardAllIntercepts={async () => {
                  const res = await apiJson<{ forwarded: number; pendingIntercepts: InterceptedRequest[] }>(
                    '/api/interceptor/forward-all',
                    { method: 'POST' },
                  );
                  setPendingIntercepts(res.pendingIntercepts || []);
                  showToast(`Forwarded ${res.forwarded} paused request(s).`);
                }}
                onDropAllIntercepts={async () => {
                  const res = await apiJson<{ dropped: number; pendingIntercepts: InterceptedRequest[] }>(
                    '/api/interceptor/drop-all',
                    { method: 'POST' },
                  );
                  setPendingIntercepts(res.pendingIntercepts || []);
                  showToast(`Dropped ${res.dropped} paused request(s).`);
                }}
                onExportHar={() => handleDownloadHar(true)}
                onExportPostman={handleDownloadPostman}
                onExportShellScript={handleDownloadShellScript}
                onClearWsFrames={() => void handleClearWsFrames()}
                onOpenSandboxLab={() => {
                  setActiveTab('browser');
                  void handleNavigate('/sandbox/lab');
                }}
                onNotify={showToast}
                onRefreshCookies={() => void refreshCookies()}
                onAddCookie={async (cookie) => {
                  const res = await apiJson<{ cookies: CookieItem[] }>('/api/cookies', {
                    method: 'POST',
                    body: JSON.stringify(cookie),
                  });
                  setCookies(res.cookies);
                  showToast(`Set cookie ${cookie.name}.`);
                }}
                onDeleteCookie={async (name, domain, path) => {
                  const params = new URLSearchParams({ name, domain, path });
                  const res = await apiJson<{ cookies: CookieItem[] }>(`/api/cookies?${params.toString()}`, {
                    method: 'DELETE',
                  });
                  setCookies(res.cookies);
                }}
                onClearCookies={async () => {
                  const res = await apiJson<{ cookies: CookieItem[] }>('/api/cookies?all=true', {
                    method: 'DELETE',
                  });
                  setCookies(res.cookies);
                  showToast('Cleared all Chromium cookies.');
                }}
                onClearLogs={async (target) => {
                  await apiJson('/api/logs/clear', {
                    method: 'POST',
                    body: JSON.stringify({ target }),
                  });
                  if (target === 'network') setNetworkLogs([]);
                  if (target === 'console') setConsoleLogs([]);
                }}
              />
            </div>
          )}

          {activeTab !== 'browser' && (
            <PanelErrorBoundary resetKey={activeTab}>
              <Suspense fallback={<PanelLoadingFallback />}>
              {activeTab === 'security' && (
                <SecurityScanPanel
                  networkLogs={networkLogs}
                  cookies={cookies}
                  oauthTokens={oauthTokens}
                  onProbeSandbox={async () => {
                    await handleNavigate('/sandbox/privacy-probe');
                    await new Promise((r) => setTimeout(r, 350));
                    await handleNavigate('/sandbox/shop');
                    await new Promise((r) => setTimeout(r, 350));
                    await refreshCookies();
                  }}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'fuzzer' && (
                <ApiFuzzerPanel
                  activeRun={activeFuzzRun}
                  networkLogs={networkLogs}
                  onStartRun={async (cfg: FuzzRunConfig) => {
                    const res = await apiJson<{ run: FuzzRunSummary }>('/api/fuzz/start', {
                      method: 'POST',
                      body: JSON.stringify(cfg),
                    });
                    setActiveFuzzRun(res.run);
                  }}
                  onStopRun={async () => {
                    const res = await apiJson<{ run: FuzzRunSummary | null }>('/api/fuzz/stop', {
                      method: 'POST',
                    });
                    if (res.run) setActiveFuzzRun(res.run);
                  }}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'mockrules' && (
                <MockRulesPanel
                  rules={mockRules}
                  onSaveRule={async (rule: Partial<MockRule>) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/mock-rules', {
                      method: 'POST',
                      body: JSON.stringify(rule),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                  onDeleteRule={async (id: string) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                      `/api/mock-rules/${encodeURIComponent(id)}`,
                      { method: 'DELETE' },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                  onTestInBrowser={(url: string) => {
                    setActiveTab('browser');
                    void handleNavigate(url);
                  }}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'hardiff' && (
                <HarDiffPanel
                  networkLogs={networkLogs}
                  activeProfile={activeProfile}
                  profiles={workspace.profiles}
                  cookies={cookies}
                  currentUrl={browserStatus.currentUrl}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'graphql' && (
                <GraphQLInspectorPanel
                  operations={graphqlOperations}
                  onNotify={showToast}
                  onOpenSandboxLab={() => {
                    setActiveTab('browser');
                    void handleNavigate('/sandbox/lab');
                  }}
                  onClearNetwork={() => {
                    void apiJson('/api/logs/clear', {
                      method: 'POST',
                      body: JSON.stringify({ target: 'network' }),
                    })
                      .then(() => setNetworkLogs([]))
                      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to clear logs'));
                  }}
                />
              )}

              {activeTab === 'websocket' && (
                <WebSocketInspectorPanel
                  frames={wsFrames}
                  connections={wsConnections}
                  onClearFrames={() => void handleClearWsFrames()}
                  onOpenSandboxLab={() => {
                    setActiveTab('browser');
                    void handleNavigate('/sandbox/lab');
                  }}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'oauth' && (
                <OAuthVaultPanel
                  tokens={oauthTokens}
                  onSaveToken={async (token: Partial<OAuthTokenEntry>) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/oauth-tokens', {
                      method: 'POST',
                      body: JSON.stringify(token),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                  onDeleteToken={async (id: string) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                      `/api/oauth-tokens/${encodeURIComponent(id)}`,
                      {
                        method: 'DELETE',
                      },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                    showToast('Deleted OAuth token from encrypted vault.');
                  }}
                  onOpenSandboxLab={() => {
                    setActiveTab('browser');
                    void handleNavigate('/sandbox/lab');
                  }}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'scraper' && (
                <ScraperPanel
                  scrapeConfig={scrapeConfig}
                  scrapedNetwork={scrapedNetwork}
                  storageChanges={storageChanges}
                  messagingRecords={messagingRecords}
                  scrapedAssets={scrapedAssets}
                  scriptEventsCount={scriptEvents.length}
                  onSaveConfig={async (cfg: ScrapeConfig) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/scrape/config', {
                      method: 'POST',
                      body: JSON.stringify(cfg),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                    showToast('Updated scraping, asset filters, and URL exclusions.');
                  }}
                  onCollectSnapshot={async () => {
                    const res = await apiJson<{
                      snapshot: {
                        url: string;
                        localStorage: Record<string, string>;
                        sessionStorage: Record<string, string>;
                        indexedDB: string[];
                        cacheStorage: string[];
                        serviceWorkers: string[];
                        cookies: Array<{ name: string; value: string }>;
                      };
                      logFile: { fileName: string; filePath: string; content: string; sizeBytes: number };
                    }>('/api/scrape/snapshot', { method: 'POST' });
                    showToast(`Scraped live storage & worker state for ${res.snapshot.url}.`);
                    return res;
                  }}
                  onScrapeAssets={async () => {
                    const res = await apiJson<{
                      pageUrl: string;
                      capturedCount: number;
                      skippedCount: number;
                      scrapedAssets: ScrapedAssetRecord[];
                      logFile: { fileName: string; filePath: string; content: string; sizeBytes: number };
                    }>('/api/scrape/assets', { method: 'POST' });
                    setScrapedAssets(res.scrapedAssets || []);
                    showToast(`Scraped ${res.capturedCount} page asset(s) & resource(s) from ${res.pageUrl}.`);
                    return res;
                  }}
                  onDeleteAsset={async (id: string) => {
                    const res = await apiJson<{ scrapedAssets: ScrapedAssetRecord[] }>(
                      `/api/scrape/assets/${encodeURIComponent(id)}`,
                      { method: 'DELETE' },
                    );
                    setScrapedAssets(res.scrapedAssets || []);
                    showToast('Removed asset from scrape buffer.');
                  }}
                  onExportZip={async (options: ScrapeZipExportOptions) => {
                    const resp = await fetch('/api/scrape/export-zip', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(options),
                    });
                    if (!resp.ok) {
                      const errText = await resp.text().catch(() => '');
                      throw new Error(errText || `ZIP export failed (HTTP ${resp.status})`);
                    }
                    const blob = await resp.blob();
                    const disposition = resp.headers.get('Content-Disposition') || '';
                    const nameMatch = disposition.match(/filename="([^"]+)"/);
                    const fileName = nameMatch?.[1] || `prismqa-scrape-bundle-${Date.now()}.zip`;
                    const entryCount = resp.headers.get('X-Prism-Zip-Entries') || '';
                    const blobUrl = URL.createObjectURL(blob);
                    const anchor = document.createElement('a');
                    anchor.href = blobUrl;
                    anchor.download = fileName;
                    document.body.appendChild(anchor);
                    anchor.click();
                    anchor.remove();
                    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
                    showToast(
                      `Saved ZIP archive ${fileName}${entryCount ? ` (${entryCount} files)` : ''} (${Math.max(1, Math.round(blob.size / 1024))} KB).`,
                    );
                  }}
                  onFetchLogFile={() =>
                    apiJson<{ fileName: string; filePath: string; content: string; sizeBytes: number }>(
                      '/api/scrape/log-file',
                    )
                  }
                  onClearScrapes={async (clearFile, target = 'all') => {
                    await apiJson('/api/scrape/clear', {
                      method: 'POST',
                      body: JSON.stringify({ target, clearFile }),
                    });
                    if (target === 'all' || target === 'network') setScrapedNetwork([]);
                    if (target === 'all' || target === 'storage') setStorageChanges([]);
                    if (target === 'all' || target === 'messaging') setMessagingRecords([]);
                    if (target === 'all' || target === 'assets') setScrapedAssets([]);
                    showToast(
                      clearFile ? 'Cleared buffers and external text log file.' : 'Cleared in-memory scrape buffers.',
                    );
                  }}
                />
              )}

              {activeTab === 'scripts' && (
                <ScriptGuardPanel
                  config={scriptMonitorConfig}
                  events={scriptEvents}
                  onSaveConfig={async (cfg: ScriptMonitorConfig) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/scripts/config', {
                      method: 'POST',
                      body: JSON.stringify(cfg),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                    showToast('Applied Script Guard detection & blocking rules.');
                  }}
                  onClearEvents={async () => {
                    await apiJson('/api/scrape/clear', {
                      method: 'POST',
                      body: JSON.stringify({ target: 'scripts', clearFile: false }),
                    });
                    setScriptEvents([]);
                  }}
                />
              )}

              {activeTab === 'extensions' && (
                <ExtensionsPanel
                  extensions={extensions}
                  onSaveExtension={async (ext: ChromiumExtension) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/extensions', {
                      method: 'POST',
                      body: JSON.stringify(ext),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                    showToast(`Saved unpacked extension "${ext.name}".`);
                  }}
                  onDeleteExtension={async (id: string) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                      `/api/extensions/${encodeURIComponent(id)}`,
                      {
                        method: 'DELETE',
                      },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                />
              )}

              {activeTab === 'automation' && (
                <AutomationPanel
                  suites={workspace.suites}
                  activeProfile={activeProfile}
                  recordedSteps={recordedSteps}
                  isAutomationRunning={browserStatus.isAutomationRunning}
                  lastStepStatus={lastStepStatus}
                  onClearRecordedSteps={() => setRecordedSteps([])}
                  onSaveSuite={async (suite: AutomationSuite) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/suites', {
                      method: 'POST',
                      body: JSON.stringify(suite),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                  onRunSuite={async (steps, scriptCode) => {
                    setActiveTab('browser');
                    return apiJson<{ ok: boolean; message: string }>('/api/suites/run', {
                      method: 'POST',
                      body: JSON.stringify({ steps, scriptCode }),
                    });
                  }}
                  onGenerateAiTest={async (goal, steps) => {
                    return apiJson<{ suiteName: string; playwrightCode: string; steps: MacroStep[] }>(
                      '/api/tests/generate',
                      {
                        method: 'POST',
                        body: JSON.stringify({ goal, targetUrl: browserStatus.currentUrl, recordedSteps: steps }),
                      },
                    );
                  }}
                />
              )}

              {activeTab === 'loadtest' && (
                <LoadTestPanel
                  suites={loadTestSuites}
                  history={loadTestHistory}
                  activeRun={activeLoadTest}
                  networkLogs={networkLogs}
                  activeProfile={activeProfile}
                  onStartRun={async (cfg: LoadTestConfig) => {
                    const res = await apiJson<{ run: LoadTestRunSummary }>('/api/load-test/start', {
                      method: 'POST',
                      body: JSON.stringify(cfg),
                    });
                    setActiveLoadTest(res.run);
                  }}
                  onStopRun={async () => {
                    const res = await apiJson<{ run: LoadTestRunSummary | null }>('/api/load-test/stop', {
                      method: 'POST',
                    });
                    if (res.run) setActiveLoadTest(res.run);
                    showToast('Stopped active load test run.');
                  }}
                  onSaveSuite={async (suite: LoadTestSuite) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/load-test/suites', {
                      method: 'POST',
                      body: JSON.stringify(suite),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                  onDeleteSuite={async (id: string) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                      `/api/load-test/suites/${encodeURIComponent(id)}`,
                      {
                        method: 'DELETE',
                      },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                    showToast('Deleted load test suite.');
                  }}
                  onClearHistory={async () => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/load-test/history/clear', {
                      method: 'POST',
                    });
                    applyWorkspaceSnapshot(res.workspace);
                    setActiveLoadTest(null);
                    showToast('Cleared load test run history.');
                  }}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'privacy' && (
                <PrivacyPanel
                  profile={activeProfile}
                  proxyPort={proxyPort}
                  onSaveProfile={handleSaveProfile}
                  onTestUpstreamProxy={(config) =>
                    apiJson<{ ok: boolean; latencyMs: number; message: string }>('/api/proxy/test', {
                      method: 'POST',
                      body: JSON.stringify(config),
                    })
                  }
                  onProbeTls={(config: TlsFingerprintConfig) =>
                    apiJson<TlsProbeResult>('/api/privacy/tls-probe', {
                      method: 'POST',
                      body: JSON.stringify(config),
                    })
                  }
                />
              )}

              {activeTab === 'profiles' && (
                <ProfilesVaultPanel
                  profiles={workspace.profiles}
                  activeProfileId={workspace.activeProfileId}
                  vault={vault}
                  offlineSyncTime={offlineSyncTime}
                  onActivateProfile={handleActivateProfile}
                  onCreateOrUpdateProfile={handleSaveProfile}
                  onDeleteProfile={async (id) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot; browser?: BrowserRuntimeStatus }>(
                      `/api/profiles/${encodeURIComponent(id)}`,
                      {
                        method: 'DELETE',
                      },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                    if (res.browser) setBrowserStatus(res.browser);
                  }}
                  onSaveSession={async (id) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                      `/api/profiles/${encodeURIComponent(id)}/save-session`,
                      {
                        method: 'POST',
                      },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                    showToast('Session snapshot saved.');
                  }}
                  onRestoreSession={async (id) => {
                    await apiJson(`/api/profiles/${encodeURIComponent(id)}/restore-session`, { method: 'POST' });
                    void refreshCookies();
                    showToast('Restored saved session state into Chromium.');
                  }}
                  onSetVaultPassphrase={async (passphrase) => {
                    const res = await apiJson<{ vault: VaultStateSummary }>('/api/vault/set-passphrase', {
                      method: 'POST',
                      body: JSON.stringify({ passphrase }),
                    });
                    setVault(res.vault);
                  }}
                  onLockVault={async () => {
                    const res = await apiJson<{ vault: VaultStateSummary }>('/api/vault/lock', { method: 'POST' });
                    setVault(res.vault);
                  }}
                />
              )}

              {activeTab === 'plugins' && (
                <PluginsPanel
                  plugins={workspace.plugins}
                  onSavePlugin={async (plugin: PluginDefinition) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/plugins', {
                      method: 'POST',
                      body: JSON.stringify(plugin),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                  onDeletePlugin={async (id) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                      `/api/plugins/${encodeURIComponent(id)}`,
                      {
                        method: 'DELETE',
                      },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                />
              )}

              {activeTab === 'recordings' && (
                <RecordingsPanel
                  recordings={workspace.recordings}
                  onDeleteRecording={async (id) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>(
                      `/api/recordings/${encodeURIComponent(id)}`,
                      {
                        method: 'DELETE',
                      },
                    );
                    applyWorkspaceSnapshot(res.workspace);
                  }}
                />
              )}

              {activeTab === 'export' && (
                <ExportImportPanel
                  networkLogCount={networkLogs.length}
                  savedSessionCount={workspace.profiles.filter((p) => Boolean(p.savedSession)).length}
                  onExport={(passphrase) =>
                    apiJson<ExportBundle>('/api/export', {
                      method: 'POST',
                      body: JSON.stringify({ passphrase }),
                    })
                  }
                  onDownloadHar={(includeSessions) => handleDownloadHar(includeSessions)}
                  onDownloadPostman={() => handleDownloadPostman(networkLogs)}
                  onDownloadShellScript={() => handleDownloadShellScript(networkLogs)}
                  onImport={async (bundle, passphrase) => {
                    const res = await apiJson<{ workspace: WorkspaceSnapshot }>('/api/import', {
                      method: 'POST',
                      body: JSON.stringify({ bundle, passphrase }),
                    });
                    applyWorkspaceSnapshot(res.workspace);
                    showToast('Imported workspace configuration.');
                  }}
                />
              )}
              </Suspense>
            </PanelErrorBoundary>
          )}
        </main>
      </div>
    </div>
  );
}
