import { useCallback, useRef, useState } from 'react';
import { workbenchApi } from '../services/workbenchApi';
import {
  MAX_TERMINAL_HISTORY,
  TERMINAL_CLI_COMMANDS,
  formatTerminalTranscript,
  maskSensitiveCookieValue,
  parseTerminalInput,
  type TerminalExportFormat,
  type TerminalReportContext,
} from '../shared/consoleTerminal';
import { resolveProfileDeviceMetrics } from '../shared/devices';
import type {
  BrowserProfile,
  ConsoleLogEntry,
  CookieItem,
  NetworkLogEntry,
  TerminalEntry,
  TerminalMode,
} from '../shared/types';
import { triggerClientDownload } from '../utils/apiClient';
import type { BrowserRuntimeStatus } from './useWorkbenchSocket';

const HISTORY_STORAGE_KEY = 'prismqa_terminal_history_v1';
const MAX_TERMINAL_ENTRIES = 400;

function loadStoredHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(-MAX_TERMINAL_HISTORY);
  } catch {
    return [];
  }
}

function saveStoredHistory(items: string[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(-MAX_TERMINAL_HISTORY)));
  } catch {
    // Ignore quota errors
  }
}

export interface ConsoleTerminalControllerDeps {
  activeProfile: BrowserProfile;
  profiles: BrowserProfile[];
  browserStatus: BrowserRuntimeStatus;
  proxyPort: number;
  networkLogs: NetworkLogEntry[];
  consoleLogs: ConsoleLogEntry[];
  cookies: CookieItem[];
  onNavigate: (url: string) => Promise<void>;
  onBrowserAction: (action: 'back' | 'forward' | 'reload' | 'restart') => Promise<void>;
  onCreateTab: (url?: string) => Promise<void>;
  onActivateTab: (tabId: string) => Promise<void>;
  onCloseTab: (tabId: string) => Promise<void>;
  onRefreshCookies: () => Promise<void>;
  onClearCookies: () => Promise<void>;
  onClearConsoleLogs: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export interface ConsoleTerminalController {
  entries: TerminalEntry[];
  history: string[];
  isExecuting: boolean;
  executeInput: (rawInput: string, mode: TerminalMode) => Promise<void>;
  clearAll: () => Promise<void>;
  exportTranscript: (
    format: TerminalExportFormat,
    mergedEntries: TerminalEntry[],
    filterContext?: Pick<TerminalReportContext, 'filter' | 'searchQuery'>,
  ) => void;
}

export function useConsoleTerminal(deps: ConsoleTerminalControllerDeps): ConsoleTerminalController {
  const [entries, setEntries] = useState<TerminalEntry[]>([]);
  const [history, setHistory] = useState<string[]>(() => loadStoredHistory());
  const [isExecuting, setIsExecuting] = useState(false);
  const seqRef = useRef(0);
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const pushEntry = useCallback(
    (entry: Omit<TerminalEntry, 'id' | 'timestamp'> & { timestamp?: string }) => {
      const next: TerminalEntry = {
        ...entry,
        id: `term-${Date.now()}-${++seqRef.current}`,
        timestamp: entry.timestamp || new Date().toISOString(),
      };
      setEntries((prev) => [...prev, next].slice(-MAX_TERMINAL_ENTRIES));
      return next;
    },
    [],
  );

  const exportTranscript = useCallback(
    (
      format: TerminalExportFormat,
      mergedEntries: TerminalEntry[],
      filterContext?: Pick<TerminalReportContext, 'filter' | 'searchQuery'>,
    ) => {
      const ctx = depsRef.current;
      const metrics = resolveProfileDeviceMetrics(ctx.activeProfile);
      const reportContext: TerminalReportContext = {
        activeUrl: ctx.browserStatus.currentUrl || 'about:blank',
        profileName: ctx.activeProfile.name,
        profileId: ctx.activeProfile.id,
        environment: ctx.activeProfile.environment,
        viewport: `${metrics.width}x${metrics.height}`,
        dpr: metrics.deviceScaleFactor,
        proxyPort: ctx.proxyPort || undefined,
        ...(filterContext?.filter ? { filter: filterContext.filter } : {}),
        ...(filterContext?.searchQuery ? { searchQuery: filterContext.searchQuery } : {}),
      };

      const content = formatTerminalTranscript(mergedEntries, format, reportContext);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const ext = format === 'json' ? 'json' : format === 'csv' ? 'csv' : 'txt';
      const mime =
        format === 'json'
          ? 'application/json;charset=utf-8'
          : format === 'csv'
            ? 'text/csv;charset=utf-8'
            : 'text/plain;charset=utf-8';
      triggerClientDownload(content, `prismqa-console-report-${stamp}.${ext}`, mime);
      ctx.onNotify(`Exported ${mergedEntries.length} console log entries as ${ext.toUpperCase()} debugging report.`);
    },
    [],
  );

  const clearAll = useCallback(async () => {
    setEntries([]);
    try {
      await depsRef.current.onClearConsoleLogs();
    } catch {
      // Local terminal still clears cleanly
    }
  }, []);

  const runCliCommand = useCallback(
    async (command: string, args: string[], rawArgs: string) => {
      const ctx = depsRef.current;

      switch (command) {
        case 'help': {
          const lines = [
            'PrismQA Workbench CLI Commands (prefix with : in JS REPL mode):',
            ...TERMINAL_CLI_COMMANDS.map((c) => `  ${c.usage.padEnd(36)} ${c.description}`),
            '',
            'Shortcuts: Enter = run · Shift+Enter = newline · Up/Down = history · Tab = autocomplete · Ctrl+L = clear',
          ];
          pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: lines.join('\n'), meta: 'help' });
          return;
        }

        case 'clear': {
          await clearAll();
          return;
        }

        case 'status': {
          const metrics = resolveProfileDeviceMetrics(ctx.activeProfile);
          const upstream = ctx.activeProfile.upstreamProxy.enabled
            ? `${ctx.activeProfile.upstreamProxy.protocol || 'http'}://${ctx.activeProfile.upstreamProxy.host}:${ctx.activeProfile.upstreamProxy.port}`
            : 'Direct Route';
          const lines = [
            `Chromium Engine : ${ctx.browserStatus.running ? 'Running' : 'Starting / Idle'}`,
            `Active URL      : ${ctx.browserStatus.currentUrl || 'about:blank'}`,
            `Open Tabs       : ${(ctx.browserStatus.tabs || []).length}`,
            `Active Profile  : ${ctx.activeProfile.name} (${ctx.activeProfile.environment})`,
            `Viewport / DPR  : ${metrics.width}×${metrics.height} @${metrics.deviceScaleFactor}x (${metrics.isMobile ? 'Mobile' : 'Desktop'}${metrics.hasTouch ? ', Touch' : ''})`,
            `Proxy Gateway   : 127.0.0.1:${ctx.proxyPort || '—'} -> ${upstream}`,
            `Buffers         : ${ctx.networkLogs.length} HTTP · ${ctx.consoleLogs.length} console · ${ctx.cookies.length} cookies`,
          ];
          pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: lines.join('\n'), meta: 'status' });
          return;
        }

