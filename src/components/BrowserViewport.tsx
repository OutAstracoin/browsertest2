import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Play, ShieldAlert } from 'lucide-react';
import { SANDBOX_TARGETS } from '../shared/defaults';
import {
  resolveProfileDeviceMetrics,
  summarizeUserAgent,
  type CustomDevicePresetInput,
} from '../shared/devices';
import { getNetworkThrottleDefinition, resolveProfileThrottling } from '../shared/throttling';
import type {
  BrowserProfile,
  BrowserRuntimeStatus,
  BrowserTabInfo,
  DevicePreset,
  ScreencastFrame,
  ThrottlingConfig,
} from '../shared/types';
import { BrowserAddressToolbar } from './BrowserAddressToolbar';
import { BrowserTabStrip } from './BrowserTabStrip';
import { DeviceUserAgentDrawer } from './DeviceUserAgentDrawer';

interface BrowserViewportProps {
  profile: BrowserProfile;
  customDevicePresets: DevicePreset[];
  browserStatus: BrowserRuntimeStatus;
  latestFrame: ScreencastFrame | null;
  challengePaused: { selector: string; url: string } | null;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  isPopout?: boolean;
  onNavigate: (url: string) => void;
  onBrowserAction: (action: 'back' | 'forward' | 'reload' | 'restart' | 'resume-challenge' | 'stop-automation') => void;
  onCreateTab: (url?: string) => void;
  onActivateTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onToggleMacroRecord: () => void;
  onSaveSession: () => void;
  onChangeViewport: (width: number, height: number) => void;
  onApplyDeviceProfile: (updated: BrowserProfile, options?: { reload?: boolean; toast?: string }) => Promise<void>;
  onSaveCustomDevicePreset: (input: CustomDevicePresetInput) => Promise<DevicePreset>;
  onDeleteCustomDevicePreset: (id: string) => Promise<void>;
  onChangeThrottling: (throttling: ThrottlingConfig) => void;
  sendMouse: (payload: {
    type: 'mouseMoved' | 'mousePressed' | 'mouseReleased' | 'mouseWheel';
    x: number;
    y: number;
    button?: 'left' | 'right' | 'middle';
    clickCount?: number;
    deltaX?: number;
    deltaY?: number;
  }) => void;
  sendKey: (payload: { type: 'keyDown' | 'keyUp' | 'char'; key: string; code?: string; text?: string }) => void;
}

