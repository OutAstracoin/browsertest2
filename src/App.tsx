import { useMemo } from 'react';
import { BrowserViewport } from './components/BrowserViewport';
import { InspectorPanel } from './components/InspectorPanel';
import { PopoutViewportShell } from './components/PopoutViewportShell';
import { SidebarNav } from './components/SidebarNav';
import { TopBar } from './components/TopBar';
import { VaultLockScreen } from './components/VaultLockScreen';
import { WorkbenchPanelRouter } from './components/WorkbenchPanelRouter';
import { useWorkbenchState } from './hooks/useWorkbenchState';
import { workbenchApi } from './services/workbenchApi';
import type { InterceptorResolution, ProxyHeaderRule, RequestInterceptorConfig } from './shared/types';

export default function App() {
  const isPopout = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('popout') === '1';
  }, []);

  const wb = useWorkbenchState();

  if (!wb.vault.unlocked) {
    return (
      <VaultLockScreen
        vault={wb.vault}
        onUnlock={async (passphrase) => {
          const res = await workbenchApi.unlockVault(passphrase);
          wb.setVault(res.vault);
          if (res.workspace) wb.applyWorkspaceSnapshot(res.workspace);
        }}
        onReset={async () => {
          const res = await workbenchApi.resetVault();
          wb.setVault(res.vault);
          wb.applyWorkspaceSnapshot(res.workspace);
        }}
      />
    );
  }

  if (isPopout) {
    return (
      <PopoutViewportShell
        activeProfile={wb.activeProfile}
        customDevicePresets={wb.customDevicePresets}
        proxyPort={wb.proxyPort}
        browserStatus={wb.browserStatus}
        latestFrame={wb.latestFrame}
        challengePaused={wb.challengePaused}
        canvasRef={wb.canvasRef}
        isVideoRecording={wb.isVideoRecording}
        recordingDurationSec={wb.recordingDurationSec}
        onToggleVideoRecording={() => void wb.handleToggleVideoRecording()}
        onNavigate={(url) => void wb.handleNavigate(url)}
        onBrowserAction={(act) => void wb.handleBrowserAction(act)}
        onCreateTab={(url) => void wb.handleCreateTab(url)}
        onActivateTab={(id) => void wb.handleActivateTab(id)}
        onCloseTab={(id) => void wb.handleCloseTab(id)}
        onToggleMacroRecord={() => void wb.handleToggleMacroRecord()}
        onSaveSession={() => void wb.handleSaveCurrentSession()}
        onChangeViewport={wb.handleChangeViewport}
        onApplyDeviceProfile={wb.handleApplyDeviceProfile}
        onSaveCustomDevicePreset={wb.handleSaveCustomDevicePreset}
        onDeleteCustomDevicePreset={wb.handleDeleteCustomDevicePreset}
        onChangeThrottling={(t) => void wb.handleChangeThrottling(t)}
        sendMouse={wb.sendMouse}
        sendKey={wb.sendKey}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      <TopBar
        activeTab={wb.activeTab}
        onSelectTab={wb.setActiveTab}
        isVideoRecording={wb.isVideoRecording}
        recordingDurationSec={wb.recordingDurationSec}
        onToggleVideoRecording={() => void wb.handleToggleVideoRecording()}
      />

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <SidebarNav
          activeTab={wb.activeTab}
          onSelectTab={wb.setActiveTab}
          profiles={wb.workspace.profiles}
          activeProfile={wb.activeProfile}
          onActivateProfile={(id) => void wb.handleActivateProfile(id)}
          proxyPort={wb.proxyPort}
          vault={wb.vault}
          darkMode={wb.darkMode}
          onToggleDarkMode={() => wb.setDarkMode((d) => !d)}
          onToggleOfflineMode={() =>
            void wb
              .handleSaveProfile({ ...wb.activeProfile, offlineMode: !wb.activeProfile.offlineMode })
              .then(() =>
                wb.showToast(
                  !wb.activeProfile.offlineMode
                    ? 'Offline Mode enabled in Chromium & IndexedDB cache.'
                    : 'Online Mode restored.',
                ),
              )
              .catch((err) => wb.showToast(err instanceof Error ? err.message : 'Failed to toggle offline mode'))
          }
          networkCount={wb.networkLogs.length}
          consoleCount={wb.consoleLogs.length + wb.terminal.entries.filter((e) => e.kind === 'input').length}
          mockRulesCount={wb.mockRules.filter((r) => r.enabled).length}
          graphqlCount={wb.graphqlOperations.length}
          wsFramesCount={wb.wsFrames.length}
          oauthTokensCount={wb.oauthTokens.length}
          securityFindingsCount={wb.securityFindingsCount}
          fuzzAnomaliesCount={wb.activeFuzzRun?.anomalies || 0}
          scrapeCount={
            wb.scrapedNetwork.length +
            wb.storageChanges.length +
            wb.messagingRecords.length +
            wb.scrapedAssets.length
          }
          scriptEventsCount={wb.scriptEvents.length}
          extensionsCount={wb.extensions.filter((e) => e.enabled).length}
          loadTestCount={wb.loadTestHistory.length}
          recordingsCount={wb.workspace.recordings.length}
        />

        <main className="flex-1 p-4 overflow-auto space-y-4 bg-[var(--bg-canvas)]">
          {wb.toastMsg && (
            <div
              role="status"
              className="px-4 py-2.5 border-2 border-[var(--accent)] bg-[var(--surface)] font-mono text-xs font-medium text-[var(--ink)]"
            >
              {wb.toastMsg}
            </div>
          )}

          {wb.activeTab === 'browser' ? (
            <div className="space-y-4">
              <BrowserViewport
                profile={wb.activeProfile}
                customDevicePresets={wb.customDevicePresets}
                browserStatus={wb.browserStatus}
                latestFrame={wb.latestFrame}
                challengePaused={wb.challengePaused}
                canvasRef={wb.canvasRef}
                onNavigate={(url) => void wb.handleNavigate(url)}
                onBrowserAction={(act) => void wb.handleBrowserAction(act)}
                onCreateTab={(url) => void wb.handleCreateTab(url)}
                onActivateTab={(id) => void wb.handleActivateTab(id)}
                onCloseTab={(id) => void wb.handleCloseTab(id)}
                onToggleMacroRecord={() => void wb.handleToggleMacroRecord()}
                onSaveSession={() => void wb.handleSaveCurrentSession()}
                onChangeViewport={wb.handleChangeViewport}
                onApplyDeviceProfile={wb.handleApplyDeviceProfile}
                onSaveCustomDevicePreset={wb.handleSaveCustomDevicePreset}
                onDeleteCustomDevicePreset={wb.handleDeleteCustomDevicePreset}
                onChangeThrottling={(t) => void wb.handleChangeThrottling(t)}
                sendMouse={wb.sendMouse}
                sendKey={wb.sendKey}
              />

              <InspectorPanel
                networkLogs={wb.networkLogs}
                graphqlOperations={wb.graphqlOperations}
                wsFrames={wb.wsFrames}
                wsConnections={wb.wsConnections}
                consoleLogs={wb.consoleLogs}
                terminal={wb.terminal}
                currentUrl={wb.browserStatus.currentUrl}
                browserRunning={wb.browserStatus.running}
                cookies={wb.cookies}
                proxyPort={wb.proxyPort}
                upstreamLabel={
                  wb.activeProfile.upstreamProxy.enabled
                    ? `Upstream ${wb.activeProfile.upstreamProxy.protocol || 'http'}://${wb.activeProfile.upstreamProxy.host}:${wb.activeProfile.upstreamProxy.port}`
                    : 'Direct Route'
                }
                interceptorConfig={wb.interceptorConfig}
                pendingIntercepts={wb.pendingIntercepts}
                proxyHeaderRules={wb.proxyHeaderRules}
                onSaveProxyHeader={async (rule: Partial<ProxyHeaderRule>) => {
                  const res = await workbenchApi.saveProxyHeader(rule);
                  wb.applyWorkspaceSnapshot(res.workspace);
                  wb.showToast(
                    res.rule.enabled
                      ? `Persistent header "${res.rule.name}" active for ${res.rule.scope === 'all' ? 'all proxy requests' : res.rule.domainPattern}.`
                      : `Paused persistent header "${res.rule.name}".`,
                  );
                }}
                onDeleteProxyHeader={async (id: string) => {
                  const res = await workbenchApi.deleteProxyHeader(id);
                  wb.applyWorkspaceSnapshot(res.workspace);
                  wb.showToast('Deleted persistent proxy header rule.');
                }}
                onBulkProxyHeaders={async (action: 'enable-all' | 'disable-all' | 'clear') => {
                  const res = await workbenchApi.bulkProxyHeaders(action);
                  wb.applyWorkspaceSnapshot(res.workspace);
                  wb.showToast(
                    action === 'clear'
                      ? 'Cleared all persistent proxy header rules.'
                      : action === 'enable-all'
                        ? 'Enabled all persistent proxy header rules.'
                        : 'Paused all persistent proxy header rules.',
                  );
                }}
                onVerifyProxyHeaders={() => {
                  void wb.handleNavigate('/sandbox/privacy-probe');
                  wb.showToast(
                    'Navigated to Privacy & Header Echo Probe — inspect Network tab to verify injected headers.',
                  );
                }}
                onUpdateInterceptorConfig={async (cfg: RequestInterceptorConfig) => {
                  const prevEnabled = wb.interceptorConfig.enabled;
                  const res = await workbenchApi.updateInterceptorConfig(cfg);
                  wb.applyWorkspaceSnapshot(res.workspace);
                  wb.setPendingIntercepts(res.pendingIntercepts || []);
                  if (cfg.enabled !== prevEnabled) {
                    wb.showToast(
                      cfg.enabled
                        ? 'Request Interceptor enabled — matching requests will pause for inspection.'
                        : 'Request Interceptor disabled — queued requests forwarded.',
                    );
                  }
                }}
                onResolveIntercept={async (requestId: string, resolution: InterceptorResolution) => {
                  const res = await workbenchApi.resolveIntercept(requestId, resolution);
                  wb.setPendingIntercepts(res.pendingIntercepts || []);
                }}
                onForwardAllIntercepts={async () => {
                  const res = await workbenchApi.forwardAllIntercepts();
                  wb.setPendingIntercepts(res.pendingIntercepts || []);
                  wb.showToast(`Forwarded ${res.forwarded} paused request(s).`);
                }}
                onDropAllIntercepts={async () => {
                  const res = await workbenchApi.dropAllIntercepts();
                  wb.setPendingIntercepts(res.pendingIntercepts || []);
                  wb.showToast(`Dropped ${res.dropped} paused request(s).`);
                }}
                onExportHar={() => wb.handleDownloadHar(true)}
                onExportPostman={wb.handleDownloadPostman}
                onExportShellScript={wb.handleDownloadShellScript}
                onClearWsFrames={() => void wb.handleClearWsFrames()}
                onOpenSandboxLab={() => {
                  wb.setActiveTab('browser');
                  void wb.handleNavigate('/sandbox/lab');
                }}
                onNotify={wb.showToast}
                onRefreshCookies={() => void wb.refreshCookies()}
                onAddCookie={async (cookie) => {
                  const res = await workbenchApi.addCookie(cookie);
                  wb.setCookies(res.cookies);
                  wb.showToast(`Set cookie ${cookie.name}.`);
                }}
                onDeleteCookie={async (name, domain, path) => {
                  const res = await workbenchApi.deleteCookie(name, domain, path);
                  wb.setCookies(res.cookies);
                }}
                onClearCookies={async () => {
                  const res = await workbenchApi.clearCookies();
                  wb.setCookies(res.cookies);
                  wb.showToast('Cleared all Chromium cookies.');
                }}
                onClearLogs={async (target) => {
                  await workbenchApi.clearLogs(target);
                  if (target === 'network') wb.setNetworkLogs([]);
                  if (target === 'console') wb.setConsoleLogs([]);
                }}
              />
            </div>
          ) : (
            <WorkbenchPanelRouter wb={wb} />
          )}
        </main>
      </div>
    </div>
  );
}
