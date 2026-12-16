import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  NetworkLogEntry,
  ProjectDbAnnotation,
  ProjectDbSearchResult,
  ProjectDbStats,
  ProjectSiteMapNode,
  WebSocketFrameEntry,
} from '../src/shared/types';
import {
  formatFtsQuery,
  initProjectDbSchema,
  mapRowToAnnotation,
  mapRowToSearchHit,
  mapRowToSiteMapNode,
  serializeHeadersForIndex,
} from './projectDbSchema';

export interface ProjectDbSearchQuery {
  q?: string;
  method?: string;
  statusGroup?: string;
  host?: string;
  protocol?: string;
  annotatedOnly?: boolean;
  limit?: number;
  offset?: number;
}

const MAX_STORED_HTTP_ROWS = 10_000;
const MAX_STORED_WS_ROWS = 10_000;

/**
 * Single-file portable SQLite storage & FTS5 indexing engine.
 * Persists HTTP transactions, WebSocket frames, site maps, and user annotations
 * with non-blocking batched async writes so proxy data-plane connections are never stalled.
 */
export class ProjectDatabaseEngine {
  public readonly dbPath: string;
  public readonly dbFileName: string;
  private db: DatabaseSync;
  private pendingHttp: NetworkLogEntry[] = [];
  private pendingWs: WebSocketFrameEntry[] = [];
  private flushScheduled = false;
  private closed = false;