export const BrowserViewport: React.FC<BrowserViewportProps> = ({
  profile,
  customDevicePresets,
  browserStatus,
  latestFrame,
  challengePaused,
  canvasRef,
  isPopout = false,
  onNavigate,
  onBrowserAction,
  onCreateTab,
  onActivateTab,
  onCloseTab,
  onToggleMacroRecord,
  onSaveSession,
  onChangeViewport: _onChangeViewport,
  onApplyDeviceProfile,
  onSaveCustomDevicePreset,
  onDeleteCustomDevicePreset,
  onChangeThrottling,
  sendMouse,
  sendKey,
}) => {
  const [urlInput, setUrlInput] = useState(browserStatus.currentUrl || '/sandbox/shop');
  const [deviceDrawerTab, setDeviceDrawerTab] = useState<'devices' | 'ua' | null>(null);
  const lastMoveSentRef = useRef(0);

  useEffect(() => {
    if (browserStatus.currentUrl && browserStatus.currentUrl !== 'about:blank') {
      setUrlInput(browserStatus.currentUrl);
    }
  }, [browserStatus.currentUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !latestFrame?.data) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      if (canvas.width !== profile.viewportWidth || canvas.height !== profile.viewportHeight) {
        canvas.width = profile.viewportWidth;
        canvas.height = profile.viewportHeight;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = `data:image/jpeg;base64,${latestFrame.data}`;
  }, [latestFrame, profile.viewportWidth, profile.viewportHeight, canvasRef]);

  const toViewportCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = profile.viewportWidth / Math.max(1, rect.width);
    const scaleY = profile.viewportHeight / Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(profile.viewportWidth, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(profile.viewportHeight, (e.clientY - rect.top) * scaleY)),
    };
  };

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    onNavigate(urlInput);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      sendKey({ type: 'keyDown', key: e.key, code: e.code });
      sendKey({ type: 'char', key: e.key, text: e.key });
    } else {
      sendKey({ type: 'keyDown', key: e.key, code: e.code });
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    sendKey({ type: 'keyUp', key: e.key, code: e.code });
  };

  const deviceMetrics = useMemo(() => resolveProfileDeviceMetrics(profile), [profile]);
  const uaSummary = useMemo(
    () => summarizeUserAgent(profile.userAgent, customDevicePresets),
    [profile.userAgent, customDevicePresets],
  );
  const currentThrottling = resolveProfileThrottling(profile);
  const currentNetDef = getNetworkThrottleDefinition(currentThrottling.networkPreset);
  const tabs: BrowserTabInfo[] =
    browserStatus.tabs && browserStatus.tabs.length > 0
      ? browserStatus.tabs
      : [{ id: 'tab-default', url: browserStatus.currentUrl, title: 'Active Tab', active: true }];

  return (
    <section
      aria-label="Built-in Chromium Browser"
      className="panel-chrome overflow-visible flex flex-col"
    >
      <BrowserTabStrip
        tabs={tabs}
        isPopout={isPopout}
        onActivateTab={onActivateTab}
        onCloseTab={onCloseTab}
        onCreateTab={onCreateTab}
      />

      <BrowserAddressToolbar
        profile={profile}
        customDevicePresets={customDevicePresets}
        urlInput={urlInput}
        deviceMetrics={deviceMetrics}
        uaSummary={uaSummary}
        deviceDrawerOpen={deviceDrawerTab !== null}
        currentThrottling={currentThrottling}
        currentNetBandwidthSummary={currentNetDef.bandwidthSummary}
        isMacroRecording={browserStatus.isMacroRecording}
        onChangeUrlInput={setUrlInput}
        onSubmitUrl={handleSubmitUrl}
        onBrowserAction={(action) => onBrowserAction(action)}
        onApplyDeviceProfile={onApplyDeviceProfile}
        onSaveCustomDevicePreset={onSaveCustomDevicePreset}
        onDeleteCustomDevicePreset={onDeleteCustomDevicePreset}
        onToggleDeviceDrawer={() => setDeviceDrawerTab((prev) => (prev ? null : 'ua'))}
        onChangeThrottling={onChangeThrottling}
        onToggleMacroRecord={onToggleMacroRecord}
        onSaveSession={onSaveSession}
      />

      {/* Collapsible Device Presets & User-Agent Quick Drawer */}
      {deviceDrawerTab !== null && (
        <DeviceUserAgentDrawer
          profile={profile}
          customDevicePresets={customDevicePresets}
          initialTab={deviceDrawerTab}
          onApplyProfile={onApplyDeviceProfile}
          onSaveCustomDevicePreset={onSaveCustomDevicePreset}
          onDeleteCustomDevicePreset={onDeleteCustomDevicePreset}
          onNavigate={(url) => {
            setUrlInput(url);
            onNavigate(url);
          }}
          onClose={() => setDeviceDrawerTab(null)}
        />
      )}

      {/* Sandbox Target Shortcuts */}
      <div className="px-3.5 py-1.5 border-b border-[var(--border)] bg-[var(--sidebar-bg)] flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="font-mono text-[10px] uppercase font-bold text-[var(--ink-faint)] whitespace-nowrap shrink-0">
            Built-in Targets:
          </span>
          {SANDBOX_TARGETS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setUrlInput(t.path);
                onNavigate(t.path);
              }}
              className="inline-flex items-center gap-1 text-[var(--ink-muted)] hover:text-[var(--accent)] whitespace-nowrap shrink-0 font-medium transition-colors"
            >
              <span>{t.label}</span>
              <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
            </button>
          ))}
        </div>
        <div
          data-testid="browser-status-strip"
          title={`Network: ${currentNetDef.bandwidthSummary}`}
          className="font-mono text-[10px] text-[var(--ink-muted)] whitespace-nowrap shrink-0 tabular-nums"
        >
          {deviceMetrics.width}×{deviceMetrics.height} @{deviceMetrics.deviceScaleFactor}x
          {deviceMetrics.hasTouch ? ' · Touch' : ''} · Net: {currentNetDef.shortLabel} · CPU: {currentThrottling.cpuRate}x ·{' '}
          WebRTC: {profile.webrtcMode}
        </div>
      </div>

      {/* Challenge Pause Alert Banner */}
      {challengePaused && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/40 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Automation paused at challenge gate ({challengePaused.selector}). Complete manual verification in the
              viewport below, then resume.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onBrowserAction('resume-challenge')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-[11px] font-bold uppercase whitespace-nowrap"
            >
              <Play className="w-3 h-3 fill-current" aria-hidden="true" />
              <span>Resume Automation</span>
            </button>
            <button
              type="button"
              onClick={() => onBrowserAction('stop-automation')}
              className="px-3 py-1.5 border border-amber-500/50 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-200 whitespace-nowrap"
            >
              Abort
            </button>
          </div>
        </div>
      )}

      {/* Interactive Chromium Screencast Viewport */}
      <div
        className={`blueprint-grid flex items-center justify-center p-3 overflow-auto ${
          isPopout ? 'flex-1 min-h-[540px]' : 'min-h-[360px] max-h-[510px]'
        }`}
      >
        <div className="relative border-2 border-[var(--border-strong)] bg-black shadow-[0_12px_48px_rgba(0,0,0,0.8)]">
          {!latestFrame && (
            <div className="w-[640px] max-w-full h-[360px] flex flex-col items-center justify-center text-slate-400 font-mono text-xs gap-3 p-6 text-center">
              <span>{browserStatus.running ? 'Rendering live Chromium viewport...' : 'Starting Chromium engine...'}</span>
              <button
                type="button"
                onClick={() => onBrowserAction('restart')}
                className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-slate-200 hover:border-[var(--accent)] text-[11px] font-mono uppercase"
              >
                Relaunch Chromium
              </button>
            </div>
          )}
          <canvas
            ref={canvasRef}
            data-testid="chromium-viewport-canvas"
            tabIndex={0}
            aria-label="Interactive Chromium Browser Viewport"
            width={profile.viewportWidth}
            height={profile.viewportHeight}
            style={{
              display: latestFrame ? 'block' : 'none',
              maxWidth: '100%',
              maxHeight: isPopout ? '78vh' : '470px',
              width: 'auto',
              height: 'auto',
              cursor: 'pointer',
            }}
            onMouseMove={(e) => {
              const now = Date.now();
              if (now - lastMoveSentRef.current < 45) return;
              lastMoveSentRef.current = now;
              const { x, y } = toViewportCoords(e);
              sendMouse({ type: 'mouseMoved', x, y });
            }}
            onMouseDown={(e) => {
              e.currentTarget.focus();
              const { x, y } = toViewportCoords(e);
              sendMouse({ type: 'mousePressed', x, y, button: e.button === 2 ? 'right' : 'left', clickCount: 1 });
            }}
            onMouseUp={(e) => {
              const { x, y } = toViewportCoords(e);
              sendMouse({ type: 'mouseReleased', x, y, button: e.button === 2 ? 'right' : 'left', clickCount: 1 });
            }}
            onWheel={(e) => {
              const { x, y } = toViewportCoords(e);
              sendMouse({ type: 'mouseWheel', x, y, deltaX: e.deltaX, deltaY: e.deltaY });
            }}
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
            onContextMenu={(e) => e.preventDefault()}
          />
        </div>
      </div>
    </section>
  );
};
