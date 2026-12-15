import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BrowserTabInfo,
  ConsoleLogEntry,
  FuzzRunSummary,
  InterceptedRequest,
  LoadTestRunSummary,
  MacroStep,
  MessagingRecord,
  NetworkLogEntry,
  ScrapedAssetRecord,
  ScrapedNetworkRecord,
  ScriptCompilationEvent,
  StorageChangeRecord,
  VaultStateSummary,
  WebSocketConnectionInfo,
  WebSocketFrameEntry,
  WorkspaceSnapshot,
} from '../shared/types';

export interface BrowserRuntimeStatus {
  running: boolean;
  currentUrl: string;
  profileId: string;
  isMacroRecording: boolean;
  isAutomationRunning: boolean;
  challengePaused: boolean;
  activeTabId?: string;
  tabs?: BrowserTabInfo[];
}

export interface ScreencastFrame {
  data: string;
  width: number;
  height: number;
}

interface UseWorkbenchSocketOptions {
  onInit: (data: {
    vault: VaultStateSummary;
    proxyPort: number;
    browser: BrowserRuntimeStatus;
    workspace: WorkspaceSnapshot | null;
    networkLogs: NetworkLogEntry[];
    consoleLogs: ConsoleLogEntry[];
    scrapedNetwork?: ScrapedNetworkRecord[];
    storageChanges?: StorageChangeRecord[];
    messagingRecords?: MessagingRecord[];
    scriptEvents?: ScriptCompilationEvent[];
    scrapedAssets?: ScrapedAssetRecord[];
    wsFrames?: WebSocketFrameEntry[];
    wsConnections?: WebSocketConnectionInfo[];
    activeLoadTest?: LoadTestRunSummary | null;
    activeFuzzRun?: FuzzRunSummary | null;
    pendingIntercepts?: InterceptedRequest[];
  }) => void;
  onStateSync: (data: {
    vault: VaultStateSummary;
    proxyPort: number;
    browser: BrowserRuntimeStatus;
    workspace: WorkspaceSnapshot | null;
    pendingIntercepts?: InterceptedRequest[];
  }) => void;
  onFrame: (frame: ScreencastFrame) => void;
  onNavigated: (url: string) => void;
  onTabs: (data: { activeTabId: string; tabs: BrowserTabInfo[] }) => void;
  onNetwork: (entry: NetworkLogEntry) => void;
  onConsole: (entry: ConsoleLogEntry) => void;
  onScrapeNetwork: (entry: ScrapedNetworkRecord) => void;
  onScrapeStorage: (entry: StorageChangeRecord) => void;
  onScrapeMessaging: (entry: MessagingRecord) => void;
  onScrapeAsset?: (entry: ScrapedAssetRecord) => void;
  onScriptEvent: (entry: ScriptCompilationEvent) => void;
  onWsFrame: (frame: WebSocketFrameEntry) => void;
  onWsConnection: (conn: WebSocketConnectionInfo) => void;
  onLoadTestProgress: (summary: LoadTestRunSummary) => void;
  onFuzzProgress?: (summary: FuzzRunSummary) => void;
  onInterceptsChanged: (items: InterceptedRequest[]) => void;
  onMacroRecorded: (step: MacroStep) => void;
  onAutomationStep: (status: { stepId: string; status: string; description: string }) => void;
  onChallengePaused: (info: { selector: string; url: string }) => void;
  onChallengeResumed: () => void;
}

export function useWorkbenchSocket(options: UseWorkbenchSocketOptions) {
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | undefined;

    function connect() {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!closed) setConnected(true);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // Ignore close errors
        }
      };

      ws.onmessage = (evt) => {
        if (closed) return;
        try {
          const msg = JSON.parse(evt.data as string) as { type: string; payload: unknown };
          switch (msg.type) {
            case 'init':
              callbacksRef.current.onInit(msg.payload as Parameters<UseWorkbenchSocketOptions['onInit']>[0]);
              break;
            case 'state-sync':
              callbacksRef.current.onStateSync(msg.payload as Parameters<UseWorkbenchSocketOptions['onStateSync']>[0]);
              break;
            case 'frame':
              callbacksRef.current.onFrame(msg.payload as ScreencastFrame);
              break;
            case 'navigated':
              callbacksRef.current.onNavigated((msg.payload as { url: string }).url);
              break;
            case 'tabs':
              callbacksRef.current.onTabs(msg.payload as { activeTabId: string; tabs: BrowserTabInfo[] });
              break;
            case 'network':
              callbacksRef.current.onNetwork(msg.payload as NetworkLogEntry);
              break;
            case 'console':
              callbacksRef.current.onConsole(msg.payload as ConsoleLogEntry);
              break;
            case 'scrape-network':
              callbacksRef.current.onScrapeNetwork(msg.payload as ScrapedNetworkRecord);
              break;
            case 'scrape-storage':
              callbacksRef.current.onScrapeStorage(msg.payload as StorageChangeRecord);
              break;
            case 'scrape-messaging':
              callbacksRef.current.onScrapeMessaging(msg.payload as MessagingRecord);
              break;
            case 'scrape-asset':
              callbacksRef.current.onScrapeAsset?.(msg.payload as ScrapedAssetRecord);
              break;
            case 'script-event':
              callbacksRef.current.onScriptEvent(msg.payload as ScriptCompilationEvent);
              break;
            case 'ws-frame':
              callbacksRef.current.onWsFrame(msg.payload as WebSocketFrameEntry);
              break;
            case 'ws-connection':
              callbacksRef.current.onWsConnection(msg.payload as WebSocketConnectionInfo);
              break;
            case 'load-test-progress':
              callbacksRef.current.onLoadTestProgress(msg.payload as LoadTestRunSummary);
              break;
            case 'fuzz-progress':
              callbacksRef.current.onFuzzProgress?.(msg.payload as FuzzRunSummary);
              break;
            case 'intercepts-changed':
              callbacksRef.current.onInterceptsChanged(msg.payload as InterceptedRequest[]);
              break;
            case 'macro-recorded':
              callbacksRef.current.onMacroRecorded(msg.payload as MacroStep);
              break;
            case 'automation-step':
              callbacksRef.current.onAutomationStep(
                msg.payload as { stepId: string; status: string; description: string },
              );
              break;
            case 'challenge-paused':
              callbacksRef.current.onChallengePaused(msg.payload as { selector: string; url: string });
              break;
            case 'challenge-resumed':
              callbacksRef.current.onChallengeResumed();
              break;
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        if (!closed) {
          setConnected(false);
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };
    }

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const sendMouse = useCallback(
    (payload: {
      type: 'mouseMoved' | 'mousePressed' | 'mouseReleased' | 'mouseWheel';
      x: number;
      y: number;
      button?: 'left' | 'right' | 'middle';
      clickCount?: number;
      deltaX?: number;
      deltaY?: number;
    }) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'mouse', payload }));
      }
    },
    [],
  );

  const sendKey = useCallback(
    (payload: { type: 'keyDown' | 'keyUp' | 'char'; key: string; code?: string; text?: string }) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'key', payload }));
      }
    },
    [],
  );

  return { connected, sendMouse, sendKey };
}
