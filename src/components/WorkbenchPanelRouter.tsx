import React, { Suspense } from 'react';
import type { WorkbenchStateController } from '../hooks/useWorkbenchState';
import { workbenchApi } from '../services/workbenchApi';
import type {
  AutomationSuite,
  BCheckScript,
  ChromiumExtension,
  FuzzRunConfig,
  LoadTestConfig,
  LoadTestSuite,
  MatchReplaceRule,
  MockRule,
  OAuthTokenEntry,
  PluginDefinition,
  ProxyMitmConfig,
  ScrapeConfig,
  ScrapeZipExportOptions,
  ScriptMonitorConfig,
  TlsFingerprintConfig,
} from '../shared/types';
import { lazyWithRetry, PanelErrorBoundary, PanelLoadingFallback } from './PanelErrorBoundary';
import { ConsoleTerminalPanel, GraphQLInspectorPanel, WebSocketInspectorPanel } from './lazyInspectorPanels';

const ApiFuzzerPanel = lazyWithRetry(() =>
  import('./ApiFuzzerPanel').then((m) => ({ default: m.ApiFuzzerPanel })),
);
const AutomationPanel = lazyWithRetry(() =>
  import('./AutomationPanel').then((m) => ({ default: m.AutomationPanel })),
);
const ExportImportPanel = lazyWithRetry(() =>
  import('./ExportImportPanel').then((m) => ({ default: m.ExportImportPanel })),
);
const ExtensionsPanel = lazyWithRetry(() =>
  import('./ExtensionsPanel').then((m) => ({ default: m.ExtensionsPanel })),
);
const HarDiffPanel = lazyWithRetry(() =>
  import('./HarDiffPanel').then((m) => ({ default: m.HarDiffPanel })),
);
const LoadTestPanel = lazyWithRetry(() =>
  import('./LoadTestPanel').then((m) => ({ default: m.LoadTestPanel })),
);
const MockRulesPanel = lazyWithRetry(() =>
  import('./MockRulesPanel').then((m) => ({ default: m.MockRulesPanel })),
);
const OAuthVaultPanel = lazyWithRetry(() =>
  import('./OAuthVaultPanel').then((m) => ({ default: m.OAuthVaultPanel })),
);
const PluginsPanel = lazyWithRetry(() =>
  import('./PluginsPanel').then((m) => ({ default: m.PluginsPanel })),
);
const PrivacyPanel = lazyWithRetry(() =>
  import('./PrivacyPanel').then((m) => ({ default: m.PrivacyPanel })),
);
const ProfilesVaultPanel = lazyWithRetry(() =>
  import('./ProfilesVaultPanel').then((m) => ({ default: m.ProfilesVaultPanel })),
);
const RecordingsPanel = lazyWithRetry(() =>
  import('./RecordingsPanel').then((m) => ({ default: m.RecordingsPanel })),
);
const ScraperPanel = lazyWithRetry(() =>
  import('./ScraperPanel').then((m) => ({ default: m.ScraperPanel })),
);
const ScriptGuardPanel = lazyWithRetry(() =>
  import('./ScriptGuardPanel').then((m) => ({ default: m.ScriptGuardPanel })),
);
const SecurityScanPanel = lazyWithRetry(() =>
  import('./SecurityScanPanel').then((m) => ({ default: m.SecurityScanPanel })),
);
const MatchReplacePanel = lazyWithRetry(() =>
  import('./MatchReplacePanel').then((m) => ({ default: m.MatchReplacePanel })),
);
const BChecksPanel = lazyWithRetry(() =>
  import('./BChecksPanel').then((m) => ({ default: m.BChecksPanel })),
);
const ProjectDbPanel = lazyWithRetry(() =>
  import('./ProjectDbPanel').then((m) => ({ default: m.ProjectDbPanel })),
);

interface WorkbenchPanelRouterProps {
  wb: WorkbenchStateController;
}

