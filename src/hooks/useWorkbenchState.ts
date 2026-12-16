import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkbenchTab } from '../components/TopBar';
import { workbenchApi, type BrowserActionKind } from '../services/workbenchApi';
import { createDefaultBCheckScripts } from '../shared/bchecks';
import {
  createDefaultCustomDevicePresets,
  createDefaultExtensions,
  createDefaultInterceptorConfig,
  createDefaultLoadTestSuites,
  createDefaultMatchReplaceRules,
  createDefaultMockRules,
  createDefaultOAuthTokens,
  createDefaultProxyHeaderRules,
  createDefaultProxyMitmConfig,
  createDefaultScrapeConfig,
  createDefaultScriptMonitorConfig,
  createInitialWorkspaceSnapshot,
  normalizeWorkspaceSnapshot,
} from '../shared/defaults';
import type { CustomDevicePresetInput } from '../shared/devices';
import { extractGraphQLTraffic } from '../shared/graphql';
import { buildHarArchive } from '../shared/har';
import { buildMultiRequestShellScript, buildPostmanCollection } from '../shared/requestExport';
import { runSecurityVulnerabilityScan } from '../shared/securityScan';
import type {
  BrowserProfile,
  BrowserRuntimeStatus,
  ConsoleLogEntry,
  CookieItem,
  FuzzRunSummary,
  InterceptedRequest,
  LoadTestRunSummary,
  MacroStep,
  MessagingRecord,
  NetworkLogEntry,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  ScreencastFrame,
  ScriptCompilationEvent,
  StorageChangeRecord,
  ThrottlingConfig,
  VaultStateSummary,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkbenchStatePayload,
  WorkspaceBootstrapPayload,
  WorkspaceSnapshot,
} from '../shared/types';
import { triggerClientDownload } from '../utils/apiClient';
import { clearOfflineWorkspace, loadOfflineWorkspace, saveOfflineWorkspace } from '../utils/offlineDb';
import { useConsoleTerminal } from './useConsoleTerminal';
import { useWorkbenchSocket } from './useWorkbenchSocket';

const INITIAL_VAULT: VaultStateSummary = {
  initialized: true,
  unlocked: true,
  hasCustomPassphrase: false,
  algorithm: 'AES-256-GCM + scrypt',
  lastSavedAt: null,
};

/**
 * Central state & real-time synchronization hook for the PrismQA workbench.
 * Unifies WebSocket init + HTTP /api/state hydration, offline IndexedDB caching,
 * toast notifications, video recording timer, and browser/session mutations.
 */
