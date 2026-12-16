import type { TerminalEntry } from './types';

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
