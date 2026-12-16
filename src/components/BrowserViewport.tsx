import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  RotateCcw,
  Circle,
  Square,
  Save,
  ShieldAlert,
  Play,
  ExternalLink,
  Plus,
  X,
  AppWindow,
  Smartphone,
} from 'lucide-react';
import { createDefaultThrottling, SANDBOX_TARGETS } from '../shared/defaults';
import {
  resolveProfileDeviceMetrics,
  rotateDeviceViewport,
  summarizeUserAgent,
  type CustomDevicePresetInput,
} from '../shared/devices';
import {
  CPU_THROTTLE_OPTIONS,
  NETWORK_THROTTLE_PRESETS,
  clampCpuThrottleRate,
  getNetworkThrottleDefinition,
  normalizeNetworkThrottlePreset,
} from '../shared/throttling';
import type {
  BrowserProfile,
  BrowserTabInfo,
  CpuThrottleRate,
  DevicePreset,
  NetworkThrottlePreset,
  ThrottlingConfig,
} from '../shared/types';
import type { BrowserRuntimeStatus, ScreencastFrame } from '../hooks/useWorkbenchSocket';
import { DeviceEmulationMenu } from './DeviceEmulationMenu';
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
  const currentThrottling: ThrottlingConfig = {
    cpuRate: clampCpuThrottleRate(profile.throttling?.cpuRate ?? createDefaultThrottling().cpuRate),
    networkPreset: normalizeNetworkThrottlePreset(profile.throttling?.networkPreset, profile.offlineMode),
  };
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
      {/* Chromium Tab Strip */}
      <div className="px-2.5 h-[38px] border-b-2 border-[var(--border-strong)] bg-[var(--surface-deep)] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-end gap-1.5 h-full min-w-0 overflow-x-auto" role="tablist" aria-label="Chromium browser tabs">
          {tabs.map((tab, idx) => (
            <div
              key={tab.id}
              role="tab"
              aria-selected={tab.active}
              className={`group flex items-center gap-2 px-3.5 py-1.5 border-2 border-b-0 font-mono text-[11px] max-w-[200px] shrink-0 transition-colors ${
                tab.active
                  ? 'bg-[var(--surface)] border-[var(--border-strong)] border-t-2 border-t-[var(--accent)] text-[var(--ink)] font-bold'
                  : 'bg-[var(--surface-elevated)]/60 border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-elevated)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onActivateTab(tab.id)}
                className="truncate text-left flex-1 focus-visible:outline-none"
                title={tab.url}
              >
                {tab.title && tab.title !== 'about:blank' ? tab.title : `Tab ${idx + 1}`}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  aria-label={`Close tab ${tab.title || idx + 1}`}
                  className="p-0.5 hover:bg-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => onCreateTab('/sandbox/shop')}
            aria-label="Open new browser tab"
            data-testid="new-browser-tab-btn"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 mb-1 border border-dashed border-[var(--border-strong)] font-mono text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>New Tab</span>
          </button>
        </div>

        {!isPopout && (
          <a
            href="/?popout=1"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="open-new-window-link"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[var(--border)] bg-[var(--surface-elevated)] font-mono text-[10px] uppercase text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)] whitespace-nowrap shrink-0 transition-colors"
          >
            <AppWindow className="w-3 h-3" aria-hidden="true" />
            <span>Open in New Window</span>
          </a>
        )}
      </div>

      {/* Browser Address & Controls Bar */}
      <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onBrowserAction('back')}
            aria-label="Browser Back"
            className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onBrowserAction('forward')}
            aria-label="Browser Forward"
            className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onBrowserAction('reload')}
            aria-label="Reload Page"
            className="px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmitUrl}
          className="flex-1 min-w-[200px] flex items-stretch border border-[var(--border-strong)] bg-[var(--surface-deep)]"
        >
          <label htmlFor="browser-address-bar" className="sr-only">
            Target URL
          </label>
          <input
            id="browser-address-bar"
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Enter https://... or /sandbox/shop"
            className="flex-1 bg-transparent px-3 py-1.5 text-[11px] font-mono text-[var(--ink)] focus:outline-none"
          />
          <button
            type="submit"
            className="px-4 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono font-bold text-[11px] uppercase whitespace-nowrap shrink-0 transition-colors"
          >
            Go
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-stretch">
            <DeviceEmulationMenu
              profile={profile}
              customDevicePresets={customDevicePresets}
              onApplyDeviceProfile={onApplyDeviceProfile}
              onSaveCustomDevicePreset={onSaveCustomDevicePreset}
              onDeleteCustomDevicePreset={onDeleteCustomDevicePreset}
            />
            <button
              type="button"
              data-testid="rotate-viewport-btn"
              onClick={() => {
                const next = rotateDeviceViewport(profile);
                void onApplyDeviceProfile(next, {
                  reload: false,
                  toast: `Rotated viewport to ${next.viewportWidth}×${next.viewportHeight}`,
                });
              }}
              aria-label="Rotate viewport orientation"
              title={`Rotate orientation (${deviceMetrics.width}×${deviceMetrics.height} → ${deviceMetrics.height}×${deviceMetrics.width})`}
              className="px-2 py-1.5 border border-l-0 border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            data-testid="ua-device-drawer-toggle"
            aria-expanded={deviceDrawerTab !== null}
            onClick={() => setDeviceDrawerTab((prev) => (prev ? null : 'ua'))}
            title={`Active User-Agent: ${profile.userAgent}`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors max-w-[190px] ${
              deviceDrawerTab !== null
                ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span className="truncate">UA: {uaSummary}</span>
          </button>

          <label htmlFor="network-throttle-select" className="sr-only">
            Network throttling preset
          </label>
          <select
            id="network-throttle-select"
            data-testid="network-throttle-select"
            value={currentThrottling.networkPreset}
            onChange={(e) =>
              onChangeThrottling({
                ...currentThrottling,
                networkPreset: e.target.value as NetworkThrottlePreset,
              })
            }
            title={`Network condition: ${currentNetDef.bandwidthSummary}`}
            className={`border px-2.5 py-1.5 font-mono text-[11px] rounded-none shrink-0 ${
              currentThrottling.networkPreset !== 'none'
                ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)]'
            }`}
          >
            {NETWORK_THROTTLE_PRESETS.map((n) => (
              <option key={n.id} value={n.id}>
                Net: {n.shortLabel}
              </option>
            ))}
          </select>

          <label htmlFor="cpu-throttle-select" className="sr-only">
            CPU slowdown multiplier
          </label>
          <select
            id="cpu-throttle-select"
            data-testid="cpu-throttle-select"
            value={String(currentThrottling.cpuRate)}
            onChange={(e) =>
              onChangeThrottling({
                ...currentThrottling,
                cpuRate: clampCpuThrottleRate(Number(e.target.value)) as CpuThrottleRate,
              })
            }
            className={`border px-2.5 py-1.5 font-mono text-[11px] rounded-none shrink-0 ${
              currentThrottling.cpuRate > 1
                ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)]'
            }`}
          >
            {CPU_THROTTLE_OPTIONS.map((c) => (
              <option key={c.rate} value={String(c.rate)}>
                {c.shortLabel}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleMacroRecord}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 border font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors ${
              browserStatus.isMacroRecording
                ? 'border-red-500 bg-red-600 text-white font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)]'
            }`}
          >
            {browserStatus.isMacroRecording ? (
              <>
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Stop Macro</span>
              </>
            ) : (
              <>
                <Circle className="w-2.5 h-2.5 text-[#ef4444] fill-[#ef4444]" aria-hidden="true" />
                <span>Record Macro</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onSaveSession}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Save Session</span>
          </button>
        </div>
      </div>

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
