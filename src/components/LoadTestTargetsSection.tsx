import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { LoadTestRequestTarget } from '../shared/types';

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];

interface LoadTestTargetsSectionProps {
  targets: LoadTestRequestTarget[];
  onImportRecordedTraffic: () => void;
  onAddTarget: () => string;
  onUpdateTarget: (id: string, patch: Partial<LoadTestRequestTarget>) => void;
  onRemoveTarget: (id: string) => void;
}

export const LoadTestTargetsSection: React.FC<LoadTestTargetsSectionProps> = ({
  targets,
  onImportRecordedTraffic,
  onAddTarget,
  onUpdateTarget,
  onRemoveTarget,
}) => {
  const [expandedTargetId, setExpandedTargetId] = useState<string | null>(null);

  const handleAdd = () => {
    const newId = onAddTarget();
    setExpandedTargetId(newId);
  };

  return (
    <section className="panel-chrome p-5 space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-mono text-xs uppercase tracking-wider font-bold text-[var(--ink)]">Replay Targets</h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Workers cycle round-robin across enabled targets. Public URLs and local sandbox routes are permitted.
          </p>
        </div>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)] hover:border-[var(--accent)] whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add Target</span>
        </button>
      </div>

      {targets.length === 0 ? (
        <div className="py-8 text-center border border-dashed border-[var(--border-strong)] space-y-2">
          <p className="font-mono text-xs text-[var(--ink-muted)]">
            No HTTP targets in the replay queue yet. Import captured proxy requests or add a target endpoint.
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onImportRecordedTraffic}
              className="px-3 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] font-mono text-[11px] font-bold uppercase"
            >
              Import Recorded HTTP
            </button>
            <button
              type="button"
              onClick={handleAdd}
              className="px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] font-mono text-[11px] text-[var(--ink)]"
            >
              Add Target
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] border border-[var(--border-strong)] overflow-hidden">
          {targets.map((target) => {
            const expanded = expandedTargetId === target.id;
            return (
              <div key={target.id} className="bg-[var(--surface-deep)]">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={target.enabled}
                    aria-label={`Enable ${target.name}`}
                    onChange={(e) => onUpdateTarget(target.id, { enabled: e.target.checked })}
                    className="accent-[var(--accent)] shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() => setExpandedTargetId(expanded ? null : target.id)}
                    aria-label={`Toggle details for ${target.name}`}
                    className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] shrink-0"
                  >
                    {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </button>
                  <select
                    value={target.method}
                    onChange={(e) => onUpdateTarget(target.id, { method: e.target.value })}
                    className="border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs font-mono font-bold text-[var(--ink)] rounded-none shrink-0"
                  >
                    {HTTP_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={target.url}
                    onChange={(e) => onUpdateTarget(target.id, { url: e.target.value })}
                    placeholder="https://example.com/api/resource"
                    className="flex-1 min-w-[200px] border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-xs font-mono text-[var(--ink)]"
                  />
                  <button
                    type="button"
                    onClick={() => onRemoveTarget(target.id)}
                    aria-label={`Remove ${target.url}`}
                    className="p-1.5 text-[var(--ink-muted)] hover:text-red-500 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {expanded && (
                  <div className="px-4 pb-3 pt-2 grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-[var(--border)] bg-[var(--sidebar-bg)]">
                    <div>
                      <label className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                        Headers (JSON object)
                      </label>
                      <textarea
                        rows={3}
                        defaultValue={JSON.stringify(target.headers || {}, null, 2)}
                        onBlur={(e) => {
                          try {
                            const parsed = JSON.parse(e.target.value) as Record<string, string>;
                            if (parsed && typeof parsed === 'object') {
                              onUpdateTarget(target.id, { headers: parsed });
                            }
                          } catch {
                            // Keep existing headers if invalid JSON
                          }
                        }}
                        className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 text-xs font-mono text-[var(--ink)]"
                      />
                    </div>
                    <div>
                      <label className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
                        Request Body (POST/PUT/PATCH)
                      </label>
                      <textarea
                        rows={3}
                        value={target.body || ''}
                        onChange={(e) => onUpdateTarget(target.id, { body: e.target.value })}
                        placeholder='{"action":"ping"}'
                        className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] p-2 text-xs font-mono text-[var(--ink)]"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
