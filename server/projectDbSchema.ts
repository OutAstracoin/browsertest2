import type { DatabaseSync } from 'node:sqlite';
import type {
  NetworkLogEntry,
  ProjectDbAnnotation,
  ProjectDbSearchHit,
  ProjectSiteMapNode,
} from '../src/shared/types';

export function formatFtsQuery(raw: string): string | null {
  const tokens = (raw || '')
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '').trim())
    .filter(Boolean)
    .slice(0, 10);
  if (tokens.length === 0) return null;
  // Wrap each token in FTS5 phrase quotes with prefix wildcard for safe sub-second matching.
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

export function serializeHeadersForIndex(headers: Record<string, string> | undefined): string {
  return Object.entries(headers || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

export function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function initProjectDbSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;

    CREATE TABLE IF NOT EXISTS http_transactions (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      host TEXT NOT NULL,
      path TEXT NOT NULL,
      status INTEGER NOT NULL,
      status_text TEXT NOT NULL,
      protocol TEXT NOT NULL DEFAULT 'http/1.1',
      type TEXT NOT NULL,
      source TEXT NOT NULL,
      route TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      size_bytes INTEGER NOT NULL,
      request_headers_json TEXT NOT NULL,
      response_headers_json TEXT NOT NULL,
      request_body TEXT NOT NULL DEFAULT '',
      response_body TEXT NOT NULL DEFAULT '',
      blocked INTEGER NOT NULL DEFAULT 0,
      mitm_inspected INTEGER NOT NULL DEFAULT 0,
      tags_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE INDEX IF NOT EXISTS idx_http_timestamp ON http_transactions(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_http_host ON http_transactions(host);
    CREATE INDEX IF NOT EXISTS idx_http_status ON http_transactions(status);
    CREATE INDEX IF NOT EXISTS idx_http_method ON http_transactions(method);
    CREATE INDEX IF NOT EXISTS idx_http_protocol ON http_transactions(protocol);

    CREATE VIRTUAL TABLE IF NOT EXISTS http_transactions_fts USING fts5(
      tx_id UNINDEXED,
      url,
      host,
      request_headers,
      response_headers,
      request_body,
      response_body
    );

    CREATE TABLE IF NOT EXISTS ws_frames (
      id TEXT PRIMARY KEY,
      connection_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      direction TEXT NOT NULL,
      url TEXT NOT NULL,
      opcode INTEGER NOT NULL,
      format TEXT NOT NULL,
      payload_text TEXT NOT NULL DEFAULT '',
      byte_length INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ws_timestamp ON ws_frames(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_ws_conn ON ws_frames(connection_id);
    CREATE INDEX IF NOT EXISTS idx_ws_url ON ws_frames(url);

    CREATE TABLE IF NOT EXISTS site_map (
      host TEXT NOT NULL,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      last_status INTEGER NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 1,
      content_type TEXT NOT NULL DEFAULT '',
      first_seen TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      PRIMARY KEY (host, path, method)
    );

    CREATE INDEX IF NOT EXISTS idx_sitemap_host ON site_map(host);

    CREATE TABLE IF NOT EXISTS annotations (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      label TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'amber',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(target_type, target_id)
    );

    CREATE INDEX IF NOT EXISTS idx_annotations_target ON annotations(target_type, target_id);
  `);
}

export function mapRowToSearchHit(row: Record<string, unknown>): ProjectDbSearchHit {
  const hit: ProjectDbSearchHit = {
    id: String(row.id),
    timestamp: String(row.timestamp),
    method: String(row.method),
    url: String(row.url),
    host: String(row.host),
    path: String(row.path),
    status: Number(row.status),
    statusText: String(row.status_text),
    protocol: String(row.protocol || 'http/1.1') as NetworkLogEntry['protocol'],
    type: String(row.type || 'http') as NetworkLogEntry['type'],
    source: String(row.source || 'proxy') as NetworkLogEntry['source'],
    route: String(row.route || ''),
    durationMs: Number(row.duration_ms || 0),
    sizeBytes: Number(row.size_bytes || 0),
    requestHeaders: safeParseJson<Record<string, string>>(row.request_headers_json, {}),
    responseHeaders: safeParseJson<Record<string, string>>(row.response_headers_json, {}),
    requestBody: row.request_body ? String(row.request_body) : undefined,
    responseBodySnippet: row.response_body ? String(row.response_body) : undefined,
    blocked: Number(row.blocked) === 1,
    mitmInspected: Number(row.mitm_inspected) === 1,
    pluginTags: safeParseJson<string[]>(row.tags_json, []),
  };
  if (row.ann_id) {
    hit.annotation = {
      id: String(row.ann_id),
      targetType: String(row.ann_target_type) as ProjectDbAnnotation['targetType'],
      targetId: String(row.ann_target_id),
      label: String(row.ann_label),
      color: String(row.ann_color) as ProjectDbAnnotation['color'],
      note: String(row.ann_note || ''),
      createdAt: String(row.ann_created_at),
      updatedAt: String(row.ann_updated_at),
    };
  }
  return hit;
}

export function mapRowToSiteMapNode(row: Record<string, unknown>): ProjectSiteMapNode {
  return {
    host: String(row.host),
    path: String(row.path),
    method: String(row.method),
    lastStatus: Number(row.last_status),
    hitCount: Number(row.hit_count),
    contentType: String(row.content_type || ''),
    firstSeen: String(row.first_seen),
    lastSeen: String(row.last_seen),
  };
}

export function mapRowToAnnotation(row: Record<string, unknown>): ProjectDbAnnotation {
  return {
    id: String(row.id),
    targetType: String(row.target_type) as ProjectDbAnnotation['targetType'],
    targetId: String(row.target_id),
    label: String(row.label),
    color: String(row.color) as ProjectDbAnnotation['color'],
    note: String(row.note || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
