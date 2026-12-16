import type { TerminalEntry, TerminalMode } from './types';

export const MAX_CONSOLE_EXPRESSION_LENGTH = 16_000;
export const MAX_CONSOLE_OUTPUT_LENGTH = 32_000;
export const DEFAULT_CONSOLE_EVAL_TIMEOUT_MS = 5_000;
export const MIN_CONSOLE_EVAL_TIMEOUT_MS = 100;
export const MAX_CONSOLE_EVAL_TIMEOUT_MS = 15_000;
export const MAX_TERMINAL_HISTORY = 100;

export interface TerminalCliCommandSpec {
  name: string;
  usage: string;
  description: string;
  aliases?: string[];
}

export const TERMINAL_CLI_COMMANDS: TerminalCliCommandSpec[] = [
  { name: 'help', usage: ':help', description: 'List built-in workbench commands and JS REPL shortcuts', aliases: ['?'] },
  { name: 'status', usage: ':status', description: 'Show Chromium engine, active profile, viewport, DPR, and proxy status' },
  { name: 'goto', usage: ':goto <url>', description: 'Navigate active Chromium tab to URL or /sandbox/* path', aliases: ['open'] },
  { name: 'reload', usage: ':reload', description: 'Reload the active Chromium browser tab' },
  { name: 'back', usage: ':back', description: 'Navigate back in active tab history' },
  { name: 'forward', usage: ':forward', description: 'Navigate forward in active tab history' },
  { name: 'restart', usage: ':restart', description: 'Restart the built-in Chromium engine for the active profile' },
  { name: 'tabs', usage: ':tabs', description: 'List open Chromium browser tabs with indices and URLs' },
  { name: 'tab', usage: ':tab new [url] | switch <#> | close <#>', description: 'Create, switch to, or close a Chromium browser tab' },
  { name: 'cookies', usage: ':cookies [clear | --reveal]', description: 'Inspect live Chromium CDP cookies (sensitive values masked by default)' },
  { name: 'network', usage: ':network [limit]', description: 'Print recent captured HTTP/HTTPS proxy requests' },
  { name: 'storage', usage: ':storage', description: 'Snapshot live localStorage, sessionStorage, IndexedDB, and workers' },
  { name: 'profile', usage: ':profile', description: 'Show active browser profile settings, UA, viewport, and proxy route' },
  { name: 'profiles', usage: ':profiles', description: 'List all configured browser profiles in the encrypted vault' },
  { name: 'eval', usage: ':eval <js>', description: 'Evaluate a JavaScript expression in the active Chromium page' },
  { name: 'export', usage: ':export [json|csv|text]', description: 'Download console terminal logs as JSON, CSV, or text debugging report' },
  { name: 'clear', usage: ':clear', description: 'Clear console terminal output and log buffers', aliases: ['cls'] },
];

export interface TerminalQuickSnippet {
  label: string;
  command: string;
  mode: TerminalMode;
  description: string;
}

export const TERMINAL_QUICK_SNIPPETS: TerminalQuickSnippet[] = [
  { label: 'document.title', command: 'document.title', mode: 'js', description: 'Read active page title' },
  { label: 'location.href', command: 'window.location.href', mode: 'js', description: 'Read current URL' },
  { label: 'navigator.userAgent', command: 'navigator.userAgent', mode: 'js', description: 'Inspect active UA string' },
  { label: 'viewport & DPR', command: '({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio })', mode: 'js', description: 'Read live viewport and pixel ratio' },
  { label: 'links count', command: "$$('a').length", mode: 'js', description: 'Count links via DevTools $$ helper' },
  { label: ':status', command: ':status', mode: 'cli', description: 'Print engine & proxy status' },
  { label: ':cookies', command: ':cookies', mode: 'cli', description: 'Inspect live page cookies' },
  { label: ':network 10', command: ':network 10', mode: 'cli', description: 'Show last 10 HTTP requests' },
  { label: ':storage', command: ':storage', mode: 'cli', description: 'Snapshot browser storage' },
  { label: ':help', command: ':help', mode: 'cli', description: 'List all CLI commands' },
];