        case 'goto': {
          const target = args[0] || rawArgs.trim();
          if (!target) {
            pushEntry({
              kind: 'error',
              level: 'error',
              source: 'terminal',
              text: 'Usage: :goto <url>  (e.g. :goto /sandbox/privacy-probe or :goto https://example.com)',
            });
            return;
          }
          await ctx.onNavigate(target);
          pushEntry({
            kind: 'cli',
            level: 'info',
            source: 'terminal',
            text: `Navigated active Chromium tab to ${target}`,
            meta: 'navigate',
          });
          return;
        }

        case 'reload':
        case 'back':
        case 'forward':
        case 'restart': {
          await ctx.onBrowserAction(command);
          pushEntry({
            kind: 'cli',
            level: 'info',
            source: 'terminal',
            text: `Executed browser action: ${command}`,
            meta: 'browser',
          });
          return;
        }

        case 'tabs': {
          const tabs = ctx.browserStatus.tabs || [];
          if (tabs.length === 0) {
            pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: 'No open browser tabs reported yet.' });
            return;
          }
          const lines = tabs.map(
            (t, idx) => `${t.active ? '*' : ' '} [${idx + 1}] ${t.id}  ${t.title || 'Untitled'}  (${t.url})`,
          );
          pushEntry({
            kind: 'cli',
            level: 'info',
            source: 'terminal',
            text: lines.join('\n'),
            meta: `${tabs.length} tab(s)`,
          });
          return;
        }

        case 'tab': {
          const sub = (args[0] || '').toLowerCase();
          if (sub === 'new' || sub === 'open') {
            const url = args[1] || '/sandbox/shop';
            await ctx.onCreateTab(url);
            pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: `Opened new tab: ${url}`, meta: 'tab' });
            return;
          }
          if (sub === 'switch' || sub === 'activate' || sub === 'close') {
            const ref = args[1];
            if (!ref) {
              pushEntry({ kind: 'error', level: 'error', source: 'terminal', text: `Usage: :tab ${sub} <tab-index|tab-id>` });
              return;
            }
            const openTabs = ctx.browserStatus.tabs || [];
            const idxNum = Number(ref);
            const target =
              Number.isInteger(idxNum) && idxNum >= 1 && idxNum <= openTabs.length
                ? openTabs[idxNum - 1]
                : openTabs.find((t) => t.id === ref);
            if (!target) {
              pushEntry({ kind: 'error', level: 'error', source: 'terminal', text: `Tab "${ref}" not found. Run :tabs to list open tabs.` });
              return;
            }
            if (sub === 'close') {
              await ctx.onCloseTab(target.id);
              pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: `Closed tab ${target.id} (${target.url})`, meta: 'tab' });
            } else {
              await ctx.onActivateTab(target.id);
              pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: `Switched to tab ${target.id} (${target.url})`, meta: 'tab' });
            }
            return;
          }
          pushEntry({
            kind: 'error',
            level: 'error',
            source: 'terminal',
            text: 'Usage: :tab new [url] | :tab switch <index|id> | :tab close <index|id>',
          });
          return;
        }

        case 'cookies': {
          if (args[0] === 'clear') {
            await ctx.onClearCookies();
            pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: 'Cleared all cookies in active Chromium profile.', meta: 'cookies' });
            return;
          }
          const reveal = args.includes('--reveal');
          const res = await workbenchApi.fetchCookies();
          await ctx.onRefreshCookies();
          const list = res.cookies || [];
          if (list.length === 0) {
            pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: 'No cookies stored in the active Chromium profile.', meta: '0 cookies' });
            return;
          }
          const lines = list.map((c) => {
            const flags = [c.httpOnly ? 'HttpOnly' : '', c.secure ? 'Secure' : '', c.sameSite || 'Lax']
              .filter(Boolean)
              .join(',');
            const val = maskSensitiveCookieValue(c.name, c.value, reveal, Boolean(c.httpOnly));
            return `  ${c.name}=${val}  (${c.domain}${c.path} · ${flags})`;
          });
          if (!reveal) {
            lines.push('  Note: Sensitive cookie values are masked. Pass ":cookies --reveal" only when intentionally inspecting.');
          }
          pushEntry({
            kind: 'cli',
            level: 'info',
            source: 'terminal',
            text: lines.join('\n'),
            meta: `${list.length} cookie(s)`,
          });
          return;
        }

        case 'network': {
          const limit = Math.min(50, Math.max(1, Number(args[0]) || 10));
          const recent = ctx.networkLogs.slice(0, limit);
          if (recent.length === 0) {
            pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: 'No HTTP/HTTPS requests captured yet.', meta: 'network' });
            return;
          }
          const lines = recent.map(
            (r) =>
              `  ${String(r.status).padStart(3)} ${r.method.padEnd(7)} ${r.host}${r.path}  (${r.durationMs}ms · ${r.sizeBytes}B · ${r.route})`,
          );
          pushEntry({
            kind: 'cli',
            level: 'info',
            source: 'terminal',
            text: lines.join('\n'),
            meta: `${recent.length} of ${ctx.networkLogs.length} req`,
          });
          return;
        }

        case 'storage': {
          const res = await workbenchApi.collectStorageSnapshot();
          const snap = res.snapshot;
          const lsKeys = Object.keys(snap.localStorage || {});
          const ssKeys = Object.keys(snap.sessionStorage || {});
          const lines = [
            `Page URL        : ${snap.url}`,
            `localStorage    : ${lsKeys.length} key(s)${lsKeys.length ? ` -> ${lsKeys.slice(0, 12).join(', ')}` : ''}`,
            `sessionStorage  : ${ssKeys.length} key(s)${ssKeys.length ? ` -> ${ssKeys.slice(0, 12).join(', ')}` : ''}`,
            `IndexedDB       : ${(snap.indexedDB || []).length} db(s)${snap.indexedDB?.length ? ` -> ${snap.indexedDB.join(', ')}` : ''}`,
            `Cache Storage   : ${(snap.cacheStorage || []).length} cache(s)${snap.cacheStorage?.length ? ` -> ${snap.cacheStorage.join(', ')}` : ''}`,
            `Service Workers : ${(snap.serviceWorkers || []).length} worker(s)`,
          ];
          pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: lines.join('\n'), meta: 'storage' });
          return;
        }

        case 'profile': {
          const p = ctx.activeProfile;
          const metrics = resolveProfileDeviceMetrics(p);
          const lines = [
            `Name       : ${p.name} (${p.id})`,
            `Env        : ${p.environment} · Offline: ${p.offlineMode ? 'Yes' : 'No'}`,
            `Viewport   : ${metrics.width}×${metrics.height} @${metrics.deviceScaleFactor}x`,
            `User-Agent : ${p.userAgent}`,
            `WebRTC     : ${p.webrtcMode}`,
            `Platform   : ${p.fingerprint.platform} · Timezone: ${p.fingerprint.timezone}`,
          ];
          pushEntry({ kind: 'cli', level: 'info', source: 'terminal', text: lines.join('\n'), meta: 'profile' });
          return;
        }

        case 'profiles': {
          const lines = ctx.profiles.map((p) => {
            const m = resolveProfileDeviceMetrics(p);
            const marker = p.id === ctx.activeProfile.id ? '*' : ' ';
            return `${marker} ${p.name} [${p.environment}] · ${m.width}×${m.height} @${m.deviceScaleFactor}x`;
          });
          pushEntry({
            kind: 'cli',
            level: 'info',
            source: 'terminal',
            text: lines.join('\n'),
            meta: `${ctx.profiles.length} profile(s)`,
          });
          return;
        }

        case 'export': {
          const rawFmt = (args[0] || 'json').toLowerCase();
          if (rawFmt !== 'json' && rawFmt !== 'csv' && rawFmt !== 'text' && rawFmt !== 'txt') {
            pushEntry({
              kind: 'error',
              level: 'error',
              source: 'terminal',
              text: 'Usage: :export [json|csv|text]',
            });
            return;
          }
          const fmt: TerminalExportFormat = rawFmt === 'txt' ? 'text' : rawFmt;
          setEntries((current) => {
            const logItems: TerminalEntry[] = ctx.consoleLogs.map((log) => ({
              id: log.id,
              timestamp: log.timestamp,
              kind: 'log',
              level: log.level,
              source: log.source,
              text: log.detail ? `${log.message}\n${log.detail}` : log.message,
            }));
            const merged = [...logItems, ...current].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
            exportTranscript(fmt, merged);
            return current;
          });
          pushEntry({
            kind: 'cli',
            level: 'info',
            source: 'terminal',
            text: `Downloaded console debugging report (${fmt.toUpperCase()}).`,
            meta: `export ${fmt}`,
          });
          return;
        }

        case 'eval': {
          pushEntry({ kind: 'error', level: 'error', source: 'terminal', text: 'Usage: :eval <javascript expression>' });
          return;
        }

        default: {
          pushEntry({
            kind: 'error',
            level: 'error',
            source: 'terminal',
            text: `Unknown command ":${command}". Run :help to see available PrismQA CLI commands, or switch to JS REPL mode.`,
          });
        }
      }
    },
    [clearAll, exportTranscript, pushEntry],
  );

  const executeInput = useCallback(
    async (rawInput: string, mode: TerminalMode) => {
      const parsed = parseTerminalInput(rawInput, mode);
      if (parsed.kind === 'empty') return;

      const trimmed = rawInput.trim();
      setHistory((prev) => {
        const next = prev[prev.length - 1] === trimmed ? prev : [...prev, trimmed].slice(-MAX_TERMINAL_HISTORY);
        saveStoredHistory(next);
        return next;
      });

      if (parsed.kind === 'cli' && parsed.command === 'clear') {
        await clearAll();
        return;
      }

      pushEntry({
        kind: 'input',
        level: 'info',
        source: 'terminal',
        text: trimmed,
        meta: parsed.kind === 'cli' ? 'CLI' : 'JS',
      });

      setIsExecuting(true);
      try {
        if (parsed.kind === 'cli') {
          await runCliCommand(parsed.command, parsed.args, parsed.rawArgs);
        } else {
          const { result } = await workbenchApi.evalConsole(parsed.expression, { awaitPromise: true });
          if (result.ok) {
            pushEntry({
              kind: 'result',
              level: 'info',
              source: 'terminal',
              text: result.output,
              resultType: result.resultType,
              durationMs: result.durationMs,
              meta: `${result.resultType} · ${result.durationMs}ms`,
            });
          } else {
            pushEntry({
              kind: 'error',
              level: 'error',
              source: 'terminal',
              text: result.output || result.error || 'Evaluation failed',
              resultType: 'error',
              durationMs: result.durationMs,
              meta: `error · ${result.durationMs}ms`,
            });
          }
        }
      } catch (err) {
        pushEntry({
          kind: 'error',
          level: 'error',
          source: 'terminal',
          text: err instanceof Error ? err.message : 'Command execution failed.',
          meta: 'error',
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [clearAll, pushEntry, runCliCommand],
  );

  return {
    entries,
    history,
    isExecuting,
    executeInput,
    clearAll,
    exportTranscript,
  };
}
