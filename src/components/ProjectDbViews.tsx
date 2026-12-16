import React from 'react';
import { BookmarkPlus, Trash2 } from 'lucide-react';
import type {
  ProjectDbAnnotation,
  ProjectDbSearchHit,
  ProjectSiteMapNode,
} from '../shared/types';
import { formatBytes } from '../utils/format';

export const ANNOTATION_COLORS: Array<ProjectDbAnnotation['color']> = ['amber', 'emerald', 'sky', 'red', 'violet'];

export function colorBorderClass(color: ProjectDbAnnotation['color']): string {
  switch (color) {
    case 'emerald':
      return 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
    case 'sky':
      return 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300';
    case 'red':
      return 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-300';
    case 'violet':
      return 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300';
    default:
      return 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300';
  }
}

interface ProjectDbHitDetailPaneProps {
  selectedHit: ProjectDbSearchHit | null;
  annLabel: string;
  annColor: ProjectDbAnnotation['color'];
  annNote: string;
  savingAnn: boolean;
  onChangeLabel: (val: string) => void;
  onChangeColor: (val: ProjectDbAnnotation['color']) => void;
  onChangeNote: (val: string) => void;
  onSaveAnnotation: (e: React.FormEvent) => void;
}

export const ProjectDbHitDetailPane: React.FC<ProjectDbHitDetailPaneProps> = ({
  selectedHit,
  annLabel,
  annColor,
  annNote,
  savingAnn,
  onChangeLabel,
  onChangeColor,
  onChangeNote,
  onSaveAnnotation,
}) => (
  <div className="xl:col-span-5 border border-[var(--border)] bg-[var(--surface-deep)] p-3 space-y-3">
    {!selectedHit ? (
      <div className="p-6 text-center font-mono text-xs text-[var(--ink-faint)]">
        Select an indexed transaction on the left to inspect headers, body, and add persistent SQLite annotations.
      </div>
    ) : (
      <>
        <div className="space-y-1 border-b border-[var(--border)] pb-2">
          <div className="flex items-center justify-between gap-2 font-mono text-xs font-bold text-[var(--ink)]">
            <span>
              {selectedHit.method} {selectedHit.status} ({selectedHit.protocol || 'http/1.1'})
            </span>
            <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
              {selectedHit.durationMs}ms · {formatBytes(selectedHit.sizeBytes)}
            </span>
          </div>
          <div className="font-mono text-[10px] text-[var(--ink-muted)] break-all">
            {selectedHit.url}
          </div>
        </div>

        <div className="space-y-1.5 max-h-36 overflow-auto font-mono text-[10px]">
          <div className="uppercase font-bold text-[var(--ink-faint)]">Response Headers</div>
          <pre className="whitespace-pre-wrap break-all bg-[var(--surface)] border border-[var(--border)] p-2 text-[var(--ink)]">
            {Object.entries(selectedHit.responseHeaders || {})
              .map(([k, v]) => `${k}: ${v}`)
              .join('\n') || '(none)'}
          </pre>
          {selectedHit.responseBodySnippet && (
            <>
              <div className="uppercase font-bold text-[var(--ink-faint)]">Response Body Snippet</div>
              <pre className="whitespace-pre-wrap break-all bg-[var(--surface)] border border-[var(--border)] p-2 text-[var(--ink-muted)]">
                {selectedHit.responseBodySnippet.slice(0, 600)}
              </pre>
            </>
          )}
        </div>

        <form onSubmit={onSaveAnnotation} className="space-y-2 border-t border-[var(--border)] pt-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-[var(--ink)]">
            <BookmarkPlus className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>Annotate Transaction</span>
          </div>
          <div className="grid grid-cols-12 gap-1.5">
            <input
              type="text"
              data-testid="projdb-annotate-label"
              value={annLabel}
              onChange={(e) => onChangeLabel(e.target.value)}
              placeholder="Label (e.g. Auth Check)"
              className="col-span-7 border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]"
            />
            <select
              aria-label="Annotation color"
              value={annColor}
              onChange={(e) => onChangeColor(e.target.value as ProjectDbAnnotation['color'])}
              className="col-span-5 border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px] text-[var(--ink)]"
            >
              {ANNOTATION_COLORS.map((c) => (
                <option key={c} value={c}>
                  {c.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={2}
            data-testid="projdb-annotate-note"
            value={annNote}
            onChange={(e) => onChangeNote(e.target.value)}
            placeholder="Investigation note saved in SQLite..."
            className="w-full border border-[var(--border-strong)] bg-[var(--surface)] p-2 font-mono text-[11px] text-[var(--ink)]"
          />
          <button
            type="submit"
            disabled={savingAnn || !annLabel.trim()}
            data-testid="projdb-annotate-save"
            className="w-full px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase"
          >
            {savingAnn ? 'Saving...' : 'Save Annotation'}
          </button>
        </form>
      </>
    )}
  </div>
);

interface ProjectDbSiteMapTabProps {
  siteMapHost: string;
  siteMapNodes: ProjectSiteMapNode[];
  onChangeHost: (val: string) => void;
}

export const ProjectDbSiteMapTab: React.FC<ProjectDbSiteMapTabProps> = ({
  siteMapHost,
  siteMapNodes,
  onChangeHost,
}) => (
  <div className="space-y-3">
    <input
      type="text"
      aria-label="Filter site map by host"
      value={siteMapHost}
      onChange={(e) => onChangeHost(e.target.value)}
      placeholder="Filter site map by host (e.g. 127.0.0.1)..."
      className="w-full sm:w-72 border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)]"
    />
    <div className="max-h-[340px] overflow-auto border border-[var(--border)]">
      {siteMapNodes.length === 0 ? (
        <div className="p-6 text-center font-mono text-xs text-[var(--ink-muted)]">
          No site map endpoints indexed yet.
        </div>
      ) : (
        <table className="w-full text-left border-collapse font-mono text-[11px]">
          <thead className="bg-[var(--sidebar-bg)] border-b border-[var(--border-strong)] text-[10px] uppercase text-[var(--ink-muted)] sticky top-0">
            <tr>
              <th className="py-2 px-3">Host</th>
              <th className="py-2 px-3">Method</th>
              <th className="py-2 px-3">Path</th>
              <th className="py-2 px-3">Last Status</th>
              <th className="py-2 px-3">Hits</th>
              <th className="py-2 px-3">Content-Type</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {siteMapNodes.map((node) => (
              <tr key={`${node.host}-${node.method}-${node.path}`} data-testid="projdb-sitemap-row">
                <td className="py-1.5 px-3 font-bold text-[var(--ink)]">{node.host}</td>
                <td className="py-1.5 px-3 text-[var(--accent)]">{node.method}</td>
                <td className="py-1.5 px-3 text-[var(--ink)]">{node.path}</td>
                <td className="py-1.5 px-3 tabular-nums text-[var(--ink-muted)]">{node.lastStatus}</td>
                <td className="py-1.5 px-3 tabular-nums text-[var(--ink)]">{node.hitCount}</td>
                <td className="py-1.5 px-3 text-[var(--ink-muted)]">{node.contentType || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  </div>
);

interface ProjectDbAnnotationsTabProps {
  annotations: ProjectDbAnnotation[];
  onDeleteAnnotation: (id: string) => void;
}

export const ProjectDbAnnotationsTab: React.FC<ProjectDbAnnotationsTabProps> = ({
  annotations,
  onDeleteAnnotation,
}) => (
  <div className="space-y-2 max-h-[340px] overflow-auto">
    {annotations.length === 0 ? (
      <div className="p-6 border border-[var(--border)] text-center font-mono text-xs text-[var(--ink-muted)]">
        No annotations saved yet. Select any HTTP transaction in Indexed Search to add one.
      </div>
    ) : (
      annotations.map((ann) => (
        <div
          key={ann.id}
          data-testid="projdb-annotation-item"
          className="border border-[var(--border-strong)] bg-[var(--surface-deep)] p-3 flex items-start justify-between gap-3"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className={`px-1.5 py-0.5 border font-mono text-[10px] font-bold uppercase ${colorBorderClass(
                  ann.color,
                )}`}
              >
                {ann.label}
              </span>
              <span className="font-mono text-[10px] text-[var(--ink-faint)]">
                {ann.targetType.toUpperCase()} · {ann.targetId}
              </span>
            </div>
            {ann.note && <p className="text-xs text-[var(--ink)]">{ann.note}</p>}
          </div>
          <button
            type="button"
            onClick={() => onDeleteAnnotation(ann.id)}
            aria-label={`Delete annotation ${ann.label}`}
            className="p-1 text-[var(--ink-muted)] hover:text-red-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))
    )}
  </div>
);
