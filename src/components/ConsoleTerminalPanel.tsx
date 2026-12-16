import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Clock,
  Copy,
  CornerDownLeft,
  FileJson,
  FileSpreadsheet,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { ConsoleTerminalController } from '../hooks/useConsoleTerminal';
import {
  TERMINAL_QUICK_SNIPPETS,
  formatTerminalTranscript,
  getTerminalAutocompleteSuggestions,
} from '../shared/consoleTerminal';
import type { ConsoleLogEntry, TerminalEntry, TerminalMode } from '../shared/types';

interface ConsoleTerminalPanelProps {
  consoleLogs: ConsoleLogEntry[];
  terminal: ConsoleTerminalController;
  currentUrl: string;
  browserRunning: boolean;
  compact?: boolean;
  externalSearch?: string;
  externalLevel?: string;
  onNotify: (msg: string) => void;
}

type TerminalFilter = 'all' | 'repl' | 'info' | 'warn' | 'error';

export const ConsoleTerminalPanel: React.FC<ConsoleTerminalPanelProps> = ({
  consoleLogs,
  terminal,
  currentUrl,
  browserRunning,
  compact = false,
  externalSearch,
  externalLevel,
  onNotify,
}) => {
  const [mode, setMode] = useState<TerminalMode>('js');
  const [filter, setFilter] = useState<TerminalFilter>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [input, setInput] = useState('');
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [draftBeforeHistory, setDraftBeforeHistory] = useState('');
  const [copied, setCopied] = useState(false);

  const outputRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pinnedToBottomRef = useRef(true);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const effectiveSearch = externalSearch !== undefined ? externalSearch : localSearch;

  const mergedEntries = useMemo<TerminalEntry[]>(() => {
    const logItems: TerminalEntry[] = consoleLogs.map((log) => ({
      id: log.id,
      timestamp: log.timestamp,
      kind: 'log',
      level: log.level,
      source: log.source,
      text: log.detail ? `${log.message}\n${log.detail}` : log.message,
    }));

    return [...logItems, ...terminal.entries].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }, [consoleLogs, terminal.entries]);

  const filteredEntries = useMemo(() => {
    const extLevelLower = externalLevel && externalLevel !== 'ALL' ? externalLevel.toLowerCase() : null;
    const q = effectiveSearch.trim().toLowerCase();

    return mergedEntries.filter((entry) => {
      if (extLevelLower && entry.kind === 'log' && entry.level !== extLevelLower) return false;
      if (filter === 'repl' && entry.kind === 'log') return false;
      if (filter === 'info' && entry.level !== 'info') return false;
      if (filter === 'warn' && entry.level !== 'warn') return false;
      if (filter === 'error' && entry.level !== 'error' && entry.kind !== 'error') return false;
      if (!q) return true;
      return (
        entry.text.toLowerCase().includes(q) ||
        entry.source.toLowerCase().includes(q) ||
        (entry.meta ? entry.meta.toLowerCase().includes(q) : false)
      );
    });
  }, [mergedEntries, filter, effectiveSearch, externalLevel]);

  const suggestions = useMemo(() => getTerminalAutocompleteSuggestions(input, mode), [input, mode]);

  useEffect(() => {
    const el = outputRef.current;
    if (!el || !pinnedToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [filteredEntries.length, terminal.isExecuting]);

  const handleScrollOutput = () => {
    const el = outputRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    pinnedToBottomRef.current = distanceFromBottom < 32;
  };

  const submitCurrentInput = async (overrideText?: string, overrideMode?: TerminalMode) => {
    const commandText = overrideText !== undefined ? overrideText : input;
    const targetMode = overrideMode || mode;
    if (!commandText.trim() || terminal.isExecuting) return;

    if (overrideText === undefined) {
      setInput('');
      setHistoryCursor(-1);
      setDraftBeforeHistory('');
    }
    pinnedToBottomRef.current = true;
    await terminal.executeInput(commandText, targetMode);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitCurrentInput();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      void terminal.clearAll();
      return;
    }

    if (e.key === 'Tab' && suggestions.length > 0) {
      e.preventDefault();
      setInput(suggestions[0]);
      return;
    }

    if (e.key === 'ArrowUp' && !input.includes('\n')) {
      const hist = terminal.history;
      if (hist.length === 0) return;
      e.preventDefault();
      if (historyCursor === -1) {
        setDraftBeforeHistory(input);
        const nextIdx = hist.length - 1;
        setHistoryCursor(nextIdx);
        setInput(hist[nextIdx]);
      } else if (historyCursor > 0) {
        const nextIdx = historyCursor - 1;
        setHistoryCursor(nextIdx);
        setInput(hist[nextIdx]);
      }
      return;
    }

    if (e.key === 'ArrowDown' && !input.includes('\n') && historyCursor !== -1) {
      e.preventDefault();
      const hist = terminal.history;
      if (historyCursor < hist.length - 1) {
        const nextIdx = historyCursor + 1;
        setHistoryCursor(nextIdx);
        setInput(hist[nextIdx]);
      } else {
        setHistoryCursor(-1);
        setInput(draftBeforeHistory);
      }
    }
  };

  const handleCopyAll = async () => {
    const text = formatTerminalTranscript(filteredEntries, 'text');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    onNotify('Copied console terminal output to clipboard.');
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  const shortHostUrl = useMemo(() => {
    try {
      const parsed = new URL(currentUrl);
      return `${parsed.host}${parsed.pathname}`;
    } catch {
      return currentUrl || 'about:blank';
    }
  }, [currentUrl]);

  const errorCount = useMemo(
    () => mergedEntries.filter((e) => e.level === 'error' || e.kind === 'error').length,
    [mergedEntries],
  );
  const warnCount = useMemo(() => mergedEntries.filter((e) => e.level === 'warn').length, [mergedEntries]);
  const replCount = useMemo(() => terminal.entries.filter((e) => e.kind === 'input').length, [terminal.entries]);

  return (
    <section
      aria-label="Interactive Console Terminal"
      data-testid="console-terminal-panel"
      className={
        compact
          ? 'flex flex-col bg-[var(--surface-deep)] text-[var(--ink)]'
          : 'panel-chrome flex flex-col min-h-[calc(100vh-124px)] bg-[var(--surface-deep)] text-[var(--ink)]'
      }
    >
      {/* Full-View Header */}
      {!compact && (
        <div className="px-4 py-3 border-b-2 border-[var(--border-strong)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Terminal className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="font-mono text-sm font-bold text-[var(--ink)] truncate">Console Terminal</h1>
              <p className="font-mono text-[11px] text-[var(--ink-muted)] truncate">
                Live Chromium DevTools JS REPL & Workbench CLI · Target: {shortHostUrl}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{browserRunning ? 'Chromium Attached' : 'Engine Starting'}</span>
            <span aria-hidden="true">·</span>
            <span>{mergedEntries.length} lines</span>
            {errorCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-500 font-bold">{errorCount} errors</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Control Bar: Mode Toggle + Level Filters + Actions */}
      <div className="px-3 py-2 border-b border-[var(--border-strong)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex border border-[var(--border-strong)]"
            role="group"
            aria-label="Console execution mode"
          >
            <button
              type="button"
              data-testid="terminal-mode-js"
              aria-pressed={mode === 'js'}
              onClick={() => setMode('js')}
              className={`px-2.5 py-1 font-mono text-[10px] uppercase whitespace-nowrap transition-colors ${
                mode === 'js'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                  : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              JS REPL
            </button>
            <button
              type="button"
              data-testid="terminal-mode-cli"
              aria-pressed={mode === 'cli'}
              onClick={() => setMode('cli')}
              className={`px-2.5 py-1 font-mono text-[10px] uppercase border-l border-[var(--border-strong)] whitespace-nowrap transition-colors ${
                mode === 'cli'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-bold'
                  : 'bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Workbench CLI
            </button>
          </div>

          <div className="flex items-center gap-1" role="tablist" aria-label="Filter terminal entries">
            {(
              [
                { id: 'all', label: `All (${mergedEntries.length})` },
                { id: 'repl', label: `REPL (${replCount})` },
                { id: 'info', label: 'Info' },
                { id: 'warn', label: `Warn${warnCount > 0 ? ` (${warnCount})` : ''}` },
                { id: 'error', label: `Errors${errorCount > 0 ? ` (${errorCount})` : ''}` },
              ] as Array<{ id: TerminalFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`px-2 py-1 font-mono text-[10px] uppercase border whitespace-nowrap transition-colors tabular-nums ${
                  filter === tab.id
                    ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                    : 'border-[var(--border)] bg-[var(--surface-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {externalSearch === undefined && (
            <div className="relative">
              <Search
                className="w-3 h-3 text-[var(--ink-faint)] absolute left-2 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Filter console terminal output"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Filter output..."
                className="pl-6 pr-2 py-1 w-36 border border-[var(--border-strong)] bg-[var(--surface-deep)] font-mono text-[11px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          )}

          <button
            type="button"
            aria-pressed={showTimestamps}
            aria-label="Toggle timestamps"
            onClick={() => setShowTimestamps((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 border font-mono text-[10px] uppercase whitespace-nowrap ${
              showTimestamps
                ? 'border-[var(--accent)] bg-[var(--accent-dim)] text-[var(--ink)] font-bold'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Clock className="w-3 h-3" aria-hidden="true" />
            <span>TS</span>
          </button>

          <button
            type="button"
            disabled={filteredEntries.length === 0}
            onClick={() => void handleCopyAll()}
            className="inline-flex items-center gap-1 px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[10px] uppercase text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-45 whitespace-nowrap"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <div
            className="inline-flex border border-[var(--border-strong)]"
            role="group"
            aria-label="Export console debugging report"
          >
            <button
              type="button"
              data-testid="terminal-export-json-btn"
              aria-label="Export console logs as JSON"
              title="Export filtered console logs as structured JSON debugging report"
              disabled={filteredEntries.length === 0}
              onClick={() =>
                terminal.exportTranscript('json', filteredEntries, {
                  filter,
                  searchQuery: effectiveSearch.trim() || undefined,
                })
              }
              className="inline-flex items-center gap-1 px-2 py-1 bg-[var(--surface-elevated)] font-mono text-[10px] uppercase text-[var(--ink)] hover:text-[var(--accent)] disabled:opacity-45 whitespace-nowrap transition-colors"
            >
              <FileJson className="w-3 h-3" aria-hidden="true" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              data-testid="terminal-export-csv-btn"
              aria-label="Export console logs as CSV"
              title="Export filtered console logs as RFC 4180 CSV debugging report"
              disabled={filteredEntries.length === 0}
              onClick={() =>
                terminal.exportTranscript('csv', filteredEntries, {
                  filter,
                  searchQuery: effectiveSearch.trim() || undefined,
                })
              }
              className="inline-flex items-center gap-1 px-2 py-1 border-l border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[10px] uppercase text-[var(--ink)] hover:text-[var(--accent)] disabled:opacity-45 whitespace-nowrap transition-colors"
            >
              <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
              <span>CSV</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="terminal-clear-btn"
            onClick={() => void terminal.clearAll()}
            className="inline-flex items-center gap-1 px-2 py-1 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[10px] uppercase text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Quick Snippets Bar */}
      <div className="px-3 py-1.5 border-b border-[var(--border)] bg-[var(--sidebar-bg)] flex items-center gap-1.5 overflow-x-auto">
        <span className="font-mono text-[10px] uppercase text-[var(--ink-faint)] shrink-0 mr-1">Quick Run:</span>
        {TERMINAL_QUICK_SNIPPETS.map((snippet) => (
          <button
            key={snippet.label}
            type="button"
            title={snippet.description}
            disabled={terminal.isExecuting}
            onClick={() => void submitCurrentInput(snippet.command, snippet.mode)}
            className="px-2 py-0.5 border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] text-[var(--ink-muted)] hover:text-[var(--ink)] font-mono text-[10px] whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
          >
            {snippet.label}
          </button>
        ))}
      </div>

      {/* Terminal Scrollback Output */}
      <div
        ref={outputRef}
        onScroll={handleScrollOutput}
        data-testid="terminal-output"
        className={`flex-1 overflow-auto font-mono text-[11px] leading-relaxed divide-y divide-[var(--border)]/60 ${
          compact ? 'h-56 max-h-64' : 'min-h-[380px] max-h-[calc(100vh-310px)]'
        }`}
      >
        {filteredEntries.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <div className="text-[var(--ink-muted)]">
              Interactive Chromium Console Terminal ready. Evaluate live page JavaScript (including{' '}
              <span className="text-[var(--ink)]">$()</span>, <span className="text-[var(--ink)]">$$()</span>, and{' '}
              <span className="text-[var(--ink)]">await</span>) or run <span className="text-[var(--ink)]">:help</span>{' '}
              for Workbench CLI commands.
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void submitCurrentInput('document.title', 'js')}
                className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[var(--ink)] text-[11px]"
              >
                Evaluate document.title
              </button>
              <button
                type="button"
                onClick={() => void submitCurrentInput(':status', 'cli')}
                className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[var(--ink)] text-[11px]"
              >
                Run :status
              </button>
            </div>
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const isInput = entry.kind === 'input';
            const isResult = entry.kind === 'result';
            const isCli = entry.kind === 'cli';
            const isError = entry.kind === 'error' || entry.level === 'error';
            const isWarn = entry.level === 'warn' && !isError;

            const rowBg = isError
              ? 'bg-red-500/8'
              : isWarn
                ? 'bg-amber-500/8'
                : isInput
                  ? 'bg-[var(--surface)]/70'
                  : '';

            const symbol = isInput ? '›' : isResult ? '‹' : isCli ? '#' : isError ? '✕' : isWarn ? '!' : '·';
            const symbolColor = isError
              ? 'text-red-500 font-bold'
              : isWarn
                ? 'text-amber-500 font-bold'
                : isInput
                  ? 'text-[var(--accent)] font-bold'
                  : isResult
                    ? 'text-emerald-500 font-bold'
                    : isCli
                      ? 'text-sky-500 font-bold'
                      : 'text-[var(--ink-faint)]';

            return (
              <div
                key={entry.id}
                data-testid={`terminal-row-${entry.kind}`}
                className={`px-3 py-1.5 flex items-start gap-2.5 ${rowBg}`}
              >
                {showTimestamps && (
                  <span className="text-[var(--ink-faint)] shrink-0 tabular-nums text-[10px] pt-0.5 select-none">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                )}
                <span className={`shrink-0 w-3 text-center select-none ${symbolColor}`} aria-hidden="true">
                  {symbol}
                </span>
                <span className="text-[var(--ink-faint)] shrink-0 w-14 text-[10px] uppercase pt-0.5 truncate">
                  {entry.source}
                </span>
                <pre
                  className={`flex-1 min-w-0 whitespace-pre-wrap break-words font-mono text-[11px] m-0 ${
                    isError
                      ? 'text-red-500 dark:text-red-400'
                      : isWarn
                        ? 'text-amber-600 dark:text-amber-300'
                        : isInput
                          ? 'text-[var(--ink)] font-semibold'
                          : isResult
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-[var(--ink)]'
                  }`}
                >
                  {entry.text}
                </pre>
                {entry.meta && (
                  <span className="shrink-0 text-[10px] text-[var(--ink-faint)] tabular-nums pt-0.5 whitespace-nowrap">
                    {entry.meta}
                  </span>
                )}
              </div>
            );
          })
        )}

        {terminal.isExecuting && (
          <div className="px-3 py-1.5 font-mono text-[11px] text-[var(--ink-muted)]">
            Evaluating in Chromium…
          </div>
        )}
      </div>

      {/* Autocomplete Strip */}
      {suggestions.length > 0 && (
        <div className="px-3 py-1 border-t border-[var(--border)] bg-[var(--sidebar-bg)] flex items-center gap-1.5 overflow-x-auto">
          <span className="font-mono text-[10px] text-[var(--ink-faint)] shrink-0">Tab:</span>
          {suggestions.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setInput(item);
                textareaRef.current?.focus();
              }}
              className="px-1.5 py-0.5 border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] font-mono text-[10px] text-[var(--ink)] whitespace-nowrap"
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {/* Interactive Command Prompt Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitCurrentInput();
        }}
        className="px-3 py-2 border-t-2 border-[var(--border-strong)] bg-[var(--surface)] flex items-start gap-2"
      >
        <div className="flex items-center gap-1 pt-1.5 shrink-0 font-mono text-[11px] font-bold text-[var(--accent)] select-none">
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{mode === 'js' ? 'js' : 'cli'}</span>
        </div>

        <label htmlFor={compact ? 'inspector-console-input' : 'full-console-input'} className="sr-only">
          Console terminal command input
        </label>
        <textarea
          ref={textareaRef}
          id={compact ? 'inspector-console-input' : 'full-console-input'}
          data-testid="terminal-input"
          rows={input.includes('\n') ? Math.min(5, input.split('\n').length) : 1}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (historyCursor !== -1) setHistoryCursor(-1);
          }}
          onKeyDown={handleKeyDown}
          disabled={terminal.isExecuting}
          placeholder={
            mode === 'js'
              ? 'Evaluate JavaScript in active Chromium tab (e.g. document.title) or type :help…'
              : 'Run Workbench CLI command (status, goto /sandbox/shop, tabs, cookies, network, storage, help)…'
          }
          className="flex-1 min-w-0 resize-none bg-[var(--surface-deep)] border border-[var(--border-strong)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:outline-none focus:border-[var(--accent)]"
        />

        <button
          type="submit"
          data-testid="terminal-run-btn"
          disabled={terminal.isExecuting || !input.trim()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase whitespace-nowrap shrink-0 disabled:opacity-45"
        >
          <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Run</span>
        </button>
      </form>
    </section>
  );
};