const JS_COMPLETIONS = [
  'document.title',
  'document.URL',
  'document.cookie',
  'document.querySelector(',
  'document.querySelectorAll(',
  'document.body.innerText',
  'window.location.href',
  'window.location.pathname',
  'window.innerWidth',
  'window.innerHeight',
  'window.devicePixelRatio',
  'navigator.userAgent',
  'navigator.platform',
  'navigator.languages',
  'localStorage',
  'sessionStorage',
  'performance.now()',
  'performance.getEntriesByType("resource")',
  'fetch(',
  'console.log(',
  'console.warn(',
  'console.error(',
  '$(',
  '$$(',
];

export type ParsedTerminalInput =
  | { kind: 'empty' }
  | { kind: 'cli'; command: string; args: string[]; rawArgs: string }
  | { kind: 'js'; expression: string };

const CLI_ALIAS_MAP = new Map<string, string>();
for (const spec of TERMINAL_CLI_COMMANDS) {
  CLI_ALIAS_MAP.set(spec.name, spec.name);
  for (const alias of spec.aliases || []) {
    CLI_ALIAS_MAP.set(alias, spec.name);
  }
}

export function splitCommandArgs(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (escaping) current += '\\';
  if (current.length > 0) args.push(current);
  return args;
}

export function parseTerminalInput(raw: string, mode: TerminalMode = 'js'): ParsedTerminalInput {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'empty' };

  const hasExplicitColon = trimmed.startsWith(':');
  const bareLower = trimmed.toLowerCase();

  // In JS mode, bare "clear" / "cls" or ":command" routes to CLI; everything else evaluates as JS
  const treatAsCli =
    hasExplicitColon ||
    mode === 'cli' ||
    bareLower === 'clear' ||
    bareLower === 'cls';

  if (!treatAsCli) {
    return { kind: 'js', expression: trimmed };
  }

  const body = hasExplicitColon ? trimmed.slice(1).trim() : trimmed;
  if (!body) return { kind: 'empty' };

  const firstSpace = body.search(/\s/);
  const rawCmd = (firstSpace === -1 ? body : body.slice(0, firstSpace)).toLowerCase();
  const rawArgs = firstSpace === -1 ? '' : body.slice(firstSpace + 1).trim();
  const canonical = CLI_ALIAS_MAP.get(rawCmd) || rawCmd;

  if (canonical === 'eval') {
    return rawArgs ? { kind: 'js', expression: rawArgs } : { kind: 'cli', command: 'eval', args: [], rawArgs: '' };
  }

  return {
    kind: 'cli',
    command: canonical,
    args: rawArgs ? splitCommandArgs(rawArgs) : [],
    rawArgs,
  };
}

export function validateConsoleExpression(
  rawExpression: unknown,
  rawTimeoutMs?: unknown,
):
  | { valid: true; expression: string; timeoutMs: number }
  | { valid: false; error: string } {
  if (typeof rawExpression !== 'string') {
    return { valid: false, error: 'Expression must be a non-empty string.' };
  }
  const expression = rawExpression.trim();
  if (!expression) {
    return { valid: false, error: 'Expression cannot be empty.' };
  }
  if (expression.length > MAX_CONSOLE_EXPRESSION_LENGTH) {
    return {
      valid: false,
      error: `Expression exceeds maximum length of ${MAX_CONSOLE_EXPRESSION_LENGTH} characters.`,
    };
  }

  const parsedTimeout = Number(rawTimeoutMs);
  const timeoutMs = Number.isFinite(parsedTimeout)
    ? Math.min(MAX_CONSOLE_EVAL_TIMEOUT_MS, Math.max(MIN_CONSOLE_EVAL_TIMEOUT_MS, Math.round(parsedTimeout)))
    : DEFAULT_CONSOLE_EVAL_TIMEOUT_MS;

  return { valid: true, expression, timeoutMs };
}

export function truncateConsoleOutput(text: string, maxLength = MAX_CONSOLE_OUTPUT_LENGTH): string {
  if (text.length <= maxLength) return text;
  const omitted = text.length - maxLength;
  return `${text.slice(0, maxLength)}\n… [truncated ${omitted} characters]`;
}

