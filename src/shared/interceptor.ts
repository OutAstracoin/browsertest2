import type { RequestInterceptorConfig } from './types';

export function shouldInterceptRequest(
  rawUrl: string,
  method: string,
  config: RequestInterceptorConfig,
): boolean {
  if (!config.enabled) return false;
  if (!/^https?:\/\//i.test(rawUrl)) return false;

  const upperMethod = (method || 'GET').toUpperCase();
  if (config.methods && config.methods.length > 0) {
    const allowed = config.methods.map((m) => m.toUpperCase());
    if (!allowed.includes(upperMethod)) return false;
  }

  const pattern = config.urlPattern.trim().toLowerCase();
  if (!pattern) return true;

  const lowerUrl = rawUrl.toLowerCase();
  if (pattern.includes('*')) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(escaped, 'i').test(lowerUrl);
  }
  return lowerUrl.includes(pattern);
}

export function formatHeadersMapToText(headers: Record<string, string>): string {
  return Object.entries(headers || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

export function parseHeadersTextToMap(rawText: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (key) {
      result[key] = val;
    }
  }
  return result;
}