export function useWorkbenchState() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('prismqa_theme');
    return saved ? saved === 'dark' : true;
  });
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('browser');
  const [vault, setVault] = useState<VaultStateSummary>(INITIAL_VAULT);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => createInitialWorkspaceSnapshot());
  const [proxyPort, setProxyPort] = useState<number>(0);
  const [browserStatus, setBrowserStatus] = useState<BrowserRuntimeStatus>({
    running: false,
    currentUrl: '/sandbox/shop',
    profileId: workspace.activeProfileId,
    isMacroRecording: false,
    isAutomationRunning: false,
    challengePaused: false,
    activeTabId: '',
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

  // The browser cache does not use the vault passphrase. Never mirror a protected workspace into it.
  const mirrorEnabled = vault !== INITIAL_VAULT && vault.unlocked && !vault.hasCustomPassphrase;
  useEffect(() => {
    if (!vault.hasCustomPassphrase) return;
    setOfflineSyncTime(null);
    void clearOfflineWorkspace().catch(() => showToast('Could not clear the offline browser cache.'));
  }, [vault.hasCustomPassphrase, showToast]);

  useEffect(() => {
    if (!mirrorEnabled) return;
    const controller = new AbortController();
    void saveOfflineWorkspace(workspace, controller.signal)
      .then((savedAt) => { if (!controller.signal.aborted) setOfflineSyncTime(savedAt); })
      .catch(() => { if (!controller.signal.aborted) setOfflineSyncTime(null); });
    return () => controller.abort();
  }, [mirrorEnabled, workspace]);

  const applyWorkspaceSnapshot = useCallback((raw: WorkspaceSnapshot) => {
    const norm = normalizeWorkspaceSnapshot(raw);
    setWorkspace(norm);
    return norm;
  }, []);

  const cookieRequest = useRef(0);
  const refreshCookies = useCallback(async () => {
    const request = ++cookieRequest.current;
    try {
      const res = await workbenchApi.fetchCookies();
      if (request === cookieRequest.current) setCookies(res.cookies);
    } catch {
      // Ignore if Chromium is still booting
    }
  }, []);

  const applyStatePayload = useCallback(
    (data: WorkbenchStatePayload | WorkspaceBootstrapPayload) => {
      setVault(data.vault);
      setProxyPort(data.proxyPort);
      setBrowserStatus(data.browser);
      setPendingIntercepts(data.pendingIntercepts);
      if (!data.vault.unlocked) {
        cookieRequest.current++;
        setCookies([]);
        setLatestFrame(null);
        setWorkspace(createInitialWorkspaceSnapshot());
      } else if (data.workspace) {
        applyWorkspaceSnapshot(data.workspace);
      }
      if (!('networkLogs' in data)) return;
      setNetworkLogs(data.networkLogs);
      setConsoleLogs(data.consoleLogs);
      setScrapedNetwork(data.scrapedNetwork);
      setStorageChanges(data.storageChanges);
      setMessagingRecords(data.messagingRecords);
      setScrapedAssets(data.scrapedAssets);
      setScriptEvents(data.scriptEvents);
      setWsFrames(data.wsFrames);
      setWsConnections(data.wsConnections);
      setActiveLoadTest(data.activeLoadTest);
      setActiveFuzzRun(data.activeFuzzRun);
      if (data.vault.unlocked) void refreshCookies();
    },
    [applyWorkspaceSnapshot, refreshCookies],
  );

  const fallbackLoad = useRef<AbortController | null>(null);
  const applyLiveState = (data: WorkbenchStatePayload | WorkspaceBootstrapPayload) => {
    fallbackLoad.current?.abort();
    applyStatePayload(data);
  };

  const { sendMouse, sendKey } = useWorkbenchSocket({
    onInit: applyLiveState,
    onStateSync: applyLiveState,
    onFrame: (frame) => setLatestFrame(frame),
    onNavigated: (url) => {
      setBrowserStatus((prev) => ({ ...prev, currentUrl: url }));
      void refreshCookies();
    },
    onTabs: (tabInfo) =>
      setBrowserStatus((prev) => ({ ...prev, activeTabId: tabInfo.activeTabId, tabs: tabInfo.tabs })),
    onNetwork: (entry) => setNetworkLogs((prev) => [entry, ...prev].slice(0, 200)),
    onConsole: (entry) => setConsoleLogs((prev) => [entry, ...prev].slice(0, 200)),
    onScrapeNetwork: (entry) => setScrapedNetwork((prev) => [entry, ...prev].slice(0, 200)),
    onScrapeStorage: (entry) => setStorageChanges((prev) => [entry, ...prev].slice(0, 200)),
    onScrapeMessaging: (entry) => setMessagingRecords((prev) => [entry, ...prev].slice(0, 200)),
    onScrapeAsset: (entry) =>
      setScrapedAssets((prev) => [entry, ...prev.filter((a) => a.id !== entry.id)].slice(0, 200)),
    onScriptEvent: (entry) => setScriptEvents((prev) => [entry, ...prev].slice(0, 250)),
    onWsFrame: (frame) => setWsFrames((prev) => [frame, ...prev].slice(0, 300)),
    onWsConnection: (conn) =>
      setWsConnections((prev) => [conn, ...prev.filter((c) => c.id !== conn.id)].slice(0, 60)),
    onLoadTestProgress: (summary) => setActiveLoadTest(summary),
    onFuzzProgress: (summary) => setActiveFuzzRun(summary),
    onInterceptsChanged: (items) => setPendingIntercepts(items),
    onMacroRecorded: (step) => setRecordedSteps((prev) => [...prev, step]),
    onAutomationStep: (status) => setLastStepStatus(status),
    onChallengePaused: (info) => setChallengePaused(info),
    onChallengeResumed: () => setChallengePaused(null),
  });

  // Neither a late HTTP response nor an in-flight IndexedDB read may roll
  // back live updates after WebSocket initialization.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fallbackLoad.current = controller;
    async function loadFallback() {
      const state = await workbenchApi.fetchState(signal).catch(() => null);
      if (signal.aborted) return;
      if (state) {
        applyStatePayload(state);
        return;
      }
      const cached = await loadOfflineWorkspace().catch(() => null);
      if (signal.aborted) return;
      if (!cached) {
        showToast('Unable to load the workspace from the server or offline cache.');
        return;
      }
      setWorkspace(normalizeWorkspaceSnapshot(cached.snapshot));
      setOfflineSyncTime(cached.savedAt);
      showToast('Loaded workspace from encrypted offline IndexedDB cache.');
    }
    void loadFallback();
    return () => controller.abort();
  }, [applyStatePayload, showToast]);

  useEffect(() => {
    if (!isVideoRecording) {
      setRecordingDurationSec(0);
      return;
    }
    const timerId = window.setInterval(() => {
      setRecordingDurationSec(Math.floor((Date.now() - recordingStartRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(timerId);
  }, [isVideoRecording]);

  // Derived workspace selectors
  const activeProfile = useMemo(
    () => workspace.profiles.find((p) => p.id === workspace.activeProfileId) || workspace.profiles[0],
    [workspace],
  );
  const scrapeConfig = workspace.scrapeConfig || createDefaultScrapeConfig();
  const scriptMonitorConfig = workspace.scriptMonitorConfig || createDefaultScriptMonitorConfig();
  const extensions = workspace.extensions || createDefaultExtensions();
  const loadTestSuites = workspace.loadTestSuites || createDefaultLoadTestSuites();
  const loadTestHistory = workspace.loadTestHistory || [];
  const interceptorConfig = workspace.interceptorConfig || createDefaultInterceptorConfig();
  const oauthTokens = workspace.oauthTokens || createDefaultOAuthTokens();
  const mockRules = workspace.mockRules || createDefaultMockRules();
  const proxyHeaderRules = workspace.proxyHeaderRules || createDefaultProxyHeaderRules();
  const matchReplaceRules = workspace.matchReplaceRules || createDefaultMatchReplaceRules();
  const bcheckScripts = workspace.bcheckScripts || createDefaultBCheckScripts();
  const proxyMitmConfig = workspace.proxyMitmConfig || createDefaultProxyMitmConfig();
  const customDevicePresets = workspace.customDevicePresets || createDefaultCustomDevicePresets();
  const graphqlOperations = useMemo(() => extractGraphQLTraffic(networkLogs), [networkLogs]);
  const securityFindingsCount = useMemo(
    () => runSecurityVulnerabilityScan({ networkLogs, cookies, oauthTokens }).summary.totalFindings,
    [networkLogs, cookies, oauthTokens],
  );

  // Shared export & browser actions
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
      try {
        const res = await workbenchApi.setThrottling(throttling);
        applyWorkspaceSnapshot(res.workspace);
        showToast(`Throttling updated: Net ${throttling.networkPreset.toUpperCase()} · CPU ${throttling.cpuRate}x`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to apply throttling');
      }
    },
    [applyWorkspaceSnapshot, showToast],
  );

  const handleClearWsFrames = useCallback(async () => {
    try {
      await workbenchApi.clearWsFrames();
      setWsFrames([]);
      setWsConnections([]);
      showToast('Cleared WebSocket frames.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear WebSocket frames');
    }
  }, [showToast]);

  const handleToggleVideoRecording = useCallback(async () => {
    if (isVideoRecording) {
      setIsVideoRecording(false);
      try {
        const res = await workbenchApi.stopRecording();
        applyWorkspaceSnapshot(res.workspace);
        showToast(`Saved session video (${Math.max(1, Math.round(res.recording.sizeBytes / 1024))} KB).`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to stop recording');
      }
      return;
    }

    recordingStartRef.current = Date.now();
    try {
      await workbenchApi.startRecording();
      setIsVideoRecording(true);
      showToast('Session video recording started.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to start recording');
    }
  }, [isVideoRecording, applyWorkspaceSnapshot, showToast]);

  const handleNavigate = useCallback(
    async (url: string) => {
      try {
        const res = await workbenchApi.navigate(url);
        setBrowserStatus(res.browser);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Navigation error');
      }
    },
    [showToast],
  );

  const handleBrowserAction = useCallback(
    async (action: BrowserActionKind) => {
      try {
        const res = await workbenchApi.browserAction(action);
        setBrowserStatus(res.browser);
        if (action === 'resume-challenge' || action === 'stop-automation') {
          setChallengePaused(null);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Browser action error');
      }
    },
    [showToast],
  );

  const handleCreateTab = useCallback(
    async (url = '/sandbox/shop') => {
      try {
        const res = await workbenchApi.createTab(url);
        setBrowserStatus(res.browser);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to open new tab');
      }
    },
    [showToast],
  );

  const handleActivateTab = useCallback(
    async (tabId: string) => {
      try {
        const res = await workbenchApi.activateTab(tabId);
        setBrowserStatus(res.browser);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to switch tab');
      }
    },
    [showToast],
  );

  const handleCloseTab = useCallback(
    async (tabId: string) => {
      try {
        const res = await workbenchApi.closeTab(tabId);
        setBrowserStatus(res.browser);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Cannot close tab');
      }
    },
    [showToast],
  );

  const handleToggleMacroRecord = useCallback(async () => {
    try {
      const next = !browserStatus.isMacroRecording;
      const res = await workbenchApi.setMacroRecording(next);
      setBrowserStatus(res.browser);
      showToast(next ? 'Macro recording active — interact with the browser viewport.' : 'Macro recording stopped.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to toggle macro recording');
    }
  }, [browserStatus.isMacroRecording, showToast]);

  const handleSaveProfile = useCallback(
    async (updated: BrowserProfile, options?: { reload?: boolean }) => {
      const res = await workbenchApi.saveProfile(updated, options);
      applyWorkspaceSnapshot(res.workspace);
    },
    [applyWorkspaceSnapshot],
  );

  const handleSaveCurrentSession = useCallback(async () => {
    try {
      const res = await workbenchApi.saveProfileSession(activeProfile.id);
      applyWorkspaceSnapshot(res.workspace);
      showToast('Captured live cookies & storage snapshot into profile.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save session snapshot');
    }
  }, [activeProfile.id, applyWorkspaceSnapshot, showToast]);

  const handleActivateProfile = useCallback(
    async (profileId: string) => {
      try {
        const res = await workbenchApi.activateProfile(profileId);
        applyWorkspaceSnapshot(res.workspace);
        setBrowserStatus(res.browser);
        void refreshCookies();
        showToast('Switched active Chromium profile.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to switch profile');
      }
    },
    [applyWorkspaceSnapshot, refreshCookies, showToast],
  );

  const handleChangeViewport = useCallback(
    (width: number, height: number) => {
      void handleSaveProfile({ ...activeProfile, viewportWidth: width, viewportHeight: height }).catch((err) =>
        showToast(err instanceof Error ? err.message : 'Failed to update viewport'),
      );
    },
    [activeProfile, handleSaveProfile, showToast],
  );

  const handleApplyDeviceProfile = useCallback(
    async (updated: BrowserProfile, options?: { reload?: boolean; toast?: string }) => {
      try {
        await handleSaveProfile(updated, { reload: options?.reload });
        if (options?.toast) {
          showToast(options.toast);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to update device / User-Agent');
      }
    },
    [handleSaveProfile, showToast],
  );

  const handleSaveCustomDevicePreset = useCallback(
    async (input: CustomDevicePresetInput) => {
      const res = await workbenchApi.saveCustomDevicePreset(input);
      applyWorkspaceSnapshot(res.workspace);
      showToast(
        `Saved custom device preset "${res.preset.name}" (${res.preset.width}×${res.preset.height} @${res.preset.deviceScaleFactor}x).`,
      );
      return res.preset;
    },
    [applyWorkspaceSnapshot, showToast],
  );

  const handleDeleteCustomDevicePreset = useCallback(
    async (id: string) => {
      try {
        const res = await workbenchApi.deleteCustomDevicePreset(id);
        applyWorkspaceSnapshot(res.workspace);
        showToast('Deleted custom device preset.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to delete custom device preset');
      }
    },
    [applyWorkspaceSnapshot, showToast],
  );

  const terminal = useConsoleTerminal({
    activeProfile,
    profiles: workspace.profiles,
    browserStatus,
    proxyPort,
    networkLogs,
    consoleLogs,
    cookies,
    onNavigate: handleNavigate,
    onBrowserAction: (action) => handleBrowserAction(action),
    onCreateTab: handleCreateTab,
    onActivateTab: handleActivateTab,
    onCloseTab: handleCloseTab,
    onRefreshCookies: refreshCookies,
    onClearCookies: async () => {
      const res = await workbenchApi.clearCookies();
      setCookies(res.cookies);
    },
    onClearConsoleLogs: async () => {
      await workbenchApi.clearLogs('console');
      setConsoleLogs([]);
    },
    onNotify: showToast,
  });

  return {
    // UI state
    darkMode,
    setDarkMode,
    activeTab,
    setActiveTab,
    toastMsg,
    showToast,

    // Domain & runtime state
    vault,
    setVault,
    workspace,
    activeProfile,
    proxyPort,
    browserStatus,
    setBrowserStatus,
    latestFrame,
    challengePaused,
    offlineSyncTime,
    canvasRef,
    isVideoRecording,
    recordingDurationSec,

    // Telemetry buffers & derived selectors
    networkLogs,
    setNetworkLogs,
    consoleLogs,
    setConsoleLogs,
    scrapedNetwork,
    setScrapedNetwork,
    storageChanges,
    setStorageChanges,
    messagingRecords,
    setMessagingRecords,
    scrapedAssets,
    setScrapedAssets,
    scriptEvents,
    setScriptEvents,
    wsFrames,
    wsConnections,
    activeLoadTest,
    setActiveLoadTest,
    activeFuzzRun,
    setActiveFuzzRun,
    pendingIntercepts,
    setPendingIntercepts,
    cookies,
    setCookies,
    recordedSteps,
    setRecordedSteps,
    lastStepStatus,
    scrapeConfig,
    scriptMonitorConfig,
    extensions,
    loadTestSuites,
    loadTestHistory,
    interceptorConfig,
    oauthTokens,
    mockRules,
    proxyHeaderRules,
    matchReplaceRules,
    bcheckScripts,
    proxyMitmConfig,
    customDevicePresets,
    graphqlOperations,
    securityFindingsCount,

    // Actions & WS senders
    applyWorkspaceSnapshot,
    refreshCookies,
    sendMouse,
    sendKey,
    handleDownloadHar,
    handleDownloadPostman,
    handleDownloadShellScript,
    handleChangeThrottling,
    handleClearWsFrames,
    handleToggleVideoRecording,
    handleNavigate,
    handleBrowserAction,
    handleCreateTab,
    handleActivateTab,
    handleCloseTab,
    handleToggleMacroRecord,
    handleSaveProfile,
    handleSaveCurrentSession,
    handleActivateProfile,
    handleChangeViewport,
    handleApplyDeviceProfile,
    handleSaveCustomDevicePreset,
    handleDeleteCustomDevicePreset,
    terminal,
  };
}

export type WorkbenchStateController = ReturnType<typeof useWorkbenchState>;