export const WorkbenchPanelRouter: React.FC<WorkbenchPanelRouterProps> = ({ wb }) => {
  const openSandboxLab = () => {
    wb.setActiveTab('browser');
    void wb.handleNavigate('/sandbox/lab');
  };

  return (
    <PanelErrorBoundary resetKey={wb.activeTab}>
      <Suspense fallback={<PanelLoadingFallback />}>
        {wb.activeTab === 'console' && (
          <ConsoleTerminalPanel
            consoleLogs={wb.consoleLogs}
            terminal={wb.terminal}
            currentUrl={wb.browserStatus.currentUrl}
            browserRunning={wb.browserStatus.running}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'matchreplace' && (
          <MatchReplacePanel
            rules={wb.matchReplaceRules}
            proxyPort={wb.proxyPort}
            onSaveRule={async (rule: Partial<MatchReplaceRule>) => {
              const res = await workbenchApi.saveMatchReplaceRule(rule);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onDeleteRule={async (id: string) => {
              const res = await workbenchApi.deleteMatchReplaceRule(id);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast('Deleted Match & Replace rule.');
            }}
            onBulkAction={async (action) => {
              const res = await workbenchApi.bulkMatchReplaceRules(action);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast(
                action === 'clear'
                  ? 'Cleared Match & Replace rules.'
                  : action === 'enable-all'
                    ? 'Enabled all Match & Replace rules.'
                    : 'Paused all Match & Replace rules.',
              );
            }}
            onTestInBrowser={(url) => {
              wb.setActiveTab('browser');
              void wb.handleNavigate(url);
            }}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'bchecks' && (
          <BChecksPanel
            scripts={wb.bcheckScripts}
            capturedCount={wb.networkLogs.length}
            onSaveScript={async (script: Partial<BCheckScript>) => {
              const res = await workbenchApi.saveBCheckScript(script);
              wb.applyWorkspaceSnapshot(res.workspace);
              return { script: res.script };
            }}
            onDeleteScript={async (id: string) => {
              const res = await workbenchApi.deleteBCheckScript(id);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onRunScript={(params) => workbenchApi.runBCheckScript(params)}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'projectdb' && (
          <ProjectDbPanel
            proxyPort={wb.proxyPort}
            mitmConfig={wb.proxyMitmConfig}
            onUpdateMitmConfig={async (cfg: ProxyMitmConfig) => {
              const res = await workbenchApi.updateProxyMitmConfig(cfg);
              wb.applyWorkspaceSnapshot(res.workspace);
              return { workspace: res.workspace, caInfo: res.caInfo };
            }}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'security' && (
          <SecurityScanPanel
            networkLogs={wb.networkLogs}
            cookies={wb.cookies}
            oauthTokens={wb.oauthTokens}
            onProbeSandbox={async () => {
              await wb.handleNavigate('/sandbox/privacy-probe');
              await new Promise((r) => setTimeout(r, 350));
              await wb.handleNavigate('/sandbox/shop');
              await new Promise((r) => setTimeout(r, 350));
              await wb.refreshCookies();
            }}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'fuzzer' && (
          <ApiFuzzerPanel
            activeRun={wb.activeFuzzRun}
            networkLogs={wb.networkLogs}
            onStartRun={async (cfg: FuzzRunConfig) => {
              const res = await workbenchApi.startFuzzRun(cfg);
              wb.setActiveFuzzRun(res.run);
            }}
            onStopRun={async () => {
              const res = await workbenchApi.stopFuzzRun();
              if (res.run) wb.setActiveFuzzRun(res.run);
            }}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'mockrules' && (
          <MockRulesPanel
            rules={wb.mockRules}
            onSaveRule={async (rule: Partial<MockRule>) => {
              const res = await workbenchApi.saveMockRule(rule);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onDeleteRule={async (id: string) => {
              const res = await workbenchApi.deleteMockRule(id);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onTestInBrowser={(url: string) => {
              wb.setActiveTab('browser');
              void wb.handleNavigate(url);
            }}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'hardiff' && (
          <HarDiffPanel
            networkLogs={wb.networkLogs}
            activeProfile={wb.activeProfile}
            profiles={wb.workspace.profiles}
            cookies={wb.cookies}
            currentUrl={wb.browserStatus.currentUrl}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'graphql' && (
          <GraphQLInspectorPanel
            operations={wb.graphqlOperations}
            onNotify={wb.showToast}
            onOpenSandboxLab={openSandboxLab}
            onClearNetwork={() => {
              void workbenchApi
                .clearLogs('network')
                .then(() => wb.setNetworkLogs([]))
                .catch((err) => wb.showToast(err instanceof Error ? err.message : 'Failed to clear logs'));
            }}
          />
        )}

        {wb.activeTab === 'websocket' && (
          <WebSocketInspectorPanel
            frames={wb.wsFrames}
            connections={wb.wsConnections}
            onClearFrames={() => void wb.handleClearWsFrames()}
            onOpenSandboxLab={openSandboxLab}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'oauth' && (
          <OAuthVaultPanel
            tokens={wb.oauthTokens}
            onSaveToken={async (token: Partial<OAuthTokenEntry>) => {
              const res = await workbenchApi.saveOAuthToken(token);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onDeleteToken={async (id: string) => {
              const res = await workbenchApi.deleteOAuthToken(id);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast('Deleted OAuth token from encrypted vault.');
            }}
            onOpenSandboxLab={openSandboxLab}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'scraper' && (
          <ScraperPanel
            scrapeConfig={wb.scrapeConfig}
            scrapedNetwork={wb.scrapedNetwork}
            storageChanges={wb.storageChanges}
            messagingRecords={wb.messagingRecords}
            scrapedAssets={wb.scrapedAssets}
            scriptEventsCount={wb.scriptEvents.length}
            onSaveConfig={async (cfg: ScrapeConfig) => {
              const res = await workbenchApi.saveScrapeConfig(cfg);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast('Updated scraping, asset filters, and URL exclusions.');
            }}
            onCollectSnapshot={async () => {
              const res = await workbenchApi.collectStorageSnapshot();
              wb.showToast(`Scraped live storage & worker state for ${res.snapshot.url}.`);
              return res;
            }}
            onScrapeAssets={async () => {
              const res = await workbenchApi.scrapePageAssets();
              wb.setScrapedAssets(res.scrapedAssets || []);
              wb.showToast(`Scraped ${res.capturedCount} page asset(s) & resource(s) from ${res.pageUrl}.`);
              return res;
            }}
            onDeleteAsset={async (id: string) => {
              const res = await workbenchApi.deleteScrapedAsset(id);
              wb.setScrapedAssets(res.scrapedAssets || []);
              wb.showToast('Removed asset from scrape buffer.');
            }}
            onExportZip={async (options: ScrapeZipExportOptions) => {
              const { fileName, entryCount, sizeBytes } = await workbenchApi.downloadScrapeZip(options);
              wb.showToast(
                `Saved ZIP archive ${fileName}${entryCount ? ` (${entryCount} files)` : ''} (${Math.max(1, Math.round(sizeBytes / 1024))} KB).`,
              );
            }}
            onFetchLogFile={() => workbenchApi.fetchScrapeLogFile()}
            onClearScrapes={async (clearFile, target = 'all') => {
              await workbenchApi.clearScrapes(clearFile, target);
              if (target === 'all' || target === 'network') wb.setScrapedNetwork([]);
              if (target === 'all' || target === 'storage') wb.setStorageChanges([]);
              if (target === 'all' || target === 'messaging') wb.setMessagingRecords([]);
              if (target === 'all' || target === 'assets') wb.setScrapedAssets([]);
              wb.showToast(
                clearFile ? 'Cleared buffers and external text log file.' : 'Cleared in-memory scrape buffers.',
              );
            }}
          />
        )}

        {wb.activeTab === 'scripts' && (
          <ScriptGuardPanel
            config={wb.scriptMonitorConfig}
            events={wb.scriptEvents}
            onSaveConfig={async (cfg: ScriptMonitorConfig) => {
              const res = await workbenchApi.saveScriptConfig(cfg);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast('Applied Script Guard detection & blocking rules.');
            }}
            onClearEvents={async () => {
              await workbenchApi.clearScrapes(false, 'scripts');
              wb.setScriptEvents([]);
            }}
          />
        )}

        {wb.activeTab === 'extensions' && (
          <ExtensionsPanel
            extensions={wb.extensions}
            onSaveExtension={async (ext: ChromiumExtension) => {
              const res = await workbenchApi.saveExtension(ext);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast(`Saved unpacked extension "${ext.name}".`);
            }}
            onDeleteExtension={async (id: string) => {
              const res = await workbenchApi.deleteExtension(id);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
          />
        )}

        {wb.activeTab === 'automation' && (
          <AutomationPanel
            suites={wb.workspace.suites}
            activeProfile={wb.activeProfile}
            recordedSteps={wb.recordedSteps}
            isAutomationRunning={wb.browserStatus.isAutomationRunning}
            lastStepStatus={wb.lastStepStatus}
            onClearRecordedSteps={() => wb.setRecordedSteps([])}
            onSaveSuite={async (suite: AutomationSuite) => {
              const res = await workbenchApi.saveSuite(suite);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onRunSuite={async (steps, scriptCode) => {
              wb.setActiveTab('browser');
              return workbenchApi.runSuite(steps, scriptCode);
            }}
            onGenerateAiTest={(goal, steps) =>
              workbenchApi.generateAiTest(goal, wb.browserStatus.currentUrl, steps)
            }
          />
        )}

        {wb.activeTab === 'loadtest' && (
          <LoadTestPanel
            suites={wb.loadTestSuites}
            history={wb.loadTestHistory}
            activeRun={wb.activeLoadTest}
            networkLogs={wb.networkLogs}
            activeProfile={wb.activeProfile}
            onStartRun={async (cfg: LoadTestConfig) => {
              const res = await workbenchApi.startLoadTest(cfg);
              wb.setActiveLoadTest(res.run);
            }}
            onStopRun={async () => {
              const res = await workbenchApi.stopLoadTest();
              if (res.run) wb.setActiveLoadTest(res.run);
              wb.showToast('Stopped active load test run.');
            }}
            onSaveSuite={async (suite: LoadTestSuite) => {
              const res = await workbenchApi.saveLoadTestSuite(suite);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onDeleteSuite={async (id: string) => {
              const res = await workbenchApi.deleteLoadTestSuite(id);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast('Deleted load test suite.');
            }}
            onClearHistory={async () => {
              const res = await workbenchApi.clearLoadTestHistory();
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.setActiveLoadTest(null);
              wb.showToast('Cleared load test run history.');
            }}
            onNotify={wb.showToast}
          />
        )}

        {wb.activeTab === 'privacy' && (
          <PrivacyPanel
            key={wb.activeProfile.id}
            profile={wb.activeProfile}
            customDevicePresets={wb.customDevicePresets}
            proxyPort={wb.proxyPort}
            onSaveProfile={wb.handleSaveProfile}
            onSaveCustomDevicePreset={wb.handleSaveCustomDevicePreset}
            onDeleteCustomDevicePreset={wb.handleDeleteCustomDevicePreset}
            onTestUpstreamProxy={workbenchApi.testUpstreamProxy}
            onProbeTls={(config: TlsFingerprintConfig) => workbenchApi.probeTls(config)}
          />
        )}

        {wb.activeTab === 'profiles' && (
          <ProfilesVaultPanel
            profiles={wb.workspace.profiles}
            customDevicePresets={wb.customDevicePresets}
            activeProfileId={wb.workspace.activeProfileId}
            vault={wb.vault}
            offlineSyncTime={wb.offlineSyncTime}
            onActivateProfile={wb.handleActivateProfile}
            onCreateOrUpdateProfile={wb.handleSaveProfile}
            onDeleteProfile={async (id) => {
              const res = await workbenchApi.deleteProfile(id);
              wb.applyWorkspaceSnapshot(res.workspace);
              if (res.browser) wb.setBrowserStatus(res.browser);
            }}
            onSaveSession={wb.handleSaveCurrentSession}
            onRestoreSession={async (id) => {
              try {
                await workbenchApi.restoreProfileSession(id);
                void wb.refreshCookies();
                wb.showToast('Restored saved session state into Chromium.');
              } catch (err) {
                wb.showToast(err instanceof Error ? err.message : 'Failed to restore session snapshot.');
              }
            }}
            onSetVaultPassphrase={async (passphrase) => {
              const res = await workbenchApi.setVaultPassphrase(passphrase);
              wb.setVault(res.vault);
            }}
            onLockVault={async () => {
              const res = await workbenchApi.lockVault();
              wb.setVault(res.vault);
            }}
          />
        )}

        {wb.activeTab === 'plugins' && (
          <PluginsPanel
            plugins={wb.workspace.plugins}
            onSavePlugin={async (plugin: PluginDefinition) => {
              const res = await workbenchApi.savePlugin(plugin);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
            onDeletePlugin={async (id) => {
              const res = await workbenchApi.deletePlugin(id);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
          />
        )}

        {wb.activeTab === 'recordings' && (
          <RecordingsPanel
            recordings={wb.workspace.recordings}
            onDeleteRecording={async (id) => {
              const res = await workbenchApi.deleteRecording(id);
              wb.applyWorkspaceSnapshot(res.workspace);
            }}
          />
        )}

        {wb.activeTab === 'export' && (
          <ExportImportPanel
            networkLogCount={wb.networkLogs.length}
            savedSessionCount={wb.workspace.profiles.filter((p) => Boolean(p.savedSession)).length}
            onExport={(passphrase) => workbenchApi.exportWorkspace(passphrase)}
            onDownloadHar={(includeSessions) => wb.handleDownloadHar(includeSessions)}
            onDownloadPostman={() => wb.handleDownloadPostman(wb.networkLogs)}
            onDownloadShellScript={() => wb.handleDownloadShellScript(wb.networkLogs)}
            onImport={async (bundle, passphrase) => {
              const res = await workbenchApi.importWorkspace(bundle, passphrase);
              wb.applyWorkspaceSnapshot(res.workspace);
              wb.showToast('Imported workspace configuration.');
            }}
          />
        )}
      </Suspense>
    </PanelErrorBoundary>
  );
};
