import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  Play,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  validateBCheckScript,
  type BCheckHttpMessage,
  type BCheckRunResult,
} from '../shared/bchecks';
import type { BCheckScript } from '../shared/types';
import { parseHeadersBlock } from '../utils/format';
import {
  BChecksRunnerPane,
  SAMPLE_VULNERABLE_FIXTURE,
  type BCheckFixtureDraft,
} from './BChecksRunnerPane';

interface BChecksPanelProps {
  scripts: BCheckScript[];
  capturedCount: number;
  onSaveScript: (script: Partial<BCheckScript>) => Promise<{ script: BCheckScript }>;
  onDeleteScript: (id: string) => Promise<void>;
  onRunScript: (params: {
    script: string;
    mode: 'traffic' | 'fixture';
    fixture?: Partial<BCheckHttpMessage>;
  }) => Promise<BCheckRunResult>;
  onNotify: (msg: string) => void;
}

const NEW_BCHECK_TEMPLATE = `metadata:
    language: v2-beta
    name: "Custom Security Header Audit"
    description: "Checks captured HTTP 200 responses for missing X-Content-Type-Options: nosniff."
    author: "QA Engineer"
    tags: "headers", "passive"

given response then
    if {base.response.status_code} is "200" and {base.response.headers} not matches "x-content-type-options:\\s*nosniff" then
        report issue:
            severity: low
            confidence: certain
            detail: "Endpoint {base.request.url} returned 200 OK without X-Content-Type-Options: nosniff."
            remediation: "Set X-Content-Type-Options: nosniff on all HTTP responses."
    end if`;


