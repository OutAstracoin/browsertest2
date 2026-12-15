import type { InterceptedRequest, NetworkLogEntry } from './types';

const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'proxy-connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
]);

export function escapeBashSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export interface CurlBuildInput {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export function buildCurlBashCommand(input: CurlBuildInput): string {
  const rawMethod = (input.method || 'GET').toUpperCase();
  const lines: string[] = [];

  if (rawMethod === 'CONNECT') {
    lines.push(`# Captured as HTTPS CONNECT tunnel; replaying target URL as GET`);
    lines.push(`curl -X GET ${escapeBashSingleQuoted(input.url)}`);
  } else {
    lines.push(`curl -X ${escapeBashSingleQuoted(rawMethod)} ${escapeBashSingleQuoted(input.url)}`);
  }

  for (const [key, val] of Object.entries(input.headers || {})) {
    const cleanKey = key.trim();
    if (!cleanKey || HOP_BY_HOP_HEADERS.has(cleanKey.toLowerCase())) continue;
    if (val === undefined || val === null) continue;
    const headerLine = `${cleanKey}: ${String(val)}`;
    lines.push(`  -H ${escapeBashSingleQuoted(headerLine)}`);
  }

  if (input.body !== undefined && input.body !== '' && rawMethod !== 'GET' && rawMethod !== 'HEAD' && rawMethod !== 'CONNECT') {
    lines.push(`  --data-raw ${escapeBashSingleQuoted(input.body)}`);
  }

  if (lines.length === 1) return lines[0];

  const commentOffset = lines[0].startsWith('#') ? 1 : 0;
  const result: string[] = [];
  if (commentOffset === 1) {
    result.push(lines[0]);
  }
  const cmdLines = lines.slice(commentOffset);
  for (let i = 0; i < cmdLines.length; i++) {
    const isLast = i === cmdLines.length - 1;
    result.push(isLast ? cmdLines[i] : `${cmdLines[i]} \\`);
  }
  return result.join('\n');
}

export function networkEntryToCurlBash(entry: NetworkLogEntry): string {
  return buildCurlBashCommand({
    method: entry.method,
    url: entry.url,
    headers: entry.requestHeaders || {},
    body: entry.requestBody,
  });
}

export function interceptedRequestToCurlBash(req: InterceptedRequest): string {
  return buildCurlBashCommand({
    method: req.method,
    url: req.url,
    headers: req.headers || {},
    body: req.postData,
  });
}