  constructor(dataDir = path.resolve(process.cwd(), 'data'), fileName = 'prismqa-project.sqlite') {
    const resolvedDir = path.resolve(dataDir);
    fs.mkdirSync(resolvedDir, { recursive: true });
    this.dbFileName = path.basename(fileName);
    const resolvedFile = path.resolve(resolvedDir, this.dbFileName);
    if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
      throw new Error('Invalid project database path.');
    }
    this.dbPath = resolvedFile;
    this.db = new DatabaseSync(this.dbPath);
    initProjectDbSchema(this.db);
  }

  /**
   * Non-blocking async queue: proxy/CDP listeners enqueue traffic without waiting for disk I/O.
   */
  public enqueueHttpTransaction(entry: NetworkLogEntry): void {
    if (this.closed) return;
    this.pendingHttp.push(entry);
    this.scheduleFlush();
  }

  public enqueueWsFrame(frame: WebSocketFrameEntry): void {
    if (this.closed) return;
    this.pendingWs.push(frame);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushScheduled || this.closed) return;
    this.flushScheduled = true;
    setImmediate(() => {
      this.flushScheduled = false;
      this.flushPendingSync();
    });
  }

  public flushPendingSync(): void {
    if (this.closed) return;
    if (this.pendingHttp.length === 0 && this.pendingWs.length === 0) return;

    const httpBatch = this.pendingHttp.splice(0, this.pendingHttp.length);
    const wsBatch = this.pendingWs.splice(0, this.pendingWs.length);

    this.db.exec('BEGIN');
    try {
      const insertHttp = this.db.prepare(`
        INSERT OR REPLACE INTO http_transactions (
          id, timestamp, method, url, host, path, status, status_text, protocol,
          type, source, route, duration_ms, size_bytes, request_headers_json,
          response_headers_json, request_body, response_body, blocked, mitm_inspected, tags_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const deleteFts = this.db.prepare('DELETE FROM http_transactions_fts WHERE tx_id = ?');
      const insertFts = this.db.prepare(`
        INSERT INTO http_transactions_fts (
          tx_id, url, host, request_headers, response_headers, request_body, response_body
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const upsertSiteMap = this.db.prepare(`
        INSERT INTO site_map (host, path, method, last_status, hit_count, content_type, first_seen, last_seen)
        VALUES (?, ?, ?, ?, 1, ?, ?, ?)
        ON CONFLICT(host, path, method) DO UPDATE SET
          last_status = excluded.last_status,
          hit_count = site_map.hit_count + 1,
          content_type = CASE WHEN excluded.content_type != '' THEN excluded.content_type ELSE site_map.content_type END,
          last_seen = excluded.last_seen
      `);

      for (const entry of httpBatch) {
        const reqHeadersJson = JSON.stringify(entry.requestHeaders || {});
        const resHeadersJson = JSON.stringify(entry.responseHeaders || {});
        const reqBody = entry.requestBody || '';
        const resBody = entry.responseBodySnippet || '';
        const protocol = entry.protocol || (entry.type === 'connect' ? 'connect' : 'http/1.1');
        const tagsJson = JSON.stringify(entry.pluginTags || []);

        insertHttp.run(
          entry.id,
          entry.timestamp,
          entry.method,
          entry.url,
          entry.host || '',
          entry.path || '/',
          entry.status || 0,
          entry.statusText || '',
          protocol,
          entry.type || 'http',
          entry.source || 'proxy',
          entry.route || '',
          Math.round(entry.durationMs || 0),
          Math.round(entry.sizeBytes || 0),
          reqHeadersJson,
          resHeadersJson,
          reqBody,
          resBody,
          entry.blocked ? 1 : 0,
          entry.mitmInspected ? 1 : 0,
          tagsJson,
        );

        deleteFts.run(entry.id);
        insertFts.run(
          entry.id,
          entry.url,
          entry.host || '',
          serializeHeadersForIndex(entry.requestHeaders),
          serializeHeadersForIndex(entry.responseHeaders),
          reqBody,
          resBody,
        );

        const contentType =
          entry.responseHeaders?.['content-type'] ||
          entry.responseHeaders?.['Content-Type'] ||
          '';
        const cleanPath = (entry.path || '/').split('?')[0] || '/';
        if (entry.host) {
          upsertSiteMap.run(
            entry.host,
            cleanPath,
            entry.method || 'GET',
            entry.status || 0,
            contentType.split(';')[0].trim(),
            entry.timestamp,
            entry.timestamp,
          );
        }
      }

      const insertWs = this.db.prepare(`
        INSERT OR REPLACE INTO ws_frames (
          id, connection_id, timestamp, direction, url, opcode, format, payload_text, byte_length
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const frame of wsBatch) {
        insertWs.run(
          frame.id,
          frame.connectionId,
          frame.timestamp,
          frame.direction,
          frame.url,
          frame.opcode,
          frame.format,
          (frame.payloadText || '').slice(0, 8000),
          frame.byteLength || 0,
        );
      }

      // Enforce bounded retention so single-file project DB stays nimble.
      this.db.exec(`
        DELETE FROM http_transactions WHERE id IN (
          SELECT id FROM http_transactions ORDER BY timestamp DESC LIMIT -1 OFFSET ${MAX_STORED_HTTP_ROWS}
        );
        DELETE FROM ws_frames WHERE id IN (
          SELECT id FROM ws_frames ORDER BY timestamp DESC LIMIT -1 OFFSET ${MAX_STORED_WS_ROWS}
        );
      `);

      this.db.exec('COMMIT');
    } catch {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
    }
  }

  public searchTransactions(query: ProjectDbSearchQuery = {}): ProjectDbSearchResult {
    this.flushPendingSync();
    const startNs = process.hrtime.bigint();

    const whereClauses: string[] = [];
    const params: Array<string | number> = [];

    const ftsExpr = formatFtsQuery(query.q || '');
    const useFts = Boolean(ftsExpr);

    if (query.method && query.method !== 'ALL') {
      whereClauses.push('t.method = ?');
      params.push(query.method.toUpperCase());
    }

    if (query.host && query.host.trim()) {
      whereClauses.push('t.host LIKE ?');
      params.push(`%${query.host.trim()}%`);
    }

    if (query.protocol && query.protocol !== 'ALL') {
      whereClauses.push('t.protocol = ?');
      params.push(query.protocol);
    }

    if (query.statusGroup && query.statusGroup !== 'ALL') {
      if (query.statusGroup === '2xx') {
        whereClauses.push('t.status >= 200 AND t.status < 300');
      } else if (query.statusGroup === '3xx') {
        whereClauses.push('t.status >= 300 AND t.status < 400');
      } else if (query.statusGroup === '4xx') {
        whereClauses.push('t.status >= 400 AND t.status < 500');
      } else if (query.statusGroup === '5xx') {
        whereClauses.push('t.status >= 500');
      } else if (/^\d{3}$/.test(query.statusGroup)) {
        whereClauses.push('t.status = ?');
        params.push(Number(query.statusGroup));
      }
    }

    if (query.annotatedOnly) {
      whereClauses.push('a.id IS NOT NULL');
    }

    const fromClause = useFts
      ? `FROM http_transactions_fts f
         JOIN http_transactions t ON t.id = f.tx_id
         LEFT JOIN annotations a ON a.target_type = 'http' AND a.target_id = t.id`
      : `FROM http_transactions t
         LEFT JOIN annotations a ON a.target_type = 'http' AND a.target_id = t.id`;

    if (useFts && ftsExpr) {
      whereClauses.unshift('http_transactions_fts MATCH ?');
      params.unshift(ftsExpr);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(200, Math.floor(Number(query.limit) || 60)));
    const offset = Math.max(0, Math.floor(Number(query.offset) || 0));

    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt ${fromClause} ${whereSql}`)
      .get(...params) as { cnt?: number } | undefined;
    const totalMatched = Number(countRow?.cnt || 0);

    const rows = this.db
      .prepare(
        `SELECT
           t.*,
           a.id AS ann_id,
           a.target_type AS ann_target_type,
           a.target_id AS ann_target_id,
           a.label AS ann_label,
           a.color AS ann_color,
           a.note AS ann_note,
           a.created_at AS ann_created_at,
           a.updated_at AS ann_updated_at
         ${fromClause}
         ${whereSql}
         ORDER BY t.timestamp DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const items = rows.map(mapRowToSearchHit);

    const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    return {
      queryTimeMs: Number(elapsedMs.toFixed(2)),
      totalMatched,
      items,
    };
  }

  public getSiteMap(hostFilter = ''): ProjectSiteMapNode[] {
    this.flushPendingSync();
    const cleanHost = hostFilter.trim();
    const rows = cleanHost
      ? (this.db
          .prepare('SELECT * FROM site_map WHERE host LIKE ? ORDER BY host ASC, path ASC, method ASC LIMIT 500')
          .all(`%${cleanHost}%`) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM site_map ORDER BY host ASC, path ASC, method ASC LIMIT 500')
          .all() as Array<Record<string, unknown>>);

    return rows.map(mapRowToSiteMapNode);
  }

  public getAnnotations(): ProjectDbAnnotation[] {
    this.flushPendingSync();
    const rows = this.db
      .prepare('SELECT * FROM annotations ORDER BY updated_at DESC LIMIT 500')
      .all() as Array<Record<string, unknown>>;
    return rows.map(mapRowToAnnotation);
  }

  public upsertAnnotation(input: {
    targetType: 'http' | 'ws' | 'sitemap';
    targetId: string;
    label: string;
    color?: ProjectDbAnnotation['color'];
    note?: string;
  }): ProjectDbAnnotation {
    this.flushPendingSync();
    const now = new Date().toISOString();
    const validColors = new Set<ProjectDbAnnotation['color']>(['amber', 'emerald', 'sky', 'red', 'violet']);
    const color: ProjectDbAnnotation['color'] =
      input.color && validColors.has(input.color) ? input.color : 'amber';
    const label = (input.label || '').trim().slice(0, 80);
    const note = (input.note || '').trim().slice(0, 1000);
    const targetId = (input.targetId || '').trim();
    if (!targetId || !label) {
      throw new Error('Annotation targetId and label are required.');
    }

    const existing = this.db
      .prepare('SELECT id, created_at FROM annotations WHERE target_type = ? AND target_id = ?')
      .get(input.targetType, targetId) as { id?: string; created_at?: string } | undefined;

    const id = existing?.id || `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const createdAt = existing?.created_at || now;

    this.db
      .prepare(
        `INSERT INTO annotations (id, target_type, target_id, label, color, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(target_type, target_id) DO UPDATE SET
           label = excluded.label,
           color = excluded.color,
           note = excluded.note,
           updated_at = excluded.updated_at`,
      )
      .run(id, input.targetType, targetId, label, color, note, createdAt, now);

    return {
      id,
      targetType: input.targetType,
      targetId,
      label,
      color,
      note,
      createdAt,
      updatedAt: now,
    };
  }

  public deleteAnnotation(id: string): void {
    this.flushPendingSync();
    this.db.prepare('DELETE FROM annotations WHERE id = ?').run(id);
  }

  public getStats(): ProjectDbStats {
    this.flushPendingSync();
    const httpCount = Number(
      ((this.db.prepare('SELECT COUNT(*) AS c FROM http_transactions').get() as { c?: number })?.c) || 0,
    );
    const wsCount = Number(
      ((this.db.prepare('SELECT COUNT(*) AS c FROM ws_frames').get() as { c?: number })?.c) || 0,
    );
    const siteMapCount = Number(
      ((this.db.prepare('SELECT COUNT(*) AS c FROM site_map').get() as { c?: number })?.c) || 0,
    );
    const annotationCount = Number(
      ((this.db.prepare('SELECT COUNT(*) AS c FROM annotations').get() as { c?: number })?.c) || 0,
    );
    const ftsCount = Number(
      ((this.db.prepare('SELECT COUNT(*) AS c FROM http_transactions_fts').get() as { c?: number })?.c) || 0,
    );
    const latestRow = this.db
      .prepare('SELECT MAX(timestamp) AS ts FROM http_transactions')
      .get() as { ts?: string | null } | undefined;

    let sizeBytes = 0;
    try {
      sizeBytes = fs.statSync(this.dbPath).size;
    } catch {
      sizeBytes = 0;
    }

    return {
      dbFileName: this.dbFileName,
      dbSizeBytes: sizeBytes,
      httpTransactionCount: httpCount,
      wsFrameCount: wsCount,
      siteMapNodeCount: siteMapCount,
      annotationCount,
      ftsIndexedCount: ftsCount,
      lastUpdatedAt: latestRow?.ts || null,
    };
  }

  public clearCapturedData(): void {
    this.pendingHttp.length = 0;
    this.pendingWs.length = 0;
    this.db.exec(`
      DELETE FROM http_transactions;
      DELETE FROM http_transactions_fts;
      DELETE FROM ws_frames;
      DELETE FROM site_map;
      DELETE FROM annotations;
    `);
  }

  /**
   * Flushes WAL frames into the single portable SQLite file before export/download.
   */
  public preparePortableSnapshot(): string {
    this.flushPendingSync();
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore if busy
    }
    return this.dbPath;
  }

  public close(): void {
    if (this.closed) return;
    this.flushPendingSync();
    this.closed = true;
    try {
      this.db.close();
    } catch {
      // Ignore close error
    }
  }
}