export const BChecksPanel: React.FC<BChecksPanelProps> = ({
  scripts,
  capturedCount,
  onSaveScript,
  onDeleteScript,
  onRunScript,
  onNotify,
}) => {
  const initialScript = scripts[0];
  const [selectedId, setSelectedId] = useState<string | null>(initialScript?.id || null);
  const [name, setName] = useState<string>(initialScript?.name || 'Custom Security Header Audit');
  const [code, setCode] = useState<string>(initialScript?.script || NEW_BCHECK_TEMPLATE);
  const [saving, setSaving] = useState(false);

  // Runner state
  const [runnerMode, setRunnerMode] = useState<'fixture' | 'traffic'>('fixture');
  const [fixture, setFixture] = useState<BCheckFixtureDraft>({ ...SAMPLE_VULNERABLE_FIXTURE });
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<BCheckRunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const validation = useMemo(() => validateBCheckScript(code), [code]);
  const lineNumbers = useMemo(() => {
    const count = Math.max(12, code.split(/\r?\n/).length);
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [code]);

  const errorCount = validation.diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = validation.diagnostics.filter((d) => d.severity === 'warning').length;

  const handleSelectScript = (item: BCheckScript) => {
    setSelectedId(item.id);
    setName(item.name);
    setCode(item.script);
    setRunResult(null);
    setRunError(null);
  };

  const handleNewScript = () => {
    setSelectedId(null);
    setName('Custom Security Header Audit');
    setCode(NEW_BCHECK_TEMPLATE);
    setRunResult(null);
    setRunError(null);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const existing = selectedId ? scripts.find((s) => s.id === selectedId) : undefined;
      const res = await onSaveScript({
        ...(selectedId ? { id: selectedId } : {}),
        name: name.trim() || validation.parsed?.name || 'Untitled BCheck',
        enabled: existing ? existing.enabled : true,
        script: code,
      });
      setSelectedId(res.script.id);
      setName(res.script.name);
      onNotify(`Saved BCheck "${res.script.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save BCheck script.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (item: BCheckScript) => {
    try {
      await onSaveScript({ ...item, enabled: !item.enabled });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to toggle BCheck.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await onDeleteScript(id);
      if (selectedId === id) {
        const remaining = scripts.filter((s) => s.id !== id);
        if (remaining[0]) {
          handleSelectScript(remaining[0]);
        } else {
          handleNewScript();
        }
      }
      onNotify('Deleted BCheck script.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete BCheck script.');
    }
  };

  const handleRun = async () => {
    setRunning(true);
    setRunError(null);
    try {
      const res = await onRunScript({
        script: code,
        mode: runnerMode,
        ...(runnerMode === 'fixture'
          ? {
              fixture: {
                method: fixture.method.trim() || 'GET',
                url: fixture.url.trim() || 'http://127.0.0.1:3000/sandbox/shop',
                status: Number(fixture.status) || 200,
                requestHeaders: {},
                responseHeaders: parseHeadersBlock(fixture.responseHeaders),
                requestBody: '',
                responseBody: fixture.responseBody,
              },
            }
          : {}),
      });
      setRunResult(res);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Failed to execute BCheck runner.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="bchecks-panel">
      {/* Header Bar */}
      <div className="bg-[var(--surface)] border-2 border-[var(--border-strong)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <FileCode2 className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            <h1 className="font-mono text-sm font-bold uppercase tracking-wider text-[var(--ink)]">
              BChecks Security Editor &amp; Runner
            </h1>
            <span
              data-testid="bcheck-syntax-status"
              className={`inline-flex items-center gap-1 px-2 py-0.5 border font-mono text-[10px] font-bold uppercase ${
                validation.valid
                  ? 'border-emerald-600 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-300'
              }`}
            >
              {validation.valid ? (
                <>
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                  <span>Syntax Valid{warningCount > 0 ? ` (${warningCount} warn)` : ''}</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                  <span>{errorCount} Syntax Error{errorCount === 1 ? '' : 's'}</span>
                </>
              )}
            </span>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            Author, validate, and run declarative passive BCheck rules against captured proxy traffic or custom HTTP fixtures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleNewScript}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase text-[var(--ink)]"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Check</span>
          </button>
          <button
            type="button"
            disabled={saving}
            data-testid="bcheck-save-btn"
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent)] font-mono text-[11px] uppercase font-bold text-[var(--ink)]"
          >
            <Save className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Script'}</span>
          </button>
          <button
            type="button"
            disabled={running}
            data-testid="bcheck-run-btn"
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--accent-ink)] font-mono text-[11px] uppercase font-bold"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{running ? 'Running...' : 'Run BCheck'}</span>
          </button>
        </div>
      </div>

      {/* Main 3-Column IDE Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Saved Library */}
        <div className="xl:col-span-3 bg-[var(--surface)] border border-[var(--border-strong)] p-3 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
            <span className="font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
              Saved BChecks ({scripts.length})
            </span>
          </div>

          <div className="space-y-1.5 max-h-[340px] overflow-auto">
            {scripts.map((item) => {
              const active = item.id === selectedId;
              const checkStatus = validateBCheckScript(item.script).valid;
              return (
                <div
                  key={item.id}
                  data-testid="bcheck-library-item"
                  className={`border p-2 transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--surface-elevated)]'
                      : 'border-[var(--border)] bg-[var(--surface-deep)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectScript(item)}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="font-mono text-[11px] font-bold text-[var(--ink)] truncate">
                        {item.name}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--ink-faint)] mt-0.5">
                        {checkStatus ? 'Valid passive rule' : 'Needs syntax fix'}
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleEnabled(item)}
                        title={item.enabled ? 'Disable check' : 'Enable check'}
                        className={`px-1.5 py-0.5 border font-mono text-[9px] uppercase ${
                          item.enabled
                            ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                            : 'border-[var(--border-strong)] text-[var(--ink-faint)]'
                        }`}
                      >
                        {item.enabled ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        aria-label={`Delete BCheck ${item.name}`}
                        className="p-1 text-[var(--ink-muted)] hover:text-red-500"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Compact DSL Quick Reference */}
          <div className="border-t border-[var(--border)] pt-2.5 space-y-1.5 font-mono text-[10px] text-[var(--ink-muted)]">
            <div className="font-bold uppercase text-[var(--ink)]">Passive DSL Variables</div>
            <div className="grid grid-cols-1 gap-1 text-[10px]">
              <code>{'{base.response.headers}'}</code>
              <code>{'{base.response.body}'}</code>
              <code>{'{base.response.status_code}'}</code>
              <code>{'{base.request.headers}'}</code>
              <code>{'{base.request.url}'}</code>
            </div>
            <div className="text-[10px] text-[var(--ink-faint)] pt-1">
              Operators: <code>matches</code>, <code>not matches</code>, <code>is</code>, <code>not is</code>, <code>in</code>
            </div>
          </div>
        </div>

        {/* Code Editor + Syntax Diagnostics */}
        <div className="xl:col-span-5 bg-[var(--surface)] border border-[var(--border-strong)] p-3 space-y-3">
          <div>
            <label htmlFor="bcheck-name-input" className="block font-mono text-[10px] uppercase text-[var(--ink-muted)] mb-1">
              Check Title
            </label>
            <input
              id="bcheck-name-input"
              data-testid="bcheck-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-[var(--border-strong)] bg-[var(--surface-deep)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="border border-[var(--border-strong)] bg-[var(--surface-deep)] flex overflow-hidden">
            <div
              aria-hidden="true"
              className="select-none py-2.5 px-2 bg-[var(--sidebar-bg)] border-r border-[var(--border)] font-mono text-[11px] leading-5 text-right text-[var(--ink-faint)] tabular-nums"
            >
              {lineNumbers.map((n) => (
                <div key={n}>{n}</div>
              ))}
            </div>
            <textarea
              aria-label="BCheck script source editor"
              data-testid="bcheck-editor-textarea"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              rows={18}
              className="flex-1 bg-transparent p-2.5 font-mono text-[11px] leading-5 text-[var(--ink)] focus:outline-none resize-y whitespace-pre overflow-x-auto"
            />
          </div>

          {/* Diagnostics Panel */}
          <div className="space-y-1.5" data-testid="bcheck-diagnostics">
            <div className="font-mono text-[10px] uppercase font-bold text-[var(--ink-muted)]">
              Syntax Validator Diagnostics
            </div>
            {validation.diagnostics.length === 0 ? (
              <div className="flex items-center gap-2 px-2.5 py-2 border border-emerald-600/40 bg-emerald-600/10 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Valid passive BCheck ({validation.parsed?.conditions.length || 0} condition
                  {(validation.parsed?.conditions.length || 0) === 1 ? '' : 's'}, severity:{' '}
                  {validation.parsed?.issue.severity.toUpperCase()}).
                </span>
              </div>
            ) : (
              <div className="space-y-1 max-h-40 overflow-auto">
                {validation.diagnostics.map((diag, idx) => (
                  <div
                    key={`${diag.line}-${idx}`}
                    className={`flex items-start gap-2 px-2.5 py-1.5 border font-mono text-[11px] ${
                      diag.severity === 'error'
                        ? 'border-red-500/60 bg-red-500/10 text-red-700 dark:text-red-300'
                        : 'border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="font-bold">Line {diag.line}:</span> {diag.message}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <BChecksRunnerPane
          runnerMode={runnerMode}
          onRunnerModeChange={setRunnerMode}
          fixture={fixture}
          onFixtureChange={setFixture}
          capturedCount={capturedCount}
          runResult={runResult}
          runError={runError}
        />
      </div>
    </div>
  );
};
