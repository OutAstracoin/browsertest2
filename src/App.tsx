import { useMemo } from 'react';
import { BrowserViewport } from './components/BrowserViewport';
import { InspectorPanel } from './components/InspectorPanel';
import { PopoutViewportShell } from './components/PopoutViewportShell';
import { SidebarNav } from './components/SidebarNav';
import { TopBar } from './components/TopBar';
import { VaultLockScreen } from './components/VaultLockScreen';
import { WorkbenchPanelRouter } from './components/WorkbenchPanelRouter';
import { useInspectorActions } from './hooks/useInspectorActions';
import { useWorkbenchState } from './hooks/useWorkbenchState';
import { workbenchApi } from './services/workbenchApi';
import { toggleOfflineThrottling } from './shared/throttling';

export default function App() {
  const isPopout = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('popout') === '1';
  }, []);

  const wb = useWorkbenchState();
  const inspectorActions = useInspectorActions(wb);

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
          onToggleOfflineMode={() => void wb.handleChangeThrottling(toggleOfflineThrottling(wb.activeProfile))}
          networkCount={wb.networkLogs.length}
          consoleCount={wb.consoleLogs.length + wb.terminal.entries.filter((e) => e.kind === 'input').length}
          matchReplaceCount={wb.matchReplaceRules.filter((r) => r.enabled).length}
          bchecksCount={wb.bcheckScripts.filter((s) => s.enabled).length}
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
                onSaveProxyHeader={inspectorActions.onSaveProxyHeader}
                onDeleteProxyHeader={inspectorActions.onDeleteProxyHeader}
                onBulkProxyHeaders={inspectorActions.onBulkProxyHeaders}
                onVerifyProxyHeaders={inspectorActions.onVerifyProxyHeaders}
                onUpdateInterceptorConfig={inspectorActions.onUpdateInterceptorConfig}
                onResolveIntercept={inspectorActions.onResolveIntercept}
                onForwardAllIntercepts={inspectorActions.onForwardAllIntercepts}
                onDropAllIntercepts={inspectorActions.onDropAllIntercepts}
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
                onAddCookie={inspectorActions.onAddCookie}
                onDeleteCookie={inspectorActions.onDeleteCookie}
                onClearCookies={inspectorActions.onClearCookies}
                onClearLogs={inspectorActions.onClearLogs}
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