export interface CdpRemoteObjectLike {
  type?: string;
  subtype?: string;
  className?: string;
  value?: unknown;
  unserializableValue?: string;
  description?: string;
  preview?: {
    type?: string;
    subtype?: string;
    description?: string;
    overflow?: boolean;
    properties?: Array<{
      name?: string;
      type?: string;
      subtype?: string;
      value?: string;
    }>;
  };
}

export interface CdpExceptionDetailsLike {
  text?: string;
  lineNumber?: number;
  columnNumber?: number;
  exception?: CdpRemoteObjectLike;
}

export function formatCdpEvaluation(
  result?: CdpRemoteObjectLike,
  exceptionDetails?: CdpExceptionDetailsLike,
): { ok: boolean; resultType: string; subtype?: string; output: string; error?: string } {
  if (exceptionDetails) {
    const errText =
      exceptionDetails.exception?.description ||
      (typeof exceptionDetails.exception?.value === 'string' ? exceptionDetails.exception.value : '') ||
      exceptionDetails.text ||
      'Uncaught exception';
    const location =
      typeof exceptionDetails.lineNumber === 'number' && typeof exceptionDetails.columnNumber === 'number'
        ? ` (line ${exceptionDetails.lineNumber + 1}:${exceptionDetails.columnNumber + 1})`
        : '';
    const message = truncateConsoleOutput(errText.includes('line ') ? errText : `${errText}${location}`);
    return {
      ok: false,
      resultType: 'error',
      subtype: 'error',
      output: message,
      error: message,
    };
  }

  if (!result) {
    return { ok: true, resultType: 'undefined', output: 'undefined' };
  }

  const type = result.type || 'undefined';
  const subtype = result.subtype;

  if (type === 'undefined') {
    return { ok: true, resultType: 'undefined', output: 'undefined' };
  }

  if (result.unserializableValue !== undefined) {
    return { ok: true, resultType: type, subtype, output: result.unserializableValue };
  }

  if (subtype === 'null') {
    return { ok: true, resultType: 'null', subtype: 'null', output: 'null' };
  }

  if (type === 'string') {
    const strVal = typeof result.value === 'string' ? result.value : result.description || '';
    return { ok: true, resultType: 'string', output: truncateConsoleOutput(JSON.stringify(strVal)) };
  }

  if (type === 'number' || type === 'boolean' || type === 'bigint') {
    const raw = result.value !== undefined ? String(result.value) : result.description || String(result.value);
    return { ok: true, resultType: type, output: truncateConsoleOutput(raw) };
  }

  if (result.value !== undefined) {
    try {
      const serialized =
        typeof result.value === 'object' ? JSON.stringify(result.value, null, 2) : String(result.value);
      return {
        ok: true,
        resultType: subtype || type,
        subtype,
        output: truncateConsoleOutput(serialized),
      };
    } catch {
      return {
        ok: true,
        resultType: subtype || type,
        subtype,
        output: truncateConsoleOutput(result.description || String(result.value)),
      };
    }
  }

  if (result.preview && Array.isArray(result.preview.properties)) {
    const isArray = subtype === 'array';
    const parts = result.preview.properties.map((p) => {
      const val = p.type === 'string' ? JSON.stringify(p.value ?? '') : p.value ?? p.type ?? 'undefined';
      return isArray ? val : `${p.name}: ${val}`;
    });
    if (result.preview.overflow) parts.push('…');
    const body = isArray ? `[${parts.join(', ')}]` : `{ ${parts.join(', ')} }`;
    const prefix = result.className && result.className !== 'Object' && result.className !== 'Array'
      ? `${result.className} `
      : '';
    return {
      ok: true,
      resultType: subtype || type,
      subtype,
      output: truncateConsoleOutput(`${prefix}${body}`),
    };
  }

  return {
    ok: true,
    resultType: subtype || type,
    subtype,
    output: truncateConsoleOutput(result.description || `[${type}]`),
  };
}

const SENSITIVE_COOKIE_NAME_RE = /token|session|auth|jwt|secret|key|csrf|sid|pass|bearer|clearance|^__secure-|^__host-/i;

