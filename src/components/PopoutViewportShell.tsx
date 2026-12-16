import React from 'react';
import { ArrowLeft, Square, Video } from 'lucide-react';
import type { BrowserRuntimeStatus, ScreencastFrame } from '../hooks/useWorkbenchSocket';
import type { CustomDevicePresetInput } from '../shared/devices';
import type { BrowserProfile, DevicePreset, ThrottlingConfig } from '../shared/types';
import { BrowserViewport } from './BrowserViewport';

interface PopoutViewportShellProps {
  activeProfile: BrowserProfile;
  customDevicePresets: DevicePreset[];
  proxyPort: number;
  browserStatus: BrowserRuntimeStatus;
  latestFrame: ScreencastFrame | null;
  challengePaused: { selector: string; url: string } | null;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  isVideoRecording: boolean;
  recordingDurationSec: number;
  onToggleVideoRecording: () => void;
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

export const PopoutViewportShell: React.FC<PopoutViewportShellProps> = ({
  activeProfile,
  customDevicePresets,
  proxyPort,
  browserStatus,
  latestFrame,
  challengePaused,
  canvasRef,
  isVideoRecording,
  recordingDurationSec,
  onToggleVideoRecording,
  onNavigate,
  onBrowserAction,
  onCreateTab,
  onActivateTab,
  onCloseTab,
  onToggleMacroRecord,
  onSaveSession,
  onChangeViewport,
  onApplyDeviceProfile,
  onSaveCustomDevicePreset,
  onDeleteCustomDevicePreset,
  onChangeThrottling,
  sendMouse,
  sendKey,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink)]">
      <header className="h-12 shrink-0 border-b-2 border-[var(--border-strong)] bg-[var(--surface)] px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <span className="font-brand text-sm font-extrabold uppercase tracking-tight whitespace-nowrap inline-flex items-center gap-2">
            <span className="inline-block w-2 h-2 bg-[var(--accent)] rotate-45" aria-hidden="true" />
            <span>PrismQA Chromium Window</span>
          </span>
          <span className="font-mono text-[11px] text-[var(--ink-muted)] truncate tabular-nums">
            Profile: {activeProfile.name} · Proxy :{proxyPort || '—'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleVideoRecording}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] font-bold uppercase whitespace-nowrap ${
              isVideoRecording ? 'bg-[#b91c1c] text-white' : 'bg-[#ef4444] text-white'
            }`}
          >
            {isVideoRecording ? (
              <>
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Stop ({recordingDurationSec}s)</span>
              </>
            ) : (
              <>
                <Video className="w-3 h-3" aria-hidden="true" />
                <span>Record Session</span>
              </>
            )}
          </button>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] uppercase hover:border-[var(--accent)] whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Workbench</span>
          </a>
        </div>
      </header>

      <main className="flex-1 p-3 flex flex-col min-h-0">
        <BrowserViewport
          isPopout
          profile={activeProfile}
          customDevicePresets={customDevicePresets}
          browserStatus={browserStatus}
          latestFrame={latestFrame}
          challengePaused={challengePaused}
          canvasRef={canvasRef}
          onNavigate={onNavigate}
          onBrowserAction={onBrowserAction}
          onCreateTab={onCreateTab}
          onActivateTab={onActivateTab}
          onCloseTab={onCloseTab}
          onToggleMacroRecord={onToggleMacroRecord}
          onSaveSession={onSaveSession}
          onChangeViewport={onChangeViewport}
          onApplyDeviceProfile={onApplyDeviceProfile}
          onSaveCustomDevicePreset={onSaveCustomDevicePreset}
          onDeleteCustomDevicePreset={onDeleteCustomDevicePreset}
          onChangeThrottling={onChangeThrottling}
          sendMouse={sendMouse}
          sendKey={sendKey}
        />
      </main>
    </div>
  );
};
