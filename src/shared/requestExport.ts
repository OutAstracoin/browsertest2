import { networkEntryToCurlBash } from './curl';
import { redactAuthorizationHeaders } from './oauth';
import type { NetworkLogEntry } from './types';

export interface PostmanHeader {
  key: string;
  value: string;
  type: 'text';
}

export interface PostmanQueryParam {
  key: string;
  value: string;
}

export interface PostmanItem {
  name: string;
  request: {
    method: string;
    header: PostmanHeader[];
    url: {
      raw: string;
      protocol?: string;
      host?: string[];
      port?: string;
      path?: string[];
      query?: PostmanQueryParam[];
    };
    body?: {
      mode: 'raw';
      raw: string;
      options: {
        raw: {
          language: 'json' | 'text';
        };
      };
    };
    description?: string;
  };
  response: unknown[];
}

export interface PostmanCollectionV21 {
  info: {
    _postman_id: string;
    name: string;
    description: string;
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
  };
  item: PostmanItem[];
}

const SKIP_EXPORT_HEADERS = new Set(['host', 'content-length', 'connection', 'proxy-connection', 'keep-alive', 'transfer-encoding']);

function parseUrlParts(rawUrl: string): PostmanItem['request']['url'] {
  try {
    const parsed = new URL(rawUrl);
    const pathSegments = parsed.pathname.split('/').filter((seg) => seg.length > 0);
    const query: PostmanQueryParam[] = [];
    parsed.searchParams.forEach((value, key) => {
      query.push({ key, value });
    });
    return {
      raw: parsed.toString(),
      protocol: parsed.protocol.replace(/:$/, ''),
      host: parsed.hostname ? parsed.hostname.split('.') : [],
      ...(parsed.port ? { port: parsed.port } : {}),
      path: pathSegments,
      ...(query.length > 0 ? { query } : {}),
    };
  } catch {
    return { raw: rawUrl };
  }
}

export function buildPostmanCollection(
  entries: NetworkLogEntry[],
  collectionName = 'PrismQA Captured Requests',
): PostmanCollectionV21 {
  const ordered = [...entries].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );

  const items: PostmanItem[] = ordered.map((entry) => {
    const rawMethod = (entry.method || 'GET').toUpperCase();
    const method = rawMethod === 'CONNECT' ? 'GET' : rawMethod;
    const safeHeaders = redactAuthorizationHeaders(entry.requestHeaders || {});
    const headerList: PostmanHeader[] = Object.entries(safeHeaders)
      .filter(([key]) => !SKIP_EXPORT_HEADERS.has(key.toLowerCase()))
      .map(([key, value]) => ({
        key,
        value: String(value),
        type: 'text',
      }));

    const contentType = Object.entries(safeHeaders).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
    const isJsonBody = contentType.toLowerCase().includes('json');

    const reqObj: PostmanItem['request'] = {
      method,
      header: headerList,
      url: parseUrlParts(entry.url),
      description:
        rawMethod === 'CONNECT'
          ? `Captured HTTPS CONNECT tunnel (${entry.host}) · Status ${entry.status} · ${entry.durationMs}ms`
          : `Captured ${entry.timestamp} · Status ${entry.status} ${entry.statusText} · ${entry.durationMs}ms · ${entry.route}`,
    };

    if (entry.requestBody && method !== 'GET' && method !== 'HEAD') {
      reqObj.body = {
        mode: 'raw',
        raw: entry.requestBody,
        options: {
          raw: {
            language: isJsonBody ? 'json' : 'text',
          },
        },
      };
    }

    return {
      name: `${method} ${entry.path || entry.url}`,
      request: reqObj,
      response: [],
    };
  });

  return {
    info: {
      _postman_id: `prismqa-${Date.now()}`,
      name: collectionName,
      description: `Exported from PrismQA Chromium Workbench (${items.length} request${items.length === 1 ? '' : 's'})`,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: items,
  };
}

export function buildMultiRequestShellScript(
  entries: NetworkLogEntry[],
  options?: { title?: string; stopOnError?: boolean },
): string {
  const ordered = [...entries].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
  const title = options?.title || 'PrismQA Multi-Request Replay Script';
  const stopOnError = options?.stopOnError ?? true;

  const lines: string[] = [
    '#!/usr/bin/env bash',
    stopOnError ? 'set -euo pipefail' : 'set -u',
    `# ${title}`,
    `# Exported: ${new Date().toISOString()} (${ordered.length} requests)`,
    '',
  ];

  if (ordered.length === 0) {
    lines.push('echo "No requests selected for replay."');
    return lines.join('\n') + '\n';
  }

  ordered.forEach((entry, idx) => {
    const safeHeaders = redactAuthorizationHeaders(entry.requestHeaders || {});
    const safeEntry: NetworkLogEntry = {
      ...entry,
      requestHeaders: safeHeaders,
    };
    lines.push(`# [${idx + 1}/${ordered.length}] ${entry.timestamp} · ${entry.method} ${entry.url} (status ${entry.status})`);
    lines.push(`echo ">>> [${idx + 1}/${ordered.length}] ${entry.method} ${entry.path || entry.url}"`);
    lines.push(networkEntryToCurlBash(safeEntry));
    lines.push('echo ""');
    lines.push('');
  });

  return lines.join('\n');
}
