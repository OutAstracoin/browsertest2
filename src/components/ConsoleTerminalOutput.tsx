import React from 'react';
import type { TerminalEntry, TerminalMode } from '../shared/types';

interface ConsoleTerminalOutputProps {
  outputRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  entries: TerminalEntry[];
  compact: boolean;
  showTimestamps: boolean;
  isExecuting: boolean;
  onQuickRun: (command: string, mode: TerminalMode) => Promise<void>;
}

function getEntryStyle(entry: TerminalEntry): {
  rowBg: string;
  symbol: string;
  symbolColor: string;
  textColor: string;
} {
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

  const textColor = isError
    ? 'text-red-500 dark:text-red-400'
    : isWarn
      ? 'text-amber-600 dark:text-amber-300'
      : isInput
        ? 'text-[var(--ink)] font-semibold'
        : isResult
          ? 'text-emerald-700 dark:text-emerald-300'
          : 'text-[var(--ink)]';

  return { rowBg, symbol, symbolColor, textColor };
}

export const ConsoleTerminalOutput: React.FC<ConsoleTerminalOutputProps> = ({
  outputRef,
  onScroll,
  entries,
  compact,
  showTimestamps,
  isExecuting,
  onQuickRun,
}) => {
  return (
    <div
      ref={outputRef}
      onScroll={onScroll}
      data-testid="terminal-output"
      className={`flex-1 overflow-auto font-mono text-[11px] leading-relaxed divide-y divide-[var(--border)]/60 ${
        compact ? 'h-56 max-h-64' : 'min-h-[380px] max-h-[calc(100vh-310px)]'
      }`}
    >
      {entries.length === 0 ? (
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
              onClick={() => void onQuickRun('document.title', 'js')}
              className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[var(--ink)] text-[11px]"
            >
              Evaluate document.title
            </button>
            <button
              type="button"
              onClick={() => void onQuickRun(':status', 'cli')}
              className="px-2.5 py-1 border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)] text-[var(--ink)] text-[11px]"
            >
              Run :status
            </button>
          </div>
        </div>
      ) : (
        entries.map((entry) => {
          const { rowBg, symbol, symbolColor, textColor } = getEntryStyle(entry);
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
              <pre className={`flex-1 min-w-0 whitespace-pre-wrap break-words font-mono text-[11px] m-0 ${textColor}`}>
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

      {isExecuting && (
        <div className="px-3 py-1.5 font-mono text-[11px] text-[var(--ink-muted)]">
          Evaluating in Chromium…
        </div>
      )}
    </div>
  );
};