export function maskSensitiveCookieValue(
  name: string,
  value: string,
  reveal = false,
  isHttpOnly = false,
): string {
  if (reveal || !value) return value;
  if (!isHttpOnly && !SENSITIVE_COOKIE_NAME_RE.test(name)) {
    return value.length > 64 ? `${value.slice(0, 61)}...` : value;
  }
  if (value.length <= 6) return '••••••';
  return `${value.slice(0, 4)}••••••(${value.length}ch)`;
}

export function getTerminalAutocompleteSuggestions(input: string, mode: TerminalMode = 'js'): string[] {
  const trimmed = input.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith(':') || mode === 'cli') {
    const prefix = trimmed.startsWith(':') ? trimmed.slice(1).toLowerCase() : trimmed.toLowerCase();
    const withColon = trimmed.startsWith(':') || mode === 'js';
    return TERMINAL_CLI_COMMANDS.filter((cmd) => cmd.name.startsWith(prefix))
      .map((cmd) => (withColon ? `:${cmd.name}` : cmd.name))
      .slice(0, 6);
  }

  const lower = trimmed.toLowerCase();
  return JS_COMPLETIONS.filter((item) => item.toLowerCase().startsWith(lower) && item.toLowerCase() !== lower).slice(
    0,
    6,
  );
}

export type TerminalExportFormat = 'json' | 'csv' | 'text';

export interface TerminalReportContext {
  activeUrl?: string;
  profileName?: string;
  profileId?: string;
  environment?: string;
  viewport?: string;
  dpr?: number;
  proxyPort?: number;
  filter?: string;
  searchQuery?: string;
}

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function escapeCsvCell(raw: string | number | undefined | null): string {
  if (raw === undefined || raw === null) return '';
  let str = String(raw);
  // Neutralize potential spreadsheet formula execution while keeping text readable
  if (CSV_FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTerminalReportSummary(entries: TerminalEntry[]) {
  let inputCount = 0;
  let resultCount = 0;
  let cliCount = 0;
  let infoCount = 0;
  let warnCount = 0;
  let errorCount = 0;

  for (const e of entries) {
    if (e.kind === 'input') inputCount += 1;
    else if (e.kind === 'result') resultCount += 1;
    else if (e.kind === 'cli') cliCount += 1;

    if (e.kind === 'error' || e.level === 'error') errorCount += 1;
    else if (e.level === 'warn') warnCount += 1;
    else infoCount += 1;
  }

  return {
    totalEntries: entries.length,
    inputCount,
    resultCount,
    cliCount,
    infoCount,
    warnCount,
    errorCount,
  };
}

export function formatTerminalTranscript(
  entries: TerminalEntry[],
  format: TerminalExportFormat = 'text',
  context?: TerminalReportContext,
): string {
  if (format === 'json') {
    return JSON.stringify(
      {
        schemaVersion: '1.0',
        reportTitle: 'PrismQA Console Terminal Debug Report',
        exportedAt: new Date().toISOString(),
        ...(context ? { context } : {}),
        summary: buildTerminalReportSummary(entries),
        count: entries.length,
        entries,
      },
      null,
      2,
    );
  }

  if (format === 'csv') {
    const header = [
      'id',
      'timestamp',
      'kind',
      'level',
      'source',
      'resultType',
      'durationMs',
      'meta',
      'text',
    ].join(',');

    const rows = entries.map((entry) =>
      [
        escapeCsvCell(entry.id),
        escapeCsvCell(entry.timestamp),
        escapeCsvCell(entry.kind),
        escapeCsvCell(entry.level),
        escapeCsvCell(entry.source),
        escapeCsvCell(entry.resultType ?? ''),
        escapeCsvCell(entry.durationMs ?? ''),
        escapeCsvCell(entry.meta ?? ''),
        escapeCsvCell(entry.text),
      ].join(','),
    );

    return [header, ...rows].join('\r\n');
  }

  return entries
    .map((entry) => {
      const ts = entry.timestamp;
      const prefix =
        entry.kind === 'input'
          ? '>'
          : entry.kind === 'result'
            ? '<'
            : entry.kind === 'cli'
              ? '#'
              : entry.level.toUpperCase();
      const meta = entry.meta ? ` [${entry.meta}]` : '';
      return `[${ts}] ${prefix} (${entry.source})${meta} ${entry.text}`;
    })
    .join('\n');
}
